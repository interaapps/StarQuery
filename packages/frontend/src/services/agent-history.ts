import { chartSpec } from '../../../types/chart.mts'
import type {
  AgentAttachment,
  AgentMode,
  AgentOutput,
  AgentReference,
} from '../../../types/agent.mts'

export type ChatMessage = {
  provider?: string
  mode?: AgentMode
  id: string
  workspace: boolean
  prompt: string
  sourceId: string
  model: string
  effort: string
  references?: AgentReference[]
  attachments: AgentAttachment[]
  blocks: AgentOutput[]
  status: 'running' | 'failed' | 'completed' | 'interrupted'
  error?: string
}

export type Chat = {
  provider?: string
  id: string
  title: string
  updated: number
  pinned: boolean
  temporary: boolean
  model: string
  effort: string
  workspace: boolean
  sourceId: string
  draft: string
  references?: AgentReference[]
  attachments: AgentAttachment[]
  messages: ChatMessage[]
}

// The built-in server gets a new ephemeral port on every desktop launch.
export function chatScope(server: { id: string; url: string }, projectId: string, user?: string) {
  return JSON.stringify([
    server.id,
    server.id === 'local-computer' ? 'local' : server.url,
    projectId,
    user ?? null,
  ])
}

export function restoreChat(chat: Chat) {
  for (const message of chat.messages) {
    if (message.status === 'running') message.status = 'interrupted'
    for (const block of message.blocks) {
      if (!('state' in block)) continue
      if (block.state === 'pending') block.state = 'expired'
      if (block.state === 'running') block.state = 'unknown'
    }
  }
  return chat
}

// Chats created before provider selection existed belong to Codex.
export function providerTranscript(chat: Pick<Chat, 'messages' | 'workspace'>, provider: string) {
  if (!provider) return
  return transcript(
    chat.messages.filter(
      (m) => m.workspace === chat.workspace && (m.provider ?? 'codex') === provider,
    ),
  )
}

// A provider process can be evicted independently of the conversation.
// Never replay a tool request, raw data attachment or pending confirmation.
function chartContext(block: Extract<AgentOutput, { type: 'chart' }>) {
  const settings = chartSpec.strip().safeParse(block)
  return settings.success ? 'Chart ' + JSON.stringify(settings.data) : block.title
}
export function transcript(messages: ChatMessage[]) {
  const recent: string[] = []
  let remaining = 31000
  for (const message of messages.slice().reverse()) {
    if (message.status !== 'completed') continue
    const reply = message.blocks
      .map((b) =>
        b.type === 'workflow' && b.state === 'executed'
          ? (b.action === 'run' ? 'Ran workflow ' : 'Saved workflow ') +
            JSON.stringify({ name: b.definition.name, id: b.workflowId })
          : b.type === 'interface' && b.state === 'executed'
            ? 'Saved interface draft ' + JSON.stringify({ name: b.name, id: b.interfaceId })
            : b.type === 'text'
              ? b.text
              : b.type === 'query'
                ? b.sql
                : b.type === 'chart'
                  ? chartContext(b)
                  : '',
      )
      .filter(Boolean)
      .join('\n')
    const entry = JSON.stringify({
      user: message.prompt.slice(0, 8000),
      assistant: reply.slice(0, 12000),
    })
    if (entry.length > remaining) break
    recent.unshift(entry)
    remaining -= entry.length + 1
  }
  return recent.join('\n') || undefined
}

let connection: Promise<IDBDatabase> | undefined
function database() {
  return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('starquery-agent', 1)
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore('chats', { keyPath: ['scope', 'id'] })
      store.createIndex('workspace', 'scope')
    }
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  }))
}
async function transaction<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await database()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction('chats', mode)
    const request = run(tx.objectStore('chats'))
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = () => reject(tx.error)
  })
}
export async function savedChats(scope: string): Promise<Chat[]> {
  const records = await transaction('readonly', (s) => s.index('workspace').getAll(scope))
  return records.map((r) => restoreChat(r.chat)).sort((a, b) => b.updated - a.updated)
}
export function saveChat(scope: string, chat: Chat) {
  const record = JSON.parse(JSON.stringify({ scope, id: chat.id, chat }))
  return transaction('readwrite', (s) => s.put(record))
}
export function deleteChat(scope: string, id: string) {
  return transaction('readwrite', (s) => s.delete([scope, id]))
}
