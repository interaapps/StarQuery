import { homedir } from 'node:os'
import { join } from 'node:path'
import { checkSelection, cliModel, executableName, findExecutable, privateProfile } from './cli.mts'
import { startRpc } from './codex-rpc.mts'
import { instructions } from './instructions.mts'
import type { AgentProvider, ProviderSession } from './provider.mts'
import type { AgentModel } from '../../../types/agent.mts'

type Choice = { value: string; name: string; description?: string }
type Option = {
  id: string
  category?: string
  currentValue: string
  options: (Choice | { options: Choice[] })[]
}
function choices(option?: Option) {
  return option?.options?.flatMap((o) => ('options' in o ? o.options : [o])) ?? []
}
function modelList(session: any, options: Option[]): AgentModel[] {
  const option = options.find((o) => o.category === 'model' || o.id === 'model')
  const variants = options.find((o) => o.category === 'thought_level' || o.id === 'effort')
  const current = option?.currentValue ?? session.models?.currentModelId
  const items = choices(option)
  if (!items.length)
    for (const m of session.models?.availableModels ?? [])
      items.push({ value: m.modelId, name: m.name, description: m.description })
  if (!items.length) return [cliModel('default', 'OpenCode default')]
  return items.map(({ value: id, name, description }, i) => ({
    id,
    name: name || id,
    description: description ?? '',
    isDefault: current ? id === current : i === 0,
    loadEfforts: !!option && id !== current,
    ...(id === current && variants
      ? {
          defaultEffort: variants.currentValue,
          efforts: choices(variants).map((v) => ({
            id: v.value,
            description: v.description ?? v.name,
          })),
        }
      : { efforts: [] }),
  }))
}

