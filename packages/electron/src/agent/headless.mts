import type { AgentModel } from '../../../types/agent.mts'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  checkSelection,
  cliModel,
  executableName,
  privateProfile,
  selectExecutable,
  streamCli,
  type Profile,
} from './cli.mts'
import { instructions } from './instructions.mts'
import type { AgentProvider, ProviderSession } from './provider.mts'
import type { McpConnection } from './mcp.mts'

const efforts = ['low', 'medium', 'high', 'xhigh', 'max']

async function configureClaude(profile: Profile, mcp: McpConnection) {
  // Claude's OS keychain is tied to its original config directory. Isolate
  // discovery with the CLI flags instead of cloning user settings or sessions.
  profile.env.HOME = homedir()
  profile.env.USERPROFILE = homedir()
  for (const key of ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY']) {
    if (process.env[key]) profile.env[key] = process.env[key]
  }
  profile.env.ENABLE_TOOL_SEARCH = 'false'
  const version = await profile.version()
  const auth = await profile.probe(['auth', 'status'])
  let signedIn = auth.ok
  if (auth.ok && auth.stdout.startsWith('{')) signedIn = JSON.parse(auth.stdout).loggedIn !== false
  const config = await profile.config('mcp.json', {
    mcpServers: {
      starquery: {
        type: 'http',
        url: mcp.url,
        headers: { Authorization: 'Bearer ' + mcp.token },
      },
    },
  })
  return {
    version: 'Claude Code ' + version,
    signedIn,
    loginHint:
      'Sign in with claude auth login, then reconnect. If claude is not on PATH, use the executable path in Settings → Providers.',
    models: [
      cliModel('default', 'Claude default', efforts),
      cliModel('sonnet', 'Sonnet', efforts.slice(0, 3)),
      cliModel('opus', 'Opus', efforts),
      cliModel('haiku', 'Haiku'),
    ],
    args: [
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--no-session-persistence',
      '--disable-slash-commands',
      '--setting-sources',
      '',
      '--settings',
      JSON.stringify({ disableAllHooks: true }),
      '--tools',
      '',
      '--strict-mcp-config',
      '--mcp-config',
      config,
      '--permission-mode',
      'dontAsk',
      '--allowedTools',
      'mcp__starquery',
      '--system-prompt',
      instructions,
    ],
  }
}

export function antigravityModels(listing: string) {
  const levels = ['none', ...efforts]
  const models: AgentModel[] = [cliModel('default', 'Antigravity default', levels)]
  for (const line of listing.split('\n')) {
    // agy models lists slugs with optional display labels and table borders.
    const id = line.match(
      /\b(?:gemini|claude|gpt|deepseek|qwen|llama|custom)-[a-z0-9][a-z0-9.-]*/i,
    )?.[0]
    if (!id || models.some((m) => m.id === id)) continue
    models.push(cliModel(id, id, id.includes('orchestrator') ? [] : levels))
  }
  return models
}
async function configureAntigravity(profile: Profile, mcp: McpConnection) {
  const login = '.gemini/antigravity-cli/antigravity-oauth-token'
  await profile.linkLogin(join(homedir(), login), login)
  const version = await profile.version()
  const auth = await profile.probe(['--no-server', 'login', '--status'])
  const listing = auth.ok
    ? await profile.probe(['--no-server', 'models']).catch(() => undefined)
    : undefined
  const settings = await profile.config('.gemini/antigravity-cli/settings.json', {
    toolPermission: 'request-review',
    allowNonWorkspaceAccess: false,
    disableSlashCommands: true,
    permissions: {
      allow: ['mcp(starquery/*)'],
      deny: ['command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)'],
    },
  })
  await profile.config('.gemini/config/mcp_config.json', {
    mcpServers: {
      starquery: {
        serverUrl: mcp.url,
        headers: { Authorization: 'Bearer ' + mcp.token },
        timeoutSeconds: 310,
      },
    },
  })
  return {
    version: 'Antigravity ' + version,
    signedIn: auth.ok,
    loginHint: 'Sign in with agy login, then reconnect.',
    models: antigravityModels(listing?.ok ? listing.stdout : ''),
    args: [
      '--no-server',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--disable-slash-commands',
      '--settings',
      settings,
    ],
  }
}

