import { readLimits, readTokens } from './usage.mts'
import type { ProviderUsage } from '../../../types/agent.mts'
import { instructions } from './instructions.mts'
import { clientPaths, executableName, findExecutable, linkLoginFile } from './cli.mts'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { startCodex } from './codex-rpc.mts'
import { tools } from './tools.mts'
import type { AgentProvider, ProviderSession } from './provider.mts'
import type { McpConnection } from './mcp.mts'

const executable = executableName('codex')
const binDirs = clientPaths('codex')

// Use an empty, private profile. Let Codex itself read and refresh its file login.
// Do not copy tokens or inherit projects, MCP servers, hooks or environment secrets.
async function profile(root: string, mcp: McpConnection) {
  const home = join(root, 'codex')
  const cwd = join(root, 'work')
  await mkdir(home)
  await mkdir(cwd)
  const login = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'auth.json')
  if (
    await access(login).then(
      () => true,
      () => false,
    )
  ) {
    try {
      await linkLoginFile(login, join(home, 'auth.json'))
    } catch {
      throw new Error(
        'Cannot link the Codex file login into an isolated profile. On Windows enable Developer Mode for symlinks.',
      )
    }
  }
  await writeFile(
    join(home, 'config.toml'),
    `
default_permissions="starquery"
approval_policy="never"
web_search="disabled"
cli_auth_credentials_store="file"
[permissions.starquery.filesystem]
":workspace_roots"="read"
[permissions.starquery.network]
enabled=false
[features]
shell_tool=false
view_image=false
image_generation=false
browser_use=false
browser_use_external=false
hooks=false
plugins=false
apps=false
js_repl=false
code_mode=false
in_app_browser=false
[agents]
enabled=false
[mcp_servers.starquery]
url=${JSON.stringify(mcp.url)}
bearer_token_env_var="STARQUERY_MCP_TOKEN"
default_tools_approval_mode="approve"
tool_timeout_sec=310
required=true
`,
    { mode: 0o600 },
  )
  const env: NodeJS.ProcessEnv = {
    PATH: binDirs.join(delimiter),
    HOME: root,
    USERPROFILE: root,
    CODEX_HOME: home,
    STARQUERY_MCP_TOKEN: mcp.token,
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
  ]) {
    if (process.env[key]) env[key] = process.env[key]
  }
  return { cwd, env }
}

type Rpc = ReturnType<typeof startCodex>
async function startThread(rpc: Rpc, cwd: string, model?: string) {
  const result = await rpc.request('thread/start', {
    cwd,
    model,
    ephemeral: true,
    approvalPolicy: 'never',
    developerInstructions: instructions,
  })
  const threadId = result.thread.id as string
  const listing = await rpc.request('mcpServerStatus/list', { threadId })
  const [server] = listing.data
  if (
    listing.nextCursor ||
    listing.data.length !== 1 ||
    server.name !== 'starquery' ||
    !tools.every((t) => Object.hasOwn(server.tools, t.name))
  ) {
    throw new Error(
      'Could not verify the isolated StarQuery MCP tools. Update Codex and reconnect.',
    )
  }
  return threadId
}

