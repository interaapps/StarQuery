import { resourceStep } from '../src/components/workflows/resource-step.ts'
import {
  workflowButton,
  workflowLinks,
  prepareLayout,
} from '../src/components/interfaces/agent-layout.ts'
import { sourceMatches, writes } from '../../types/flow-blocks.mts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  compileFlow,
  executeFlow,
  rowBindings,
  batchLimit,
  maxSteps,
} from '../../types/workflows.mts'
import { layout } from '../../types/interfaces.mts'
import { make } from '../src/components/interfaces/model.ts'

const link = (step, port = 'next') => ({ step, port })
const block = (id, patch = {}) => ({
  id,
  kind: 'sql',
  name: id,
  source: 'one',
  query: 'SELECT 1',
  bindings: {},
  from: link('start'),
  ...patch,
})
const bind = (step, field) => ({ type: 'step', step, field })
const compile = (...steps) => compileFlow({ name: 'Test', description: '', steps }, () => 'sqlite')
const run = (plan, exec, inputs = {}, events = [], ctrl = new AbortController()) =>
  executeFlow(plan, inputs, exec, (p) => events.push(p), ctrl.signal)
const first = block('read', { kind: 'table', query: 'orders' })
const branch = block('route', {
  kind: 'branch',
  source: '',
  query: '',
  from: link('read'),
  predicate: { test: 'greater', field: 'total', value: '10' },
})
const write = block('write', {
  source: 'two',
  from: link('read'),
  query: 'INSERT INTO copies VALUES (:id)',
  bindings: { id: bind('read', 'id') },
})

test('Interface row and card actions and a linked standalone workflow survive storage', () => {
  const actions = [
    {
      kind: 'sql',
      id: 'status',
      label: 'Approve',
      style: 'primary',
      source: 'db',
      sql: 'UPDATE orders SET status=1 WHERE id=:key',
      columns: { key: 'id' },
    },
    {
      kind: 'workflow',
      id: 'sync',
      workflowId: 'flow',
      label: 'Sync',
      style: 'default',
      columns: { id: '' },
    },
  ]
  const table = make('table', { rowActions: actions })
  const widgets = [
    table,
    make('gallery', { rowActions: actions }),
    make('button', {
      action: 'workflow',
      workflowId: 'flow',
      link: table.id,
      workflowColumns: { key: 'id' },
    }),
  ]
  const doc = { name: 'Orders', pages: [{ name: 'Page', id: 'page', widgets }] }
  assert.deepEqual(layout.parse(JSON.parse(JSON.stringify(doc))), doc)
  assert.deepEqual(
    layout.parse({ ...doc, pages: [{ id: 'one', name: 'One', widgets: [make('gallery')] }] })
      .pages[0].widgets[0].rowActions,
    undefined,
  )
})

test('row bindings preserve typed values, explicit prompts and SQL literals', async () => {
  const sql = block('sql', {
    query: "SELECT ':literal', :id, :approved, :code, :name, :id, :amount -- :skip",
  })
  const plan = compile(sql)
  assert.deepEqual(plan.inputs, ['id', 'approved', 'code', 'name', 'amount'])
  const inputs = rowBindings(
    plan.inputs,
    { id: 0, approved: false, code: 'ignored', customer: "O'Reilly", amount: null },
    { code: '', name: 'customer' },
  )
  assert.deepEqual({ ...inputs }, { id: 0, approved: false, name: "O'Reilly", amount: null })
  await assert.rejects(run(plan, assert.fail, inputs), /code/)
  await run(
    plan,
    async (s, params) => {
      assert.equal(params.name, "O'Reilly")
      assert.equal(params.approved, false)
      assert.equal(s.query, sql.query)
      return { rows: [] }
    },
    { ...inputs, code: 'manual' },
  )
  assert.throws(() => rowBindings(['id'], { id: {} }, {}), /must be/)
  assert.throws(() => rowBindings(['id'], { id: 1 }, { id: 'missing' }), /missing/)
})