function provider(
  id: string,
  name: string,
  binary: string,
  configure: typeof configureClaude,
): AgentProvider {
  return {
    id,
    name,
    executable: executableName(binary),
    async connect(mcp, custom): Promise<ProviderSession> {
      // Only retry discovery during setup. Never replay a message on another CLI.
      return selectExecutable(binary, name, custom, async (path) => {
        const profile = await privateProfile(binary, path)
        const { args, ...status } = await configure(profile, mcp).catch(async (error) => {
          await profile.clean()
          throw error
        })
        const isClaude = id === 'claude'
        let closed = false
        let running: Promise<void> | undefined
        let inputTokens = 0,
          outputTokens = 0,
          total = 0
        return {
          status: { ...status, path },
          replayHistory: true,
          async run(message, model, text, signal, effort, report) {
            if (closed || running)
              throw new Error('Reconnect the provider before starting another message.')
            if (!status.signedIn) throw new Error(status.loginHint)
            checkSelection(status.models, model, effort)
            const flags = [...args]
            if (model && model !== 'default') flags.push('--model', model)
            if (effort && effort !== 'default') flags.push('--effort', effort)
            const input = isClaude
              ? { type: 'user', message: { role: 'user', content: message } }
              : { event: 'user', message: { content: instructions + '\n\n' + message } }
            let streamed = false,
              done = false
            function delta(part: unknown) {
              if (typeof part === 'string' && part) {
                streamed = true
                text(part)
              }
            }
            function receive(packet: any) {
              if (done) return
              if (isClaude && packet.type === 'system' && packet.subtype === 'init') {
                const servers = packet.mcp_servers
                if (
                  Array.isArray(servers) &&
                  !servers.some((s) => s.name === 'starquery' && s.status === 'connected')
                )
                  throw new Error(
                    'Claude Code could not connect to StarQuery MCP. Check the CLI version and MCP policy.',
                  )
              }
              if (
                isClaude &&
                packet.type === 'stream_event' &&
                packet.event?.delta?.type === 'text_delta'
              )
                delta(packet.event.delta.text)
              if (
                !isClaude &&
                packet.event === 'step_update' &&
                packet.step_update?.step_type === 'agent_response'
              )
                delta(packet.step_update.text_delta)
              if (isClaude ? packet.type !== 'result' : packet.event !== 'result') return
              const result = isClaude ? packet : packet.result
              if (
                !result ||
                (isClaude
                  ? result.is_error || result.subtype !== 'success'
                  : result.status !== 'SUCCESS')
              ) {
                throw new Error(
                  name +
                    ' could not complete the request. Check the selected model, reasoning level and sign-in.',
                )
              }
              done = true
              if (!streamed) delta(isClaude ? result.result : result.response)
              const usage = result.usage
              if (
                usage &&
                Number.isSafeInteger(usage.input_tokens) &&
                Number.isSafeInteger(usage.output_tokens)
              ) {
                const cache = isClaude
                  ? (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0)
                  : 0
                const last = usage.total_tokens ?? usage.input_tokens + usage.output_tokens + cache
                inputTokens += usage.input_tokens + cache
                outputTokens += usage.output_tokens
                total += last
                report?.({ tokens: { input: inputTokens, output: outputTokens, last, total } })
              }
            }
            try {
              running = streamCli(profile, flags, input, signal, receive)
              await running
              if (!done)
                throw new Error(
                  name + ' ended without a final response. Check the CLI version and login.',
                )
            } finally {
              running = undefined
            }
          },
          close() {
            closed = true
            if (running) void running.then(profile.clean, profile.clean)
            else void profile.clean()
          },
        }
      })
    },
  }
}

export const claude = provider('claude', 'Claude Code', 'claude', configureClaude)
export const antigravity = provider('antigravity', 'Antigravity', 'agy', configureAntigravity)
