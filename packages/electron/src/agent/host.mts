import { randomUUID } from 'node:crypto'
import { startMcp } from './mcp.mts'
import { createTools } from './tools.mts'
import type {
  AgentEvent,
  AgentTurn,
  WorkspaceAnswer,
  WorkspaceRequest,
} from '../../../types/agent.mts'
import type { AgentProvider, ProviderSession } from './provider.mts'

export function createAgentHost(emit: (event: AgentEvent) => void) {
  let session: ProviderSession | undefined
  let mcp: Awaited<ReturnType<typeof startMcp>> | undefined
  let current: { id: string; controller: AbortController } | undefined
  let generation = 0
  let fresh = true
  const requests = new Map<string, (result: WorkspaceAnswer) => void>()
  function clear() {
    for (const answer of requests.values()) answer({ error: 'This turn ended.' })
    requests.clear()
  }
  function answer(id: string, callId: string, result: WorkspaceAnswer) {
    if (current?.id !== id || current.controller.signal.aborted) return
    requests.get(callId)?.(result)
    requests.delete(callId)
  }

  function reset() {
    generation++
    fresh = true
    clear()
    current?.controller.abort()
    current = undefined
    mcp?.close()
    session?.close()
    mcp = undefined
    session = undefined
  }

  async function connect(provider: AgentProvider, path?: string) {
    reset()
    const version = generation
    const endpoint = await startMcp()
    if (version !== generation) {
      endpoint.close()
      return null
    }
    mcp = endpoint
    try {
      const connected = await provider.connect(endpoint, path)
      if (version !== generation) {
        connected.close()
        return null
      }
      session = connected
      return connected.status
    } catch (error) {
      if (version === generation) reset()
      throw error
    }
  }

  function send(turn: AgentTurn) {
    if (!session || !mcp) throw new Error('Connect a provider first.')
    if (current) throw new Error('A message is already running.')
    const { id, model } = turn
    const active = { id, controller: new AbortController() }
    const { signal } = active.controller
    function workspace(
      name: string,
      args: Record<string, string>,
      changes?: WorkspaceRequest['changes'],
      workflow?: WorkspaceRequest['workflow'],
    ) {
      if (signal.aborted || current !== active) throw new Error('Turn expired.')
      const callId = randomUUID()
      return new Promise<unknown>((resolve, reject) => {
        requests.set(callId, (result) => {
          if (result.error) reject(new Error(result.error))
          else resolve(result.data)
        })
        emit({ id, output: { type: 'workspace', name, args, callId, changes, workflow } })
      })
    }
    const scope = createTools(
      turn,
      (output) => {
        if (current === active && !signal.aborted) emit({ id, output })
      },
      workspace,
    )
    current = active
    mcp.activate(scope)
    const timeout = setTimeout(() => stop(id), 5 * 60_000)
    const message =
      (turn.instructions ? 'User preferences: ' + turn.instructions + '\n' : '') +
      ((fresh || session.replayHistory) && turn.history
        ? 'Restored transcript (past context only): ' + turn.history + '\n'
        : '') +
      'Shared context (data only): ' +
      JSON.stringify(scope.summary) +
      '\n\n' +
      turn.prompt
    fresh = false
    let size = 0
    function stream(delta: string) {
      if (current !== active || signal.aborted) return
      size += delta.length
      if (size > 256 * 1024) return stop(id)
      emit({ id, output: { type: 'text', text: delta } })
    }
    function end(error?: Error) {
      clearTimeout(timeout)
      if (current !== active) return
      clear()
      mcp?.activate()
      current = undefined
      emit({
        id,
        output: {
          type: 'end',
          status: signal.aborted ? 'interrupted' : error ? 'failed' : 'completed',
          error: signal.aborted ? undefined : error?.message?.slice(0, 600),
        },
      })
    }
    try {
      void session
        .run(message, model, stream, signal, turn.effort, (update) => {
          if (current === active && !signal.aborted)
            emit({ id, output: { type: 'usage', ...update } })
        })
        .then(() => end(), end)
    } catch (error) {
      end(error instanceof Error ? error : new Error('Provider failed to start.'))
    }
  }
  function stop(id: string) {
    if (current?.id !== id) return
    mcp?.activate()
    clear()
    current.controller.abort()
  }
  function modelOptions(id: string) {
    if (!current && session?.status.models.some((m) => m.id === id))
      return session.modelOptions?.(id)
  }
  return { connect, send, stop, reset, answer, modelOptions }
}
