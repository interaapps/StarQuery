import { activeReferences } from '@/services/agent-completion'
import type { TokenUsage } from '../../../types/agent.mts'
import { computed, ref, watch, onScopeDispose, reactive } from 'vue'
import { defineStore } from 'pinia'
import { useWorkspaceStore } from './workspace-store'
import { useTabsStore } from './tabs-store'
import { useAuthStore } from './auth-store'
import { isSqlDataSource } from '@/datasources/registry'
import { canAccess, openSql, sourceContext } from '@/services/workspace-actions'
import { attach } from '@/services/agent-context'
import { agentPrefs as prefs, pickModel, pickEffort } from '@/services/agent-settings'
import { confirmProduction, environment, workspaceScope } from '@/services/production'
import { bindWorkspace } from '@/services/agent-workspace'
import {
  chatScope,
  savedChats,
  saveChat,
  deleteChat,
  providerTranscript,
  type Chat,
  type ChatMessage,
} from '@/services/agent-history'
import type { SQLQueryTabData } from '@/types/sql'
import type {
  AgentAttachment,
  AgentMode,
  AgentEvent,
  AgentStatus,
  AgentTurn,
  SetupAction,
  WorkspaceRequest,
  WorkspaceAnswer,
} from '../../../types/agent.mts'

function reason(error: unknown) {
  if (error instanceof Error && error.message.includes('No handler registered'))
    return 'Restart StarQuery to load the updated desktop agent.'
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : 'Agent connection failed.'
}
function freshChat(): Chat {
  return {
    id: crypto.randomUUID?.() ?? String(Date.now()),
    title: '',
    updated: Date.now(),
    pinned: false,
    temporary: !prefs.value.save,
    provider: prefs.value.provider,
    model: prefs.value.model,
    effort: prefs.value.effort,
    workspace: prefs.value.workspace,
    sourceId: '',
    draft: '',
    attachments: [],
    messages: [],
  }
}

