import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { AgentStatus } from '../../../types/agent.mts'
import { applyClaudeEnvironment } from './cli.mts'
import { installOutput } from './install-output.mts'

// The renderer can only request a known provider and action. Never accept a
// command, URL, environment or executable path over the setup IPC channel.
const installers = [
  {
    id: 'codex',
    source: 'https://chatgpt.com/codex/install',
    download: 'https://releases.openai.com',
    shell: 'sh',
    login: 'codex login',
  },
  {
    id: 'claude',
    source: 'https://claude.ai/install',
    download: 'https://downloads.claude.ai',
    shell: 'bash',
    login: 'claude auth login',
  },
  {
    id: 'antigravity',
    source: 'https://antigravity.google/cli/install',
    shell: 'bash',
    login: 'agy login',
  },
]

export function setupPlan(id: string, platform = process.platform) {
  const item = installers.find((p) => p.id === id)
  if (!item || !['darwin', 'linux', 'win32'].includes(platform)) return
  const windows = platform === 'win32'
  const url = item.source + (windows ? '.ps1' : '.sh')
  const codex = id === 'codex'
  const install = windows
    ? (codex ? '$env:CODEX_NON_INTERACTIVE=1; ' : '') + 'irm ' + url + ' | iex'
    : 'curl -fsSL ' + url + ' | ' + (codex ? 'CODEX_NON_INTERACTIVE=1 ' : '') + item.shell
  return {
    id,
    url,
    origins: [new URL(url).origin, item.download],
    install,
    login: item.login,
    loginArgs: codex
      ? ['login', '-c', 'cli_auth_credentials_store="file"']
      : item.login.split(' ').slice(1),
    interpreter: windows
      ? join(
          process.env.SystemRoot || 'C:\\Windows',
          'System32',
          'WindowsPowerShell',
          'v1.0',
          'powershell.exe',
        )
      : '/bin/' + item.shell,
    args: windows
      ? [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "$ErrorActionPreference = 'Stop'; $inputStream = [IO.StreamReader]::new([Console]::OpenStandardInput(), [Text.Encoding]::UTF8); Invoke-Expression ($inputStream.ReadToEnd())",
        ]
      : ['-s'],
  }
}
type Plan = NonNullable<ReturnType<typeof setupPlan>>

function environment(plan: Plan, installing: boolean) {
  const env: NodeJS.ProcessEnv = { HOME: homedir(), USERPROFILE: homedir() }
  for (const key of [
    'PATH',
    'SystemRoot',
    'WINDIR',
    'OS',
    'PROCESSOR_ARCHITECTURE',
    'PROCESSOR_ARCHITEW6432',
    'ComSpec',
    'PATHEXT',
    'APPDATA',
    'LOCALAPPDATA',
    'ProgramFiles',
    'ProgramData',
    'TEMP',
    'TMP',
    'TMPDIR',
    'LANG',
    'LC_ALL',
    'SHELL',
    'USER',
    'DISPLAY',
    'WAYLAND_DISPLAY',
    'XDG_RUNTIME_DIR',
    'DBUS_SESSION_BUS_ADDRESS',
    'SSL_CERT_FILE',
    'NODE_EXTRA_CA_CERTS',
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'NO_PROXY',
    ...(plan.id === 'codex' ? ['CODEX_HOME', 'CODEX_INSTALL_DIR'] : []),
    ...(plan.id === 'claude' ? ['CLAUDE_CONFIG_DIR'] : []),
  ]) {
    if (process.env[key]) env[key] = process.env[key]
  }
  if (installing && plan.id === 'codex') env.CODEX_NON_INTERACTIVE = '1'
  return env
}

async function installer(plan: Plan, signal: AbortSignal) {
  // Finish the HTTPS download before executing any part of the installer.
  const response = await fetch(plan.url, { signal })
  if (
    response.status !== 200 ||
    !plan.origins.includes(new URL(response.url).origin) ||
    !response.body
  )
    throw new Error('Download failed')
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > 2 * 1024 * 1024) throw new Error('Unexpected installer size')
    chunks.push(Buffer.from(chunk))
  }
  const script = Buffer.concat(chunks).toString('utf8').trimStart()
  if (!script || script.startsWith('<')) throw new Error('Invalid installer')
  return script
}

