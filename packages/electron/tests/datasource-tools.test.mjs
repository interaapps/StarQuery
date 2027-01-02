import assert from 'node:assert/strict'
import test from 'node:test'
import { createTools, tools } from '../src/agent/tools.mts'
test('the current prompt distinguishes native dashboards from chat charts and Mermaid', () => {
  const hint = (prompt) =>
    createTools({ id: 'turn', prompt, context: { attachments: [] } }, () => {}).summary.artifactHint
  assert.match(hint('Erstelle ein Dashboard mit Graphen'), /create_interface/)
  assert.match(hint('Bitte einfach nur einen Graphen erstellen'), /render_chart/)
  assert.match(hint('Ein Diagramm, kein Dashboard'), /render_chart/)
  assert.match(hint('Mermaid diagram'), /Mermaid/)
})
test('API and column operations require workspace access, reject authority overrides and surface datasets', async () => {
  const calls = []
  const turn = { id: 'turn', prompt: 'Add a key', context: { attachments: [], workspace: true } }
  const scope = createTools(
    turn,
    () => {},
    async (name, args) => {
      calls.push([name, args])
      return { title: 'Key', cells: { kind: 'selection', columns: ['ttl'], rows: [{ ttl: 60 }] } }
    },
  )
  const args = { sourceId: 'source', command: 'SET id value EX 60' }
  assert.throws(() =>
    createTools({ ...turn, context: { attachments: [] } }, () => {}).call('request_redis', args),
  )
  assert.throws(() => scope.call('request_redis', { ...args, mode: 'full' }))
  assert.throws(() =>
    scope.call('request_starquery_api', {
      sourceId: 'source',
      url: 'https://example.com',
      path: 'tables',
      method: 'GET',
    }),
  )
  assert.equal((await scope.call('request_redis', args)).dataset, 'result-1')
  assert.deepEqual(calls, [['request_redis', args]])
  for (const name of ['request_redis', 'request_starquery_api', 'set_column_relation'])
    assert.equal(tools.find((t) => t.name === name).annotations.readOnlyHint, false)
})