export const useAgentStore = defineStore('agent', () => {
  const workspace = useWorkspaceStore(),
    auth = useAuthStore(),
    tabs = useTabsStore()
  const bridge = window.starqueryDesktop?.agent
  const available = !!bridge
  const sidebar = ref(false)
  const historyOpen = ref(false)
  const tabIndex = computed(() => tabs.tabs.findIndex((t) => t.type === 'agent.chat'))
  const inTab = computed(() => tabIndex.value >= 0)
  const providers = ref<import('../../../types/agent.mts').ProviderInfo[]>([])
  const provider = computed(() => prefs.value.provider)
  const status = ref<AgentStatus>()
  const setupStep = ref<SetupAction>()
  const installLog = ref('')
  const installSeconds = ref(0)
  watch(setupStep, (step, _, onCleanup) => {
    installSeconds.value = 0
    if (step !== 'install') return
    const start = Date.now()
    const timer = setInterval(() => {
      installSeconds.value = Math.floor((Date.now() - start) / 1000)
    }, 1000)
    onCleanup(() => clearInterval(timer))
  })
  const setupAction = computed<SetupAction | undefined>(() => {
    const choice = providers.value.find((p) => p.id === provider.value)
    if (!choice?.setup || status.value?.signedIn) return undefined
    if (!choice.detected && choice.setup.install) return 'install'
    return status.value ? 'login' : undefined
  })
  const tokens = ref(new Map<string, TokenUsage>())
  const tokenUsage = computed(() => tokens.value.get(chat.value.id))
  const connecting = ref(false)
  const loading = ref(false)
  const chats = ref<Chat[]>([freshChat()])
  const selected = ref(chats.value[0].id)
  const chat = computed(() => chats.value.find((c) => c.id === selected.value) ?? chats.value[0])
  const sourceId = computed({
    get: () => chat.value.sourceId,
    set: (id: string) => {
      chat.value.sourceId = id ?? ''
    },
  })
  const sources = computed(() =>
    workspace.dataSources.filter(
      (s) =>
        s.projectId === workspace.currentProjectId &&
        isSqlDataSource(s.type, workspace.serverInfo) &&
        canAccess(s),
    ),
  )
  const source = computed(() => sources.value.find((s) => s.id === sourceId.value))
  const messages = computed(() => chat.value.messages)
  const draft = computed({
    get: () => chat.value.draft,
    set: (s: string) => {
      chat.value.draft = s
    },
  })
  const attachments = computed({
    get: () => chat.value.attachments,
    set: (a: AgentAttachment[]) => {
      chat.value.attachments = a
    },
  })
  const sameProvider = computed(() => (chat.value.provider ?? 'codex') === provider.value)
  const model = computed(() =>
    pickModel(
      status.value?.models ?? [],
      sameProvider.value ? chat.value.model : prefs.value.model,
    ),
  )
  const effort = computed(() =>
    pickEffort(model.value, sameProvider.value ? chat.value.effort : prefs.value.effort),
  )
  const error = ref(''),
    storageError = ref('')
  const latest = computed(() => messages.value.slice(-1)[0])
  const running = computed(() => latest.value?.status === 'running')
  const anyRunning = computed(() =>
    chats.value.some((c) => c.messages.slice(-1)[0]?.status === 'running'),
  )
  const scope = computed(() => {
    const server = workspace.currentServer,
      project = workspace.currentProjectId
    return server && project && auth.isAuthenticated
      ? chatScope(server, project, auth.currentUser?.id)
      : ''
  })
  // A grant belongs to this chat in this signed-in session. Only the mode used
  // on a past message is persisted. Reopening history never restores a grant.
  const grants = reactive(new Set<string>())
  const mode = computed<AgentMode>(() =>
    chat.value.workspace && grants.has(chat.value.id) ? 'full' : 'suggest',
  )
  const projectEnvironment = computed(() => {
    const { currentServer: server, currentProjectId: project } = workspace
    return server && project ? environment(workspaceScope(server, project)) : 'Default'
  })

  function revoke(c: Chat) {
    if (!grants.delete(c.id)) return
    const current = c.messages[c.messages.length - 1]
    if (current?.mode === 'full' && current.status === 'running') stop(current.id)
  }
  watch(
    [projectEnvironment, () => workspace.currentServer?.url],
    () => {
      for (const c of chats.value) revoke(c)
    },
    { flush: 'sync' },
  )

  async function setMode(value: AgentMode) {
    const c = chat.value
    if (value !== 'full') return revoke(c)
    const { currentServer: server, currentProjectId: project } = workspace
    if (
      !bridge ||
      !status.value?.signedIn ||
      !scope.value ||
      !server ||
      !project ||
      !c.workspace ||
      mode.value === 'full' ||
      loading.value
    )
      return
    const version = generation
    const env = projectEnvironment.value
    if (
      env === 'Production' &&
      !(await confirmProduction(
        {
          ...workspaceScope(server, project),
          sourceId: '',
          sourceName: workspace.currentProject?.name ?? 'Current project',
        },
        'Enable full access for this chat on all permitted sources in this project? The agent can make StarQuery API requests, change local column links, run SQL, change or delete data, save interface drafts and save or run workflows without further prompts.',
      ))
    )
      return
    if (
      version === generation &&
      chat.value === c &&
      c.workspace &&
      projectEnvironment.value === env
    )
      grants.add(c.id)
  }
  let previousTab: string | undefined
  let generation = 0
  let archiveVersion = 0
  const jobs = new Map<
    string,
    { chat: Chat; controller: AbortController; call: ReturnType<typeof bindWorkspace> }
  >()
  const approvals = new Map<string, (ok: boolean) => void>()

  function save(c: Chat) {
    if (
      !bridge ||
      !scope.value ||
      loading.value ||
      c.temporary ||
      !chats.value.some((item) => item.id === c.id)
    )
      return
    const key = scope.value
    const empty = !c.messages.length && !c.title && !c.draft && !c.attachments.length
    const write = empty ? deleteChat(key, c.id) : saveChat(key, c)
    void write.catch(() => {
      if (scope.value === key)
        storageError.value = 'Could not save this conversation on this device.'
    })
  }
  function select(id: string) {
    selected.value = id
    error.value = ''
  }
  function newChat() {
    if (loading.value) return
    const c = freshChat()
    chats.value = [
      c,
      ...chats.value.filter((t) => t.messages.length || t.draft || t.title || t.attachments.length),
    ]
    select(c.id)
    if (provider.value && !status.value && !connecting.value) void connect()
  }
  async function remove(id: string) {
    const c = chats.value.find((t) => t.id === id)
    if (!c || c.messages.slice(-1)[0]?.status === 'running') return
    const key = scope.value
    if (!c.temporary) {
      try {
        await deleteChat(key, id)
      } catch {
        storageError.value = 'Could not delete the conversation.'
        return
      }
    }
    if (scope.value !== key) return
    revoke(c)
    tokens.value.delete(id)
    void bridge?.forget(id)
    const remaining = chats.value.filter((t) => t.id !== id)
    chats.value = remaining.length ? remaining : [freshChat()]
    if (selected.value === id) select(chats.value[0].id)
  }
  function access(enabled: boolean) {
    if (running.value) return
    error.value = ''
    if (!enabled) {
      revoke(chat.value)
      chat.value.references = undefined
    }
    chat.value.workspace = enabled
    tokens.value.delete(chat.value.id)
    void bridge?.forget(chat.value.id)
    save(chat.value)
  }
  const checking = new Set<string>()
  async function loadEfforts(model?: import('../../../types/agent.mts').AgentModel) {
    if (!bridge || !model?.loadEfforts || checking.has(model.id)) return
    const version = generation
    checking.add(model.id)
    try {
      const data = await bridge.modelOptions(model.id)
      if (version === generation && data?.id === model.id) Object.assign(model, data)
    } catch (e) {
      if (version === generation) error.value = reason(e)
    } finally {
      checking.delete(model.id)
    }
  }
  function chooseModel(id: string) {
    chat.value.provider = provider.value
    chat.value.model = id
    chat.value.effort = pickEffort(model.value, '')
  }
  function decide(callId: string, ok: boolean) {
    approvals.get(callId)?.(ok)
  }
  async function tool(id: string, output: WorkspaceRequest) {
    const job = jobs.get(id)
    if (!job || job.controller.signal.aborted) return
    let result: WorkspaceAnswer
    try {
      // Vue proxies (especially open result columns) cannot cross Electron IPC.
      // Send exactly the bounded JSON representation that was validated.
      const encoded = JSON.stringify(await job.call(output))
      if (new TextEncoder().encode(encoded).length > 65536)
        throw new Error('Result exceeds 64 KiB. Narrow the request.')
      result = { data: JSON.parse(encoded) }
    } catch (e) {
      result = {
        error:
          e instanceof Error && e.name === 'Error'
            ? e.message
            : 'Request failed or access denied. Do not retry changes.',
      }
    }
    if (jobs.get(id) === job && !job.controller.signal.aborted) {
      if (
        [
          'request_starquery_api',
          'request_redis',
          'set_column_relation',
          'request_sql',
          'request_http',
          'create_interface',
          'update_interface',
          'create_workflow',
          'update_workflow',
          'run_workflow',
          'link_workflow',
        ].includes(output.name)
      )
        save(job.chat)
      await bridge?.answer(id, output.callId, result)
    }
  }
  function receive({ id, output }: AgentEvent) {
    const job = jobs.get(id)
    const msg = job?.chat.messages.slice(-1)[0]
    if (!job || !msg || msg.id !== id || msg.status !== 'running') return
    if (output.type === 'usage') {
      if (output.tokens) tokens.value.set(job.chat.id, output.tokens)
      if (output.limits && status.value) {
        const limits = new Map(status.value.limits?.map((l) => [l.id, l]))
        for (const entry of output.limits) {
          const previous = limits.get(entry.id)
          limits.set(entry.id, {
            ...entry,
            minutes: entry.minutes ?? previous?.minutes,
            reset: entry.reset ?? previous?.reset,
          })
        }
        status.value.limits = [...limits.values()]
      }
      return
    }
    if (output.type === 'workspace') {
      void tool(id, output).catch(() => stop(id))
      return
    }
    if (output.type === 'end') {
      jobs.delete(id)
      job.controller.abort()
      msg.status = output.status
      msg.error = output.error
      for (const block of msg.blocks)
        if ('state' in block) {
          if (block.state === 'pending') block.state = 'expired'
          if (block.state === 'running') block.state = 'unknown'
        }
      if (output.status !== 'completed') void bridge?.forget(job.chat.id)
      job.chat.updated = Date.now()
      save(job.chat)
      return
    }
    if (job.controller.signal.aborted) return
    const last = msg.blocks.slice(-1)[0]
    if (last?.type === 'text' && output.type === 'text') last.text += output.text
    else msg.blocks.push(output)
  }
  const unsubscribe = bridge?.subscribe(receive)

  function changeProvider(id: string) {
    if (!bridge || connecting.value || anyRunning.value || provider.value === id) return
    if (id && !providers.value.some((p) => p.id === id)) return
    const saved = prefs.value
    if (saved.provider)
      saved.defaults[saved.provider] = { model: saved.model, effort: saved.effort }
    reset()
    error.value = ''
    saved.provider = id
    saved.model = saved.defaults[id]?.model ?? ''
    saved.effort = saved.defaults[id]?.effort ?? ''
    if (!chat.value.messages.length || id) {
      chat.value.provider = id
      chat.value.model = saved.model
      chat.value.effort = saved.effort
    }
    if (id) void connect()
  }
  async function connect(pick: boolean | 'auto' = false, action?: SetupAction) {
    if (!bridge || connecting.value || anyRunning.value) return
    const version = ++generation
    const id = provider.value
    grants.clear()
    connecting.value = true
    error.value = ''
    try {
      // A regular reconnect never installs software or launches a login. After an
      // explicit install, check for an existing login before opening the browser.
      let step = action
      while (version === generation) {
        if (step) {
          setupStep.value = step
          if (step === 'install') installLog.value = ''
          const completed = await bridge.setup(id, step, (text) => {
            if (version === generation && setupStep.value === 'install') installLog.value = text
          })
          if (version !== generation) return
          // A verified Claude login already owns the connected session. Repeating
          // automatic discovery here could select a different local installation.
          if (typeof completed === 'object') {
            tokens.value.clear()
            status.value = completed
            return
          }
          // A renderer hot reload can leave an older desktop process running
          // that still completes setup but never sends preview events.
          if (step === 'install' && !installLog.value)
            installLog.value = completed ? 'Installer finished.' : 'Installation cancelled.'
          setupStep.value = undefined
          if (!completed) {
            const choices = await bridge.providers()
            if (version === generation) providers.value = choices
            return
          }
        }
        const choices = await bridge.providers()
        if (version !== generation) return
        providers.value = choices
        if (!id) return
        const choice = providers.value.find((p) => p.id === id)
        if (!choice) throw new Error('Choose an available provider.')
        if (!pick && !choice.detected && choice.setup?.install) {
          status.value = undefined
          await bridge.reset()
          if (step)
            throw new Error('CLI not found after setup. Choose its executable or reconnect.')
          return
        }
        const result = await bridge.connect(id, pick)
        if (!result || version !== generation) return
        tokens.value.clear()
        status.value = result
        choice.detected = true
        if (!step || result.signedIn) return
        if (step === 'login') {
          error.value =
            'Sign-in could not be verified. Try the terminal instructions, then reconnect.'
          return
        }
        step = 'login'
      }
    } catch (e) {
      // Auto-detect may just have cleared a stale saved path. An installer may
      // have completed before returning an error. Recheck before offering setup.
      if (version === generation && (pick || setupStep.value === 'install')) {
        const choices = await bridge.providers().catch(() => undefined)
        if (choices && version === generation) providers.value = choices
      }
      if (version === generation) {
        if (!setupStep.value) status.value = undefined
        if (setupStep.value === 'install' && !installLog.value)
          installLog.value = 'Installation failed.'
        error.value = reason(e)
      }
    } finally {
      if (version === generation) {
        connecting.value = false
        setupStep.value = undefined
      }
    }
  }
  function setup() {
    if (setupAction.value) void connect(false, setupAction.value)
  }
  function cancelSetup() {
    if (setupStep.value) void bridge?.cancelSetup().catch(() => {})
  }
  function reset() {
    generation++
    grants.clear()
    historyOpen.value = false
    for (const job of jobs.values()) job.controller.abort()
    jobs.clear()
    tokens.value.clear()
    approvals.clear()
    if (bridge) void bridge.reset().catch(() => {})
    connecting.value = false
    setupStep.value = undefined
    installLog.value = ''
    status.value = undefined
  }
  onScopeDispose(() => {
    unsubscribe?.()
    reset()
  })
  watch(
    scope,
    async (key) => {
      if (!bridge) return
      const version = ++archiveVersion
      // An abort can resolve an approval synchronously. Block every write
      // until the prior workspace is detached, including on logout.
      loading.value = true
      reset()
      sidebar.value = false
      tabs.closeTabsMatching((t) => t.type === 'agent.chat')
      previousTab = undefined
      loading.value = !!key
      storageError.value = ''
      chats.value = [freshChat()]
      select(chats.value[0].id)
      if (!key) return
      try {
        const records = await savedChats(key)
        if (archiveVersion !== version || !records.length) return
        chats.value = records
        select(records[0].id)
      } catch {
        if (archiveVersion === version) storageError.value = 'Could not load saved conversations.'
      } finally {
        if (archiveVersion === version) loading.value = false
      }
    },
    { immediate: true, flush: 'sync' },
  )
  watch(
    () => [
      chat.value.id,
      draft.value,
      sourceId.value,
      chat.value.model,
      chat.value.effort,
      attachments.value,
    ],
    () => save(chat.value),
    { deep: true },
  )
  watch(
    () => [prefs.value.model, prefs.value.effort, prefs.value.workspace, prefs.value.save],
    () => {
      const c = chat.value
      if (!c.messages.length && !c.draft && !c.attachments.length && !c.title) {
        c.model = prefs.value.model
        c.effort = prefs.value.effort
        c.temporary = !prefs.value.save
        c.workspace = prefs.value.workspace
      }
    },
  )
  watch(
    inTab,
    (active) => {
      if (active) sidebar.value = false
    },
    { flush: 'sync' },
  )
  function show(asTab = false) {
    if (!bridge) return
    historyOpen.value = false
    const server = workspace.currentServer
    const current = tabs.tabs[tabs.currentTab]
    if (
      !sourceId.value &&
      !messages.value.length &&
      current &&
      current.data.serverId === server?.id &&
      current.data.projectId === workspace.currentProjectId &&
      sources.value.some((s) => s.id === current.data.sourceId)
    )
      sourceId.value = current.data.sourceId
    if (provider.value && !status.value && !connecting.value) void connect()
    if (asTab && server) {
      if (current?.type !== 'agent.chat') previousTab = current?.id
      sidebar.value = false
      if (tabs.partner) tabs.toggleSplit()
      if (inTab.value) tabs.focusPane(tabIndex.value)
      else
        tabs.openNewTab({
          id: 'agent.chat',
          type: 'agent.chat',
          name: 'Agent',
          data: {
            serverId: server.id,
            serverUrl: server.url,
            projectId: workspace.currentProjectId ?? '',
            sourceId: '',
            sourceName: 'Agent',
          },
        })
    } else {
      if (inTab.value) {
        tabs.closeTabsMatching((t) => t.type === 'agent.chat')
        const index = tabs.tabs.findIndex((t) => t.id === previousTab)
        if (index !== -1) tabs.focusPane(index)
      }
      sidebar.value = true
    }
  }

  function askWorkflow(id?: string, name?: string) {
    if (loading.value) return
    if (running.value || draft.value || attachments.value.length) newChat()
    show(true)
    draft.value = id
      ? 'Edit the workflow “' + name + '” (' + id + '). '
      : 'Create a reusable workflow for '
    if (!chat.value.workspace) error.value = 'Enable Workspace access to work with workflows.'
  }
  function askInterface(id?: string, name?: string) {
    if (loading.value) return
    if (running.value || draft.value || attachments.value.length) newChat()
    show(!id)
    draft.value = id
      ? 'Edit the interface “' + name + '” (' + id + '). '
      : 'Create a dashboard for ' + (name ? 'the table “' + name + '”. ' : '')
    if (!chat.value.workspace) error.value = 'Enable Workspace access to work with interfaces.'
  }

  function add(data: SQLQueryTabData, value: AgentAttachment) {
    if (!inTab.value || tabs.currentTab !== tabIndex.value) show()
    if (
      !sources.value.some((s) => s.id === data.sourceId) ||
      data.projectId !== workspace.currentProjectId ||
      data.serverId !== workspace.currentServerId ||
      data.serverUrl !== workspace.currentServer?.url
    ) {
      error.value = 'Switch to the source workspace first.'
      return
    }
    if (attachments.value.length && sourceId.value !== data.sourceId) {
      error.value = 'Remove pending attachments before changing the focused source.'
      return
    }
    try {
      const updated = attach(attachments.value, value)
      sourceId.value = data.sourceId
      attachments.value = updated
      error.value = ''
    } catch (e) {
      error.value = reason(e)
    }
  }

  async function send() {
    const prompt = draft.value.trim()
    if (
      !bridge ||
      !status.value?.signedIn ||
      !prompt ||
      running.value ||
      connecting.value ||
      loading.value ||
      !scope.value
    )
      return
    if (sourceId.value && !source.value) {
      error.value = 'Select a valid datasource.'
      return
    }
    const c = chat.value
    const id = crypto.randomUUID()
    const references =
      c.workspace && c.references?.length ? activeReferences(prompt, c.references) : undefined
    const turnMode = mode.value
    const selectedModel = model.value?.id ?? ''
    const selectedEffort = effort.value
    c.provider = provider.value
    c.model = selectedModel
    c.effort = selectedEffort
    const turn: AgentTurn = {
      id,
      chatId: c.id,
      prompt,
      model: model.value?.id,
      effort: effort.value || undefined,
      instructions: prefs.value.instructions.trim() || undefined,
      history: providerTranscript(c, provider.value),
      context: {
        references,
        mode: turnMode,
        workspace: c.workspace,
        focus: c.workspace ? source.value?.id : undefined,
        dialect: source.value?.type,
        attachments: c.attachments,
      },
    }
    const msg = reactive<ChatMessage>({
      provider: provider.value,
      id,
      mode: turnMode,
      prompt,
      references,
      sourceId: sourceId.value,
      model: model.value?.name ?? '',
      effort: effort.value,
      workspace: c.workspace,
      attachments: c.attachments,
      blocks: [],
      status: 'running',
    })
    if (!c.title) c.title = prompt.replace(/\s+/g, ' ').slice(0, 72)
    c.messages.push(msg)
    c.updated = Date.now()
    c.draft = ''
    c.references = undefined
    c.attachments = []
    error.value = ''
    save(c)
    const controller = new AbortController()
    const { signal } = controller
    const call = bindWorkspace(signal, turnMode, (approval) => {
      signal.throwIfAborted()
      // Upgrading while a suggestion is pending must never approve it.
      const automatic = turnMode === 'full'
      if (automatic && !grants.has(c.id)) throw new Error('Full access was revoked.')
      approval.state = automatic ? 'running' : 'pending'
      msg.blocks.push(approval)
      save(c)
      if (automatic) return Promise.resolve(true)
      return new Promise<boolean>((resolve) => {
        const expire = () => finish(false)
        const finish = (ok: boolean) => {
          approvals.delete(approval.callId)
          signal.removeEventListener('abort', expire)
          approval.state = signal.aborted ? 'expired' : ok ? 'running' : 'declined'
          save(c)
          resolve(ok && !signal.aborted)
        }
        approvals.set(approval.callId, finish)
        signal.addEventListener('abort', expire, { once: true })
      })
    })
    jobs.set(id, { chat: c, controller, call })
    try {
      await bridge.send(JSON.parse(JSON.stringify(turn)))
    } catch (e) {
      receive({ id, output: { type: 'end', status: 'failed', error: reason(e) } })
    }
  }
  function stop(id = latest.value?.id) {
    if (id && jobs.has(id)) {
      jobs.get(id)?.controller.abort()
      void bridge?.stop(id)
    }
  }
  function target(id: string) {
    return sources.value.find((s) => s.id === id && canAccess(s, true))
  }
  function open(sql: string, id: string) {
    const s = target(id)
    const data = s && sourceContext(s)
    if (data) openSql(data, sql, 'Agent · ' + data.sourceName)
  }
  return {
    available,
    sidebar,
    historyOpen,
    mode,
    setMode,
    projectEnvironment,
    inTab,
    providers,
    changeProvider,
    provider,
    status,
    setup,
    setupStep,
    installLog,
    installSeconds,
    setupAction,
    cancelSetup,
    tokenUsage,
    connecting,
    loading,
    model,
    effort,
    sources,
    sourceId,
    source,
    draft,
    messages,
    attachments,
    error,
    latest,
    running,
    anyRunning,
    show,
    askInterface,
    askWorkflow,
    connect,
    newChat,
    add,
    send,
    stop,
    open,
    storageError,
    chats,
    chat,
    select,
    save,
    remove,
    access,
    chooseModel,
    loadEfforts,
    decide,
    target,
  }
})