test('execution follows wires across sources and skips the entire unmatched branch', async () => {
  const yes = { ...write, from: link('route', 'yes') }
  const no = block('other', { from: link('route', 'no') })
  const child = block('child', { from: link('other') })
  const plan = compile(yes, child, no, branch, first, block('sibling'))
  for (const total of [11, 5]) {
    const calls = [],
      events = []
    await run(
      plan,
      async (s, params) => {
        calls.push(s.id)
        if (s.id === 'write') {
          assert.equal(s.source, 'two')
          assert.deepEqual(params, { id: 17 })
        }
        return {
          rows: [
            { id: 17, total },
            { id: 18, total: 1 },
          ],
        }
      },
      {},
      events,
    )
    assert.deepEqual(
      calls,
      total > 10 ? ['read', 'write', 'sibling'] : ['read', 'other', 'child', 'sibling'],
    )
    assert.equal(events.find((p) => p.port)?.port, total > 10 ? 'yes' : 'no')
    assert.equal(events.filter((p) => p.state === 'skipped').length, total > 10 ? 2 : 1)
  }
})
test('conditions can inspect trigger inputs or empty result sets', async () => {
  const start = {
    ...branch,
    from: link('start'),
    predicate: { test: 'equals', field: 'action', value: 'send' },
  }
  const plan = compile(start, block('send', { from: link('route', 'yes') }))
  assert.deepEqual(plan.inputs, ['action'])
  await run(plan, assert.fail, { action: 'skip' })
  const empty = { ...branch, predicate: { test: 'empty', field: '', value: '' } }
  const events = []
  await run(compile(first, empty), async () => ({ rows: [] }), {}, events)
  assert.equal(events.at(-1).port, 'yes')
})
test('repeat binds every result with constants and renamed inputs, preflights the whole batch', async () => {
  const each = {
    ...write,
    each: 'read',
    query: 'INSERT INTO t VALUES (:id,:code,:fixed)',
    bindings: {
      ...write.bindings,
      code: { type: 'input', name: 'region' },
      fixed: { type: 'constant', value: 'active' },
    },
  }
  const plan = compile(each, first, block('after', { from: link('write') }))
  const calls = []
  const copy = (result) =>
    run(
      plan,
      async (s, values) => {
        if (s.id === 'read') return result
        calls.push([s.id, values])
        return { rows: [], affected: 1 }
      },
      { region: 'DE' },
    )
  for (const result of [
    { rows: [{ id: 1 }, {}] },
    { rows: [{ id: 1 }], truncated: true },
    { rows: Array.from({ length: batchLimit + 1 }, (_, id) => ({ id })) },
  ]) {
    await assert.rejects(copy(result), /Limit|Missing/)
  }
  await copy({ rows: [] })
  assert.equal(calls.length, 0)
  const out = await copy({ rows: [{ id: 0 }, { id: 2 }] })
  assert.deepEqual(calls, [
    ['write', { id: 0, code: 'DE', fixed: 'active' }],
    ['write', { id: 2, code: 'DE', fixed: 'active' }],
    ['after', {}],
  ])
  assert.equal(out.get('write').affected, 2)
})
test('errors and cancellation stop subsequent statements and paths', async () => {
  const plan = compile(first, write, block('sibling'))
  for (const cancel of [true, false]) {
    const ctrl = new AbortController()
    let count = 0
    await assert.rejects(
      run(
        plan,
        async () => {
          count++
          if (!cancel) throw Error('failed')
          ctrl.abort()
          return { rows: [{ id: 1 }] }
        },
        {},
        [],
        ctrl,
      ),
      cancel ? /abort/i : /failed/,
    )
    assert.equal(count, 1)
  }
})
test('invalid graphs and unreachable parameters are rejected up front', () => {
  for (const steps of [
    [first, first],
    [block('start')],
    [block('orphan', { from: undefined })],
    [{ ...first, from: link('write') }, write],
    [first, { ...write, from: link('start') }],
    [first, branch, { ...write, from: link('route') }],
    [first, branch, { ...write, from: link('read', 'yes') }],
    [first, { ...write, bindings: {}, each: 'read' }],
    [first, { ...write, query: 'SELECT 1' }],
    [block('bad', { query: '-- SQL only' })],
    Array.from({ length: maxSteps + 1 }, (_, i) => block('s' + i)),
  ]) {
    assert.throws(() => compile(...steps))
  }
})