function runTurn(
  rpc: Rpc,
  threadId: string,
  message: string,
  model: string | undefined,
  text: (delta: string) => void,
  signal: AbortSignal,
  effort?: string,
  report?: (update: ProviderUsage) => void,
) {
  return new Promise<void>((resolve, reject) => {
    let turnId: string | undefined
    let interruptSent = false
    let timeout: ReturnType<typeof setTimeout> | undefined
    const streamed = new Set<string>()
    let finished = false
    function finish(error?: Error) {
      if (finished) return
      finished = true
      clearTimeout(timeout)
      signal.removeEventListener('abort', cancel)
      rpc.listen()
      if (error) reject(error)
      else resolve()
    }
    function interrupt() {
      if (finished || !signal.aborted || !turnId || interruptSent) return
      interruptSent = true
      void rpc.request('turn/interrupt', { threadId, turnId }).catch(() => {})
    }
    // Keep the host busy until the previous turn has actually stopped. If the
    // provider never acknowledges cancellation, do not reuse that connection.
    function cancel() {
      timeout = setTimeout(() => rpc.close(), 4000)
      interrupt()
    }
    signal.addEventListener('abort', cancel, { once: true })
    rpc.listen((method, p) => {
      if (method === 'account/rateLimits/updated') {
        const limits = readLimits(p?.rateLimits)
        if (limits.length) report?.({ limits })
        return
      }
      if (p?.threadId !== threadId) return
      if (method === 'turn/started') {
        turnId = p.turn.id
        interrupt()
      }
      if (!turnId || (p.turnId ?? p.turn?.id) !== turnId) return
      if (method === 'thread/tokenUsage/updated') {
        const tokens = readTokens(p.tokenUsage)
        if (tokens) report?.({ tokens })
      }
      if (method === 'item/agentMessage/delta' && typeof p.delta === 'string') {
        streamed.add(p.itemId)
        text(p.delta)
      }
      if (method === 'item/completed' && p.item.type === 'agentMessage' && !streamed.has(p.item.id))
        text(p.item.text)
      if (method === 'turn/completed') {
        const { status, error } = p.turn
        finish(
          status === 'completed' ? undefined : new Error(error?.message ?? 'Codex turn ' + status),
        )
      }
    }, finish)
    if (finished) return
    rpc
      .request('turn/start', { threadId, model, effort, input: [{ type: 'text', text: message }] })
      .then((result) => {
        if (typeof result?.turn?.id !== 'string') throw new Error('Missing Codex turn ID.')
        turnId = result.turn.id
        interrupt()
      })
      .catch((error) => {
        if (finished) return
        finish(error)
        rpc.close()
      })
  })
}

export const codex: AgentProvider = {
  id: 'codex',
  name: 'Codex',
  executable,
  async connect(mcp, custom): Promise<ProviderSession> {
    const path = await findExecutable('codex', 'Codex', custom)
    const root = await mkdtemp(join(tmpdir(), 'starquery-codex-'))
    let connection: Rpc | undefined
    const close = () => {
      const cleanup = () =>
        rm(root, { force: true, recursive: true, maxRetries: 3 }).catch(() => {})
      if (connection) void connection.close().then(cleanup)
      else void cleanup()
    }
    try {
      const { cwd, env } = await profile(root, mcp)
      const rpc = (connection = startCodex(path, cwd, env))
      const init = await rpc.request('initialize', {
        clientInfo: { name: 'starquery', title: 'StarQuery', version: '1.0.0' },
      })
      rpc.initialized()
      const account = await rpc.request('account/read', { refreshToken: false })
      const signedIn = !!account.account
      const limits =
        account.account?.type === 'chatgpt'
          ? rpc
              .request('account/rateLimits/read', {}, 1800)
              .then((r) => readLimits(r?.rateLimitsByLimitId?.codex ?? r?.rateLimits))
              .catch(() => undefined)
          : undefined
      const models: import('../../../types/agent.mts').AgentModel[] = []
      if (signedIn) {
        let cursor: string | undefined
        do {
          const page = await rpc.request('model/list', { cursor, includeHidden: false, limit: 100 })
          for (const m of page.data) {
            const id = m.model || m.id
            if (!id || m.hidden || models.some((v) => v.id === id)) continue
            models.push({
              id,
              name: m.displayName || id,
              description: m.description ?? '',
              isDefault: !!m.isDefault,
              defaultEffort: m.defaultReasoningEffort,
              efforts: (m.supportedReasoningEfforts ?? []).map(
                (e: { reasoningEffort: string; description: string }) => ({
                  id: e.reasoningEffort,
                  description: e.description,
                }),
              ),
            })
          }
          cursor = page.nextCursor
        } while (cursor)
      }
      let threadId: string | undefined
      return {
        status: {
          path,
          version: init.userAgent?.split(' ')[0]?.replace(/^starquery\//, 'Codex ') ?? 'Codex CLI',
          signedIn,
          models,
          limits: await limits,
          loginHint: 'Sign in with codex login using file-based storage, then reconnect.',
        },
        async run(message, model, text, signal, effort, report) {
          if (!signedIn) throw new Error('Sign in with codex login first.')
          const selected = model
            ? models.find((m) => m.id === model)
            : models.find((m) => m.isDefault)
          if (model && !selected) throw new Error('Select an available model in the composer.')
          if (effort && !selected?.efforts.some((e) => e.id === effort))
            throw new Error('This model does not support the selected reasoning effort.')
          threadId ??= await startThread(rpc, cwd, model)
          signal.throwIfAborted()
          await runTurn(rpc, threadId, message, model, text, signal, effort, report)
        },
        close,
      }
    } catch (error) {
      close()
      throw error
    }
  },
}