function run(
  file: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
  install?: { script: string; output?: ReturnType<typeof installOutput> },
) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const windows = process.platform === 'win32'
    const child = spawn(file, args, {
      cwd,
      env,
      windowsHide: true,
      detached: !windows,
      // Login can print one-time codes and callback URLs. Never pipe its output.
      stdio: install?.output ? ['pipe', 'pipe', 'pipe'] : ['pipe', 'ignore', 'ignore'],
    })
    if (install?.output && child.stdout && child.stderr) {
      install.output.watch(child.stdout)
      install.output.watch(child.stderr)
    }
    function stop() {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
      if (windows) {
        const killer = spawn(
          join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
          ['/PID', String(child.pid), '/T', '/F'],
          { windowsHide: true, stdio: 'ignore' },
        )
        killer.once('error', () => child.kill())
        killer.once('exit', (code) => {
          if (code) child.kill()
        })
      } else {
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {
          child.kill('SIGKILL')
        }
      }
    }
    signal.addEventListener('abort', stop, { once: true })
    child.stdin?.on('error', stop)
    child.once('error', reject)
    child.once('close', (code) => {
      signal.removeEventListener('abort', stop)
      if (code === 0 && !signal.aborted) resolve()
      else {
        if (code !== null && !signal.aborted)
          install?.output?.append('Installer exited with code ' + code + '.')
        reject(new Error('Setup did not complete'))
      }
    })
    if (install) child.stdin?.end(install.script)
  })
}

export async function runSetup(
  plan: Plan,
  signal: AbortSignal,
  loginPath?: string,
  preview?: (text: string) => void,
) {
  const active = AbortSignal.any([signal, AbortSignal.timeout(5 * 60_000)])
  const cwd = await mkdtemp(join(tmpdir(), 'starquery-setup-'))
  const output = !loginPath && preview ? installOutput(preview) : undefined
  try {
    active.throwIfAborted()
    const env = environment(plan, !loginPath)
    if (loginPath) {
      if (plan.id === 'claude') applyClaudeEnvironment(env, loginPath)
      await run(loginPath, plan.loginArgs, cwd, env, active)
    } else {
      output?.append('Downloading ' + plan.url)
      output?.flush()
      const script = await installer(plan, active)
      output?.append('Running installer…')
      await run(plan.interpreter, plan.args, cwd, env, active, { script, output })
      output?.append('Installer finished.')
    }
  } catch {
    if (signal.aborted) {
      output?.append('Installation cancelled.')
      return false
    }
    const action = loginPath ? 'Sign-in' : 'Installation'
    const message = action + (active.aborted ? ' timed out.' : ' failed.')
    output?.append(message)
    throw new Error(message + ' Try again or use the terminal instructions, then reconnect.')
  } finally {
    output?.flush()
    await rm(cwd, { force: true, recursive: true, maxRetries: 3 }).catch(() => {})
  }
  return true
}

// Use the original executable for the whole login, even if discovery would now
// pick a different CLI. Only an authenticated provider session counts as success.
export async function signInClaude(
  path: string,
  signal: AbortSignal,
  connect: (path: string) => Promise<AgentStatus | null>,
): Promise<AgentStatus | false> {
  const plan = setupPlan('claude')
  if (!plan) throw new Error('Claude Code setup is unavailable on this platform.')
  const current = await connect(path)
  if (signal.aborted || !current) return false
  if (current.signedIn) return current

  let failure: unknown
  try {
    if (!(await runSetup(plan, signal, path))) return false
  } catch (error) {
    // The browser may have completed before a later CLI step failed.
    failure = error
  }
  for (const wait of [0, 500, 1500, 3000]) {
    if (wait) await delay(wait, undefined, { signal }).catch(() => {})
    if (signal.aborted) return false
    const status = await connect(path)
    if (signal.aborted || !status) return false
    if (status.signedIn) return status
  }
  if (failure) throw failure
  throw new Error(
    'Claude Code still reports signed out. Open Settings → Providers → Terminal instructions to check this installation, then select Reconnect.',
  )
}
