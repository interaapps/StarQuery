import test from 'node:test'
import assert from 'node:assert/strict'
import { createTools, tools } from '../src/agent/tools.mts'

test('HTTP tool accepts only configured operations and scalar variables, with chartable results', async () => {
  const tool = tools.find((t) => t.name === 'request_http')
  assert.equal(tool.annotations.readOnlyHint, false)
  assert.equal(tool.annotations.openWorldHint, true)
  const turn = { id: 'test', prompt: 'read', context: { workspace: true, attachments: [] } }
  const params = { sourceId: 'source', endpointId: 'list' }
  const inputs = { page: 2, active: false }
  const calls = []
  const api = createTools(
    turn,
    () => {},
    async (...args) => {
      calls.push(args)
      return {
        title: 'Orders',
        total: 1,
        cells: { kind: 'selection', columns: ['order'], rows: [{ order: 9 }] },
      }
    },
  )
  assert.throws(() => api.call('request_http', { ...params, url: 'https://example.com' }))
  assert.throws(() => api.call('request_http', { ...params, inputs: { header: { name: 'x' } } }))
  const result = await api.call('request_http', { ...params, inputs })
  assert.deepEqual(calls, [['request_http', params, undefined, { inputs }]])
  assert.equal(result.dataset, 'result-1')
  assert.throws(
    () =>
      createTools({ ...turn, context: { attachments: [] } }, () => {}).call('request_http', params),
    /access is off/,
  )
})