export const opencode: AgentProvider = {
  id: 'opencode',
  name: 'OpenCode',
  executable: executableName('opencode'),
  async connect(mcp, custom): Promise<ProviderSession> {
    const path = await findExecutable('opencode', 'OpenCode', custom)
    const profile = await privateProfile('opencode', path)
    let rpc: ReturnType<typeof startRpc> | undefined
    let sessionId: string | undefined
    let canDelete = false
    async function close() {
      if (rpc) {
        if (canDelete && sessionId)
          await rpc.request('session/delete', { sessionId }, 1200).catch(() => {})
        await rpc.close()
      }
      await profile.clean()
    }
    try {
      const version = await profile.version()
      const { cwd, env } = profile
      const data = process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
      if (version.startsWith('1.')) {
        await profile.linkLogin(
          join(data, 'opencode', 'auth.json'),
          '.local/share/opencode/auth.json',
        )
        env.OPENCODE_DISABLE_AUTOUPDATE = 'true'
        env.OPENCODE_DISABLE_CLAUDE_CODE = 'true'
        await profile.config('.config/opencode/opencode.json', {
          permission: { '*': 'deny', 'starquery_*': 'allow' },
          share: 'disabled',
          autoupdate: false,
          snapshot: false,
        })
      } else if (Number.parseInt(version) >= 2) {
        // v2 owns login state in its SQLite store. Only point the CLI at the
        // data directory, never import its global configuration or plugins.
        env.XDG_DATA_HOME = data
        if (process.env.OPENCODE_DB) env.OPENCODE_DB = process.env.OPENCODE_DB
        await profile.config('.config/opencode/opencode.json', {
          permissions: [
            { action: '*', resource: '*', effect: 'deny' },
            { action: 'starquery_*', resource: '*', effect: 'allow' },
          ],
        })
      } else throw new Error('Install OpenCode with ACP and HTTP MCP support.')
      const client = (rpc = startRpc('OpenCode', path, ['acp'], cwd, env, true))
      const init = await client.request('initialize', {
        protocolVersion: 1,
        clientCapabilities: {},
        clientInfo: { name: 'starquery', version: '1.0.0' },
      })
      if (!init.agentCapabilities?.mcpCapabilities?.http)
        throw new Error('Update OpenCode to an ACP version with HTTP MCP support.')
      canDelete = !!init.agentCapabilities?.sessionCapabilities?.delete
      const session = await client.request('session/new', {
        cwd,
        mcpServers: [
          {
            type: 'http',
            name: 'starquery',
            url: mcp.url,
            headers: [{ name: 'Authorization', value: 'Bearer ' + mcp.token }],
          },
        ],
      })
      if (!session.sessionId) throw new Error('OpenCode did not create an ACP session.')
      sessionId = session.sessionId
      const options: Option[] = session.configOptions ?? []
      const models = modelList(session, options)
      const modelConfig = options.find((o) => o.category === 'model' || o.id === 'model')
      let effortConfig = options.find((o) => o.category === 'thought_level' || o.id === 'effort')
      let current = models.find((m) => m.isDefault)?.id
      let level = effortConfig?.currentValue
      let input = 0,
        output = 0,
        total = 0
      // ACP only advertises effort choices for the selected model. Serialize
      // config changes so a late picker response cannot override a prompt.
      let configuring = Promise.resolve()
      function select(id: string) {
        const selected = models.find((m) => m.id === id)!
        const pending = configuring.then(async () => {
          if (id === current) return selected
          if (modelConfig) {
            const result = await client.request('session/set_config_option', {
              sessionId,
              configId: modelConfig.id,
              value: id,
            })
            const updated: Option[] = result?.configOptions ?? []
            effortConfig = updated.find((o) => o.category === 'thought_level' || o.id === 'effort')
            level = effortConfig?.currentValue
            selected.defaultEffort = level
            selected.efforts = choices(effortConfig).map((v) => ({
              id: v.value,
              description: v.description ?? v.name,
            }))
            selected.loadEfforts = false
          } else await client.request('session/set_model', { sessionId, modelId: id })
          current = id
          return selected
        })
        configuring = pending.then(
          () => {},
          () => {},
        )
        return pending
      }
      return {
        status: {
          path,
          version: 'OpenCode ' + version,
          models,
          signedIn: true,
          loginHint: 'For models that require an account, run opencode auth login.',
        },
        modelOptions: select,
        async run(message, model, text, signal, effort, report) {
          checkSelection(models, model)
          let kill: ReturnType<typeof setTimeout> | undefined
          signal.throwIfAborted()
          function stop() {
            client.notify('session/cancel', { sessionId })
            kill = setTimeout(() => void client.close(), 2000)
          }
          signal.addEventListener('abort', stop, { once: true })
          client.listen((method, params) => {
            if (method !== 'session/update' || params.sessionId !== sessionId || signal.aborted)
              return
            const update = params.update
            if (
              update?.sessionUpdate === 'agent_message_chunk' &&
              update.content?.type === 'text' &&
              typeof update.content.text === 'string'
            )
              text(update.content.text)
          })
          try {
            await select(model ?? models.find((m) => m.isDefault)!.id)
            signal.throwIfAborted()
            checkSelection(models, model, effort)
            if (effort && effortConfig && effort !== level) {
              await client.request('session/set_config_option', {
                sessionId,
                configId: effortConfig.id,
                value: effort,
              })
              level = effort
            }
            signal.throwIfAborted()
            const response = await client.request(
              'session/prompt',
              { sessionId, prompt: [{ type: 'text', text: instructions + '\n\n' + message }] },
              305000,
            )
            if (response.stopReason !== 'end_turn')
              throw new Error('OpenCode stopped: ' + response.stopReason)
            const usage = response.usage
            if (usage && Number.isSafeInteger(usage.totalTokens)) {
              input += usage.inputTokens ?? 0
              output += usage.outputTokens ?? 0
              total += usage.totalTokens
              report?.({ tokens: { input, output, total, last: usage.totalTokens } })
            }
          } finally {
            clearTimeout(kill)
            client.listen()
            signal.removeEventListener('abort', stop)
          }
        },
        close,
      }
    } catch (e) {
      await close()
      throw e
    }
  },
}
