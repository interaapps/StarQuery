import {
  chatScope,
  providerTranscript,
  restoreChat,
  transcript,
} from '../src/services/agent-history.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { attach, schemaAttachment, selectionAttachment } from '../src/services/agent-context.ts'

test('only explicit columns and already masked values reach an immutable attachment', () => {
  const values = [
    ['Alpha', '••••••', 'unselected'],
    ['Beta', null, 'unselected'],
  ]
  const a = selectionAttachment(['name', 'email'], 2, (r, c) => values[r][c])
  const result = attach([], a)
  a.rows[0].email = 'later'
  assert.deepEqual(result[0].rows, [
    { name: 'Alpha', email: '••••••' },
    { name: 'Beta', email: null },
  ])
  assert.throws(() => selectionAttachment(['a'], 101, () => 1), /100 rows/)
  assert.throws(() => attach([], { kind: 'sql', text: 'a'.repeat(65536) }), /64 KiB/)
})

test('schema omits defaults and unrelated config and replaces stale versions by name', () => {
  const table = {
    name: 'orders',
    primaryKeys: ['id'],
    columns: [{ name: 'id', field: 'id', type: 'int', defaultValue: 'private' }],
  }
  const schema = schemaAttachment(table)
  assert.deepEqual(schema.columns, [{ name: 'id', type: 'int', primaryKey: true }])
  assert.equal(attach([schema], schema).length, 1)
  assert.equal(attach([schema], { ...schema, table: 'products' }).length, 2)
})

test('local history survives port changes while project, server and account histories stay separate', () => {
  const local = { id: 'local-computer', url: 'http://127.0.0.1:49157' }
  const key = chatScope(local, 'a')
  assert.equal(key, chatScope({ ...local, url: 'http://127.0.0.1:8081' }, 'a'))
  assert.notEqual(key, chatScope(local, 'b'))
  const hosted = { id: 'acme', url: 'https://demo.example' }
  assert.notEqual(chatScope(hosted, 'a', 'u'), chatScope(hosted, 'a', 'v'))
  assert.notEqual(
    chatScope(hosted, 'a', 'u'),
    chatScope({ ...hosted, url: 'https://other.example' }, 'a', 'u'),
  )
})
test('restoring a chat expires outstanding approvals and only supplies conversation text to a new thread', () => {
  const completed = {
    status: 'completed',
    prompt: 'what changed?',
    attachments: [{ kind: 'sql', text: 'private' }],
    blocks: [
      { type: 'text', text: 'Sales grew' },
      { type: 'result', cells: { rows: [{ email: 'private' }] } },
    ],
  }
  const pending = {
    status: 'running',
    prompt: 'never replay',
    blocks: [
      { type: 'approval', state: 'pending' },
      { type: 'approval', state: 'running' },
      { type: 'interface', state: 'pending' },
      { type: 'interface', state: 'running' },
    ],
  }
  const chat = restoreChat({ messages: [completed, pending] })
  assert.equal(pending.status, 'interrupted')
  assert.deepEqual(
    pending.blocks.map((b) => b.state),
    ['expired', 'unknown', 'expired', 'unknown'],
  )
  assert.deepEqual(JSON.parse(transcript(chat.messages)), {
    user: 'what changed?',
    assistant: 'Sales grew',
  })
  assert.ok(
    transcript(Array(100).fill({ ...completed, prompt: 'x'.repeat(10000) })).length <= 32000,
  )
})

test('switching providers preserves the chat but only replays matching provider and scope', () => {
  const legacy = { status: 'completed', prompt: 'legacy', workspace: true, blocks: [] }
  const chat = {
    workspace: true,
    messages: [
      legacy,
      { ...legacy, provider: 'claude', prompt: 'workspace' },
      { ...legacy, provider: 'claude', prompt: 'selection', workspace: false },
    ],
  }
  assert.equal(JSON.parse(providerTranscript(chat, 'codex')).user, 'legacy')
  assert.equal(JSON.parse(providerTranscript(chat, 'claude')).user, 'workspace')
  assert.equal(providerTranscript(chat, 'opencode'), undefined)
  assert.equal(providerTranscript(chat, ''), undefined)
  chat.workspace = false
  assert.equal(JSON.parse(providerTranscript(chat, 'claude')).user, 'selection')
  assert.equal(chat.messages.length, 3)
})

test('only saved interface references are included in a restored thread', () => {
  const history = transcript([
    {
      status: 'completed',
      prompt: 'build',
      blocks: [
        {
          type: 'interface',
          state: 'executed',
          name: 'Sales',
          interfaceId: 'my-dashboard',
          changes: { name: 'sensitive' },
        },
        { type: 'interface', state: 'declined', name: 'Skipped', interfaceId: 'private' },
      ],
    },
  ])
  assert.match(history, /my-dashboard/)
  assert.doesNotMatch(history, /sensitive|private|Skipped/)
})
