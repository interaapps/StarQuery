import type { AgentEvent, AgentTurn, WorkspaceAnswer } from '../../../types/agent.mts'
import { createAgentHost } from './host.mts'
import type { AgentProvider } from './provider.mts'

// A CLI thread and its private MCP endpoint belong to exactly one chat. Idle
// processes can be reclaimed since the next turn carries recent history.
export function createSessions(emit: (event: AgentEvent) => void) {
  type Entry = { host: ReturnType<typeof createAgentHost>; turn?: string; starting?: boolean }
  const entries = new Map<string, Entry>()
  let selected: { provider: AgentProvider; path?: string } | undefined

  function forget(chat: string) {
    entries.get(chat)?.host.reset()
    entries.delete(chat)
  }
  function reset() {
    for (const id of entries.keys()) forget(id)
    selected = undefined
  }
  function create(): Entry {
    const entry: Entry = {
      host: createAgentHost((event) => {
        if (event.id !== entry.turn) return
        if (event.output.type === 'end') entry.turn = undefined
        emit(event)
      }),
    }
    return entry
  }
  async function connect(provider: AgentProvider, path?: string) {
    reset()
    const idle = create()
    entries.set('', idle)
    try {
      const status = await idle.host.connect(provider, path)
      if (!status || entries.get('') !== idle) return null
      selected = { provider, path }
      return status
    } catch (error) {
      if (entries.get('') === idle) forget('')
      throw error
    }
  }
  function find(id: string) {
    return [...entries.values()].find((e) => e.turn === id)
  }
  async function send(turn: AgentTurn) {
    const chat = turn.chatId
    if (!selected || !chat || typeof chat !== 'string') throw new Error('Connect a provider first.')
    let entry = entries.get(chat) ?? entries.get('')
    if (entry?.turn || find(turn.id)) throw new Error('Message is already running.')
    if (!entry && entries.size >= 4) {
      const idle = [...entries].find(([, e]) => !e.turn)
      if (!idle) throw new Error('Four chats are already running. Stop one to start another.')
      forget(idle[0])
    }
    const start = !entry
    entry ??= create()
    entries.delete('')
    entries.delete(chat)
    entries.set(chat, entry)
    entry.turn = turn.id
    try {
      if (start) {
        entry.starting = true
        const status = await entry.host.connect(selected.provider, selected.path)
        if (!status || entries.get(chat) !== entry) return
        entry.starting = false
      }
      entry.host.send(turn)
    } catch (error) {
      if (entries.get(chat) === entry) forget(chat)
      throw error
    }
  }
  function stop(id: string) {
    for (const [chat, e] of entries) {
      if (e.turn !== id) continue
      if (e.starting) {
        forget(chat)
        emit({ id, output: { type: 'end', status: 'interrupted' } })
      } else e.host.stop(id)
    }
  }
  function answer(id: string, callId: string, result: WorkspaceAnswer) {
    find(id)?.host.answer(id, callId, result)
  }
  function modelOptions(id: string) {
    const idle = [...entries.values()].find((entry) => !entry.turn && !entry.starting)
    return idle?.host.modelOptions(id)
  }
  return { connect, send, forget, reset, answer, stop, modelOptions }
}
