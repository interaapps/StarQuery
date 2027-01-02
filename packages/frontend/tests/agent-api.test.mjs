import test from 'node:test'
import assert from 'node:assert/strict'
import { approvedOperation, parseApiRequest, responseRows } from '../src/services/agent-api.ts'
import { resourceStep, stepTarget } from '../src/components/workflows/resource-step.ts'
import { parseRedisCommand } from '../../types/redis.mts'
import { workflow } from '../../types/workflows.mts'

test('review happens before dispatch, and refusal, cancellation or permission loss suppress any request', async () => {
  for (const stage of ['permission', 'approval', 'production', 'revoked', 'aborted', 'success']) {
    let allowed = stage !== 'permission',
      calls = 0
    const approval = { state: 'pending' }
    const result = approvedOperation(
      approval,
      () => allowed,
      async () => {
        assert.equal(calls, 0)
        if (stage === 'revoked') allowed = false
        return stage !== 'approval'
      },
      async () => {
        calls++
        return true
      },
      async () => {
        assert.equal(calls, 0)
        if (stage === 'aborted') allowed = false
        return stage !== 'production'
      },
    )
    if (stage === 'success') {
      assert.equal(await result, true)
      assert.equal(approval.state, 'executed')
      assert.equal(calls, 1)
    } else {
      await assert.rejects(result)
      assert.equal(calls, 0)
      assert.ok(['expired', 'declined'].includes(approval.state))
    }
  }
})
test('a failed API request is never replayed', async () => {
  let runs = 0
  const approval = { state: 'pending' }
  await assert.rejects(
    approvedOperation(
      approval,
      () => true,
      async () => true,
      async () => {
        runs++
        throw new Error()
      },
    ),
    /Do not retry/,
  )
  assert.equal(approval.state, 'unknown')
  assert.equal(runs, 1)
})
test('request path templates cannot target origins, projects, credentials or other datasource types', () => {
  const api = (path, id) => parseApiRequest('sqlite', { method: 'GET', path, id })
  for (const path of [
    'https://example.com',
    '/api/admin',
    '../sources',
    '/api/auth',
    'resources',
    'query',
  ])
    assert.throws(() => api(path))
  for (const id of ['', '..', '../next', 'a/b']) assert.throws(() => api('tables/:table', id))
  assert.equal(api('tables/:table', 'value?#').path, 'tables/value%3F%23')
  assert.equal(
    parseApiRequest('sqlite', {
      method: 'GET',
      path: 'tables/:table/rows',
      id: 'users',
      body: '{"where":"id=1"}',
    }).write,
    true,
  )
  assert.equal(
    parseApiRequest('s3', {
      method: 'POST',
      path: 'resources/versions',
      body: '{"action":"restore"}',
    }).write,
    true,
  )
  assert.equal(
    parseApiRequest('convex', {
      method: 'POST',
      path: 'convex/query',
      body: '{"functionType":"action"}',
    }).write,
    true,
  )
  assert.deepEqual(responseRows({ documents: [{ document: { n: 2 } }] }), [{ n: 2 }])
  assert.deepEqual(responseRows({ reply: 'OK', command: 'ignored' }), [{ value: 'OK' }])
})
test('Redis writes and commands with expiry cannot use read access', () => {
  const api = (command) =>
    parseApiRequest('redis', {
      path: 'redis/query',
      method: 'POST',
      body: JSON.stringify({ command }),
    })
  for (const command of [
    'SET a "hello world" EX 10',
    'GETDEL a',
    'GETEX key EX 30',
    'EXPIRE key 1',
    'DEL key',
  ])
    assert.equal(api(command).write, true)
  assert.deepEqual(parseRedisCommand('SET a "" EX 30'), ['SET', 'a', '', 'EX', '30'])
  assert.equal(api('TTL a').write, false)
  assert.throws(() => api('CONFIG GET *'))
})
test('workflow Redis TTL is a single atomic SET with an escaped payload and a visible duration', async () => {
  const step = {
    kind: 'redisSet',
    id: 'write',
    name: 'Save',
    source: 'r',
    query: 'user:1',
    payload: 'hello "quoted"',
    bindings: {},
    ttlSeconds: 60,
  }
  const plan = { name: 'Redis', description: '', steps: [step] }
  assert.equal(workflow.parse(plan).steps[0].ttlSeconds, 60)
  assert.throws(() => workflow.parse({ ...plan, steps: [{ ...step, ttlSeconds: 0 }] }))
  assert.match(stepTarget(step, []), /TTL 60 s/)
  const commands = []
  await resourceStep(
    {
      post: async (path, body) => {
        commands.push(parseRedisCommand(body.command))
        return { data: { reply: 'OK' } }
      },
    },
    '/source',
    'redis',
    step,
    {},
    {},
  )
  assert.deepEqual(commands, [['SET', 'user:1', 'hello "quoted"', 'EX', '60']])
})
