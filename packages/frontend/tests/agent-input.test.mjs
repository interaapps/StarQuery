import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activeReferences,
  commands,
  completionAt,
  insertAt,
  reference,
  suggestions,
} from '../src/services/agent-completion.ts'
import { csvPreview, parseReply } from '../src/services/agent-code.ts'

test('completion respects cursor boundaries, email addresses, URLs and command prefixes', () => {
  for (const t of ['hello@example.com', 'https://server', 'abc/def', '@foo ', '2/'])
    assert.equal(completionAt(t, t.length), undefined)
  const prompt = 'show @sales today'
  const token = completionAt(prompt, 8)
  assert.equal(token.query, 'sa')
  const item = reference(
    'Order items',
    'Demo',
    'table',
    { kind: 'table', table: 'Order items', sourceId: 'db' },
    'Demo',
  )
  const edited = insertAt(prompt, token, item.insert)
  assert.equal(edited.draft, 'show @Demo."Order items" today')
  assert.equal(edited.draft.slice(edited.caret), 'today')
  assert.equal(suggestions(commands, 'cha')[0].label, '/chart')
  assert.equal(completionAt('show\n/sql', 9).prefix, '/')
  assert.equal(suggestions([item], 'order')[0].ref.sourceId, 'db')
})
test('editing or removing a mention drops the identifier and does not resolve partial names', () => {
  const db = reference('Shop', 'sqlite', 'database', { kind: 'database', sourceId: 'db' }).ref
  const sales = reference(
    'sales',
    '',
    'table',
    { kind: 'table', table: 'sales', sourceId: 'db' },
    'Shop',
  ).ref
  assert.deepEqual(activeReferences('plot @Shop.sales, please', [db, sales]), [sales])
  assert.deepEqual(activeReferences('plot @Shop.sales_extra', [db, sales]), [])
  assert.deepEqual(activeReferences('from @Shop.', [db, sales]), [db])
  assert.deepEqual(activeReferences('other', [db, sales]), [])
})
test('mixed Markdown and fences stay separate and untrusted markup stays inert', () => {
  const parts = parseReply(
    [
      '<script>alert(1)</script> ![tracker](https://x.test/1)',
      '~~~postgresql',
      'SELECT 1',
      '~~~',
      '~~~csv',
      'a,b',
      '1,2',
      '~~~',
      '~~~mermaid',
      'flowchart LR',
      'A-->B',
    ].join('\n'),
  )
  assert.equal(parts.length, 4)
  assert.doesNotMatch(parts[0].html, /<script|<img/)
  assert.equal(parts[1].lang, 'sql')
  assert.equal(parts[1].closed, true)
  assert.equal(parts[2].lang, 'csv')
  assert.equal(parts[3].closed, false)
})
test('CSV previews preserve multiline values, repeated fields and leading zeros', () => {
  const result = csvPreview('id;note;note\n003;"line one\nline two";"<b>name</b>"', 'csv')
  assert.deepEqual(result.columns, ['id', 'note', 'note (2)'])
  assert.equal(result.rows[0].id, '003')
  assert.equal(result.rows[0].note, 'line one\nline two')
  assert.equal(result.rows[0]['note (2)'], '<b>name</b>')
  assert.throws(() => csvPreview('a,b\n1,2,3', 'csv'))
  assert.equal(csvPreview('a\tb\n1\t2', 'tsv').rows[0].b, '2')
})
