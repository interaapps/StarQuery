import { spawn, execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { access, mkdir, mkdtemp, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, isAbsolute, join } from 'node:path'
import { createInterface } from 'node:readline'
import type { AgentModel } from '../../../types/agent.mts'

export function executableName(name: string) {
  return process.platform === 'win32' ? name + '.exe' : name
}
export function clientPaths(name: string) {
  return [
    ...(process.env.PATH ?? '').split(delimiter),
    join(homedir(), '.local', 'bin'),
    join(homedir(), '.' + name, 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    ...(name === 'codex'
      ? [
          '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS',
          '/Applications/Codex.app/Contents/Resources',
        ]
      : []),
  ].filter(isAbsolute)
}
export async function findExecutable(name: string, label: string, custom?: string) {
  const preferred = custom || process.env['STARQUERY_' + name.toUpperCase() + '_PATH']
  for (const path of preferred
    ? [preferred]
    : clientPaths(name).map((dir) => join(dir, executableName(name)))) {
    if (!isAbsolute(path)) continue
    try {
      await access(path, constants.X_OK)
      if ((await stat(path)).isFile()) return path
    } catch {
      /* Try the next location. */
    }
  }
  throw new Error(
    label +
      ' CLI not found. Choose its executable, install ' +
      name +
      ' or select another provider.',
  )
}

export async function privateProfile(name: string, path: string) {
  const home = await mkdtemp(join(tmpdir(), 'starquery-' + name + '-'))
  const cwd = join(home, 'work')
  const env: NodeJS.ProcessEnv = {
    HOME: home,
    USERPROFILE: home,
    PATH: [dirname(path), ...clientPaths(name)].join(delimiter),
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_CACHE_HOME: join(home, '.cache'),
    XDG_DATA_HOME: join(home, '.local', 'share'),
    XDG_STATE_HOME: join(home, '.local', 'state'),
    NO_COLOR: '1',
  }
  for (const key of [
    'SystemRoot',
    'WINDIR',
    'TEMP',
    'TMP',
    'TMPDIR',
    'LANG',
    'LC_ALL',
    'SSL_CERT_FILE',
    'NODE_EXTRA_CA_CERTS',
    'DBUS_SESSION_BUS_ADDRESS',
    'XDG_RUNTIME_DIR',
  ]) {
    if (process.env[key]) env[key] = process.env[key]
  }
  const clean = () => rm(home, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  try {
    await mkdir(cwd)
  } catch (e) {
    await clean()
    throw e
  }
  async function config(file: string, data: unknown) {
    const dest = join(home, file)
    await mkdir(dirname(dest), { recursive: true })
    await writeFile(dest, JSON.stringify(data), { mode: 0o600 })
    return dest
  }
  // The provider owns and refreshes the login. Never load credentials into JS.
  async function linkLogin(from: string, file: string) {
    if (
      !(await access(from).then(
        () => true,
        () => false,
      ))
    )
      return
    const dest = join(home, file)
    await mkdir(dirname(dest), { recursive: true })
    await symlink(from, dest, 'file')
  }
  function probe(args: string[]) {
    return new Promise<{ ok: boolean; stdout: string }>((resolve, reject) => {
      execFile(
        path,
        args,
        {
          cwd,
          env,
          windowsHide: true,
          timeout: 14000,
          killSignal: 'SIGKILL',
          maxBuffer: 2 * 1024 * 1024,
        },
        (err, stdout) => {
          if (err && (err.killed || typeof err.code !== 'number'))
            reject(
              new Error(
                'Could not start ' + name + '. Check the executable and installed version.',
              ),
            )
          else resolve({ ok: !err, stdout: stdout.trim() })
        },
      )
    })
  }
  async function version() {
    const result = await probe(['--version'])
    if (!result.ok) throw new Error('Could not check the installed ' + name + ' CLI version.')
    return result.stdout.match(/\d+\.\d+\.\d+(?:[-+][\w.-]+)?/)?.[0] ?? 'CLI'
  }
  return { path, cwd, home, env, config, probe, version, linkLogin, clean }
}
export type Profile = Awaited<ReturnType<typeof privateProfile>>

export function cliModel(id: string, name: string, levels: string[] = []): AgentModel {
  return {
    id,
    name,
    isDefault: id === 'default',
    description: '',
    defaultEffort: 'default',
    efforts: levels.length
      ? ['default', ...levels].map((id) => ({
          id,
          description: id === 'default' ? 'Use the CLI default.' : '',
        }))
      : [],
  }
}
export function checkSelection(models: AgentModel[], model?: string, effort?: string) {
  const choice = models.find((m) => (model ? m.id === model : m.isDefault))
  if (!choice) throw new Error('Select an available model in the composer.')
  if (effort && !choice.efforts.some((e) => e.id === effort))
    throw new Error('Select a supported reasoning level.')
}

// Stream NDJSON from a single turn. Keep prompts and MCP credentials off argv,
// never echo raw stderr or tool payloads into the chat, and wait for exit on stop.
export function streamCli(
  profile: Profile,
  args: string[],
  input: object,
  signal: AbortSignal,
  event: (packet: any) => void,
) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const { path, cwd, env } = profile
    const child = spawn(path, args, {
      cwd,
      env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let failure: Error | undefined
    let timer: NodeJS.Timeout | undefined
    let diagnostic = ''
    function fail(reason: unknown) {
      if (failure) return
      failure = reason instanceof Error ? reason : new Error('CLI run failed.')
      if (child.kill()) timer = setTimeout(() => child.kill('SIGKILL'), 1500)
    }
    const stop = () => fail(new Error('Stopped.'))
    signal.addEventListener('abort', stop, { once: true })
    child.once('error', fail)
    child.stdin.on('error', fail)
    child.stdout.on('error', fail)
    child.stderr.on('data', (data) => {
      if (diagnostic.length < 2048) diagnostic += data.toString().slice(0, 2048)
    })
    const lines = createInterface({ input: child.stdout })
    lines.on('line', (line) => {
      if (failure || !line.trim()) return
      try {
        const packet = JSON.parse(line)
        event(packet)
      } catch (e) {
        fail(
          e instanceof SyntaxError
            ? new Error('Invalid CLI response. Check the installed version.')
            : e,
        )
      }
    })
    child.once('close', (code) => {
      signal.removeEventListener('abort', stop)
      clearTimeout(timer)
      if (failure) reject(failure)
      else if (code !== 0)
        reject(
          new Error(
            /auth|log.?in|sign.?in/i.test(diagnostic)
              ? 'Sign in with the selected CLI, then reconnect.'
              : 'CLI exited with code ' + code + '. Check the CLI version, model and login.',
          ),
        )
      else resolve()
    })
    child.stdin.end(JSON.stringify(input) + '\n')
  })
}