const local = (kind, parent, query = '', rest = {}) =>
  block(kind, { kind, query, source: '', from: link(parent), ...rest })
test('workflow variables stay on their path, preserve types and can bind to a prior result', async () => {
  const v = local('variable', 'read', 'customer', {
    payload: '{{item}}',
    bindings: { item: bind('read', 'id') },
  })
  const sql = block('out', { from: link('variable'), query: 'select :customer' })
  const plan = compile(first, v, sql)
  assert.deepEqual(plan.inputs, [])
  const out = await run(plan, async (s, b) => {
    if (s.id === 'read') return { rows: [{ id: 17 }] }
    assert.deepEqual(b, { customer: 17 })
    return { rows: [b] }
  })
  assert.equal(out.get('out').rows[0].customer, 17)
  assert.deepEqual(compile(first, v, { ...sql, from: link('read') }).inputs, ['customer'])
  assert.throws(
    () => compile(first, v, { ...v, id: 'next', from: link('variable') }),
    /unique variable/,
  )
})
test('filters can compare to a variable, then project, deduplicate, sort, limit and aggregate', async () => {
  const v = local('variable', 'start', 'floor', { payload: '{{cutoff}}' })
  const plan = compile(
    v,
    { ...first, from: link('variable') },
    local('filter', 'read', '', {
      predicate: { test: 'greater', field: 'amount', value: '{{floor}}' },
    }),
    local('select', 'filter', 'amount, key'),
    local('distinct', 'select', 'key'),
    local('sort', 'distinct', 'amount', { op: 'desc' }),
    local('limit', 'sort', '2'),
    local('aggregate', 'limit', 'amount', { op: 'sum' }),
  )
  assert.deepEqual(plan.inputs, ['cutoff'])
  const out = await run(
    plan,
    async () => ({
      rows: [1, 15, 4, 26, 15].map((amount) => ({ amount, key: String(amount), extra: 1 })),
    }),
    { cutoff: 2 },
  )
  assert.deepEqual(out.get('limit').rows, [
    { amount: 26, key: '26' },
    { amount: 15, key: '15' },
  ])
  assert.deepEqual(out.get('aggregate').rows, [{ value: 41 }])
  await assert.rejects(
    run(plan, async () => ({ rows: [], truncated: true }), { cutoff: 1 }),
    /Narrow/,
  )
})
test('resource payloads bind scalar JSON values and use the native endpoints', async () => {
  const calls = []
  const response = {
    data: {
      total: 1,
      documents: [{ document: { found: true } }],
      document: { document: { saved: true } },
      hits: [{ id: 'one', source: { found: true } }],
      value: [{ amount: 2 }],
      reply: 'ok',
      versions: [{ id: 'v' }],
      items: [{ name: 'a' }],
    },
  }
  const client = Object.fromEntries(
    ['get', 'post', 'put'].map((method) => [
      method,
      async (...args) => {
        calls.push([method, ...args])
        return response
      },
    ]),
  )
  async function check(kind, type, query, payload, params = {}) {
    const b = block('request', { kind, query, payload })
    const plan = compileFlow({ name: 'Test', description: '', steps: [b] }, () => type)
    const result = await run(
      plan,
      (s, values) => resourceStep(client, '/test', type, s, values, {}),
      params,
    )
    return result.get('request')
  }
  const payload = '{"id":"{{id}}","name":"{{name}}"}'
  const params = { id: 0, name: 'a" and spaces' }
  assert.equal(
    (await check('mongoFind', 'mongodb', 'db/docs', payload, params)).rows[0].found,
    true,
  )
  assert.deepEqual(calls.at(-1)[2].filter, params)
  assert.equal((await check('mongoInsert', 'mongodb', 'db/docs', payload, params)).affected, 1)
  assert.deepEqual(calls.at(-1)[2].document, params)
  assert.equal((await check('elasticSearch', 'elasticsearch', 'records', '{}')).rows[0]._id, 'one')
  await check('elasticIndex', 'elasticsearch', 'records', payload, params)
  assert.deepEqual(calls.at(-1)[2].inserted, [params])
  await check('redisSet', 'redis', 'cache:{{id}}', '{{name}}', params)
  assert.equal(calls.at(-1)[2].command, 'SET "cache:0" "a\\" and spaces"')
  assert.equal((await check('redisGet', 'redis', 'foo')).rows[0].value, 'ok')
  for (const fn of ['Query', 'Mutation', 'Action']) {
    await check('convex' + fn, 'convex', 'users:lookup', payload, params)
    assert.deepEqual(calls.at(-1)[2], {
      path: 'users:lookup',
      functionType: fn.toLowerCase(),
      args: params,
    })
  }
  assert.equal((await check('objectList', 's3', '')).rows[0].name, 'a')
  assert.equal((await check('objectVersions', 'minio', 'bucket/key')).rows[0].id, 'v')
  await check('objectPut', 's3', 'logs/{{id}}', 'Hello {{name}}', params)
  assert.equal(calls.at(-1)[3].params.path, 'logs/0')
  assert.equal(await calls.at(-1)[2].text(), 'Hello ' + params.name)
  await assert.rejects(check('redisGet', 's3', 'x'), /Wrong datasource/)
  await assert.rejects(check('mongoFind', 'mongodb', 'db/docs', '{"{{name}}":true}'), /fixed JSON/)
  assert.equal(sourceMatches('convexQuery', 'redis'), false)
  assert.ok(
    [
      'convexAction',
      'convexMutation',
      'mongoInsert',
      'redisSet',
      'elasticIndex',
      'objectPut',
      'sql',
    ].every(writes),
  )
})
test('agent links workflows without erasing sibling actions and rejects invalid row contexts', () => {
  const original = {
    name: 'Orders',
    pages: [
      {
        id: 'p',
        name: 'P',
        widgets: [
          make('gallery', {
            id: 'g',
            rowActions: [
              {
                id: 'old',
                label: 'Old',
                kind: 'sql',
                source: 'db',
                sql: 'select 1',
                style: 'default',
              },
            ],
          }),
          make('button', { id: 'b' }),
        ],
      },
    ],
  }
  const args = { pageId: 'p', workflowId: 'sales' }
  for (const widgetId of [undefined, 'g', 'b']) {
    const changes = workflowButton(
      original,
      { ...args, widgetId, ...(widgetId === 'g' ? {} : { link: 'g' }) },
      'Sales',
      { region: 'country' },
    )
    const { layout } = prepareLayout(changes, original)
    assert.deepEqual(workflowLinks(layout, changes), [
      { id: 'sales', columns: { region: 'country' } },
    ])
    assert.equal(layout.pages[0].widgets[0].rowActions[0].id, 'old')
    if (widgetId === 'g') assert.equal(layout.pages[0].widgets[0].rowActions.length, 2)
  }
  assert.throws(() => workflowButton(original, { ...args, widgetId: 'missing' }, 'x'))
  const bad = workflowButton(original, { ...args, link: 'b' }, 'Sales')
  assert.throws(() => workflowLinks(prepareLayout(bad, original).layout, bad), /row context/)
})
