import test from 'node:test'
import assert from 'node:assert/strict'
import { groupEndpoints, resourceEndpoint } from '../src/datasources/http/groups.ts'
import { importOpenApi } from '../src/datasources/http/openapi.ts'
import { parseHttpConfig, requiredInputs, httpInputs } from '../../types/http.mts'
import { checkHttpStep, compileFlow, executeFlow } from '../../types/workflows.mts'
import { writes } from '../../types/flow-blocks.mts'
import { resourceStep, stepTarget } from '../src/components/workflows/resource-step.ts'
import { prepareLayout, checkHttpWidget } from '../src/components/interfaces/agent-layout.ts'
import { resolveRelation } from '../src/components/table/column-settings.ts'

const spec = `openapi: 3.1.0
servers:
  - url: https://api.example.com/{version}
    variables:
      version: { default: v1 }
paths:
  /orders/{order-id}:
    parameters:
      - {name: order-id, in: path, required: true, schema: {type: integer}}
      - {name: status, in: query}
    get:
      operationId: find
      parameters:
        - {name: status, in: query, schema: {type: string, default: open}}
        - {name: X-Language, in: header}
    patch:
      operationId: update
      requestBody:
        $ref: '#/components/requestBodies/Update'
components:
  requestBodies:
    Update:
      content:
        application/json:
          schema:
            type: object
            required: [enabled]
            properties:
              enabled: {type: boolean}
              code: {type: string, readOnly: true}
              details: {type: object}
  securitySchemes:
    key: {type: apiKey, in: header, name: X-Token}
`

test('OpenAPI imports YAML, local references, typed fields, security and inherited parameters', () => {
  const parsed = importOpenApi(spec)
  assert.equal(parsed.authType, 'header')
  assert.equal(parsed.authName, 'X-Token')
  const config = parseHttpConfig({ ...parsed, credential: 'test' })
  assert.equal(config.baseUrl, 'https://api.example.com/v1')
  const [get, patch] = config.endpoints
  assert.equal(get.id, 'find')
  assert.equal(get.path, '/orders/{{order_id}}')
  assert.equal(get.params.length, 2)
  assert.equal(get.params[1].value, '{{X_Language}}')
  assert.deepEqual(requiredInputs(config, get), ['order_id'])
  assert.deepEqual(requiredInputs(config, patch), ['order_id', 'enabled'])
  assert.deepEqual(JSON.parse(patch.body), { enabled: '{{enabled}}', details: '{{details}}' })
  assert.equal(httpInputs(config, patch).find((v) => v.name === 'enabled').type, 'boolean')
  assert.throws(
    () =>
      importOpenApi(spec.replace('#/components/requestBodies/Update', 'https://other.example.com')),
    /local/,
  )
  assert.throws(() => importOpenApi('{}'), /Expected OpenAPI/)
})

test('Groups use the first non-empty OpenAPI tag or a path, preserving IDs and order', () => {
  const { endpoints } = importOpenApi(
    spec.replace('operationId: find', 'operationId: find\n      tags: [" ", Sales, Other]'),
  )
  const manual = [
    { id: 'list', name: 'List', method: 'GET', path: '/api/v1/orders' },
    { id: 'root', name: 'Root', method: 'HEAD', path: '/' },
    { id: 'add', name: 'Add', method: 'POST', path: '/customers', group: ' Sales ' },
    { id: 'read', name: 'Read', method: 'GET', path: '/{{tenant}}/orders/{id}' },
  ]
  const all = parseHttpConfig({
    baseUrl: 'https://example.test',
    endpoints: [...endpoints, ...manual],
  }).endpoints
  const ids = (search) =>
    groupEndpoints(all, search).map(({ label, items }) => [label, items.map((ep) => ep.id)])
  assert.deepEqual(ids(), [
    ['Sales', ['find', 'add']],
    ['Orders', ['update', 'list', 'read']],
    ['General', ['root']],
  ])
  assert.deepEqual(ids('sALes'), [['Sales', ['find', 'add']]])
  assert.deepEqual(ids('POST'), [['Sales', ['add']]])
  assert.deepEqual(ids('unknown'), [])
  assert.deepEqual(ids('/api/v1'), [['Orders', ['list']]])
  all[0].group = ''
  assert.deepEqual(ids('Orders')[0][1], ['find', 'update', 'list', 'read'])
})

test('Older listings keep endpoint names and routing IDs separate from their method tag', () => {
  const item = {
    id: 'lookup',
    kind: 'item',
    name: 'GET · List orders',
    path: 'lookup',
    metadata: { method: 'GET', pathTemplate: '/orders' },
  }
  const ep = resourceEndpoint(item)
  assert.equal(ep.name, 'List orders')
  assert.equal(ep.method, 'GET')
  assert.equal(ep.item.path, 'lookup')
  assert.equal(groupEndpoints([ep])[0].label, 'Orders')
})

test('OpenAPI imports global security and anonymous operation overrides', () => {
  const operation = { summary: 'Load' }
  const doc = {
    openapi: '3.0.3',
    security: [{ token: [] }],
    components: { securitySchemes: { token: { type: 'http', scheme: 'bearer' } } },
    paths: { '/orders': { get: operation }, '/health': { get: { ...operation, security: [] } } },
  }
  const config = importOpenApi(JSON.stringify(doc))
  assert.equal(config.authType, 'bearer')
  assert.deepEqual(
    config.endpoints.map((e) => e.auth),
    [true, false],
  )
  assert.equal(importOpenApi(JSON.stringify({ ...doc, security: [] })).endpoints[0].auth, false)
})

test('Swagger JSON form bodies and operation IDs, including collisions', () => {
  const op = {
    operationId: 'create',
    consumes: ['multipart/form-data'],
    parameters: [{ in: 'formData', name: 'title', type: 'string', required: true }],
  }
  const parsed = importOpenApi(
    JSON.stringify({
      swagger: '2.0',
      host: 'api.example.com',
      basePath: '/v1',
      paths: { '/items': { post: op, put: op } },
    }),
  )
  assert.equal(parsed.baseUrl, 'https://api.example.com/v1')
  assert.deepEqual(
    parsed.endpoints.map((e) => e.id),
    ['create', 'create_2'],
  )
  assert.equal(parsed.endpoints[0].bodyType, 'multipart')
  assert.deepEqual(parsed.endpoints[0].params, [{ name: 'title', value: '{{title}}', in: 'form' }])
})

test('HTTP workflow steps use fixed typed endpoints and preserve result rows for downstream steps', async () => {
  const config = parseHttpConfig({ ...importOpenApi(spec), credential: 'test' })
  const read = {
    id: 'a',
    kind: 'httpRead',
    name: 'Read',
    source: 'api',
    query: 'find',
    payload: '{"order_id":"{{id}}"}',
    bindings: {},
    from: { step: 'start', port: 'next' },
  }
  const write = {
    ...read,
    id: 'b',
    kind: 'httpWrite',
    query: 'update',
    payload: '{"order_id":"{{id}}","enabled":"{{flag}}"}',
    bindings: { flag: { type: 'step', step: 'a', field: 'ok' } },
    from: { step: 'a', port: 'next' },
  }
  assert.equal(
    stepTarget(read, [{ id: 'api', type: 'http', config }]),
    'GET https://api.example.com/v1/orders/{{order_id}}',
  )
  assert.equal(writes(read.kind), false)
  assert.equal(writes(write.kind), true)
  const compile = (steps) =>
    compileFlow({ name: 'Flow', description: '', steps }, (s) => {
      checkHttpStep(s, config)
      return 'http'
    })
  assert.throws(() => compile([{ ...read, query: 'update' }]), /matching/)
  assert.throws(() => compile([{ ...read, payload: '{}' }]), /Missing HTTP/)
  const plan = compile([read, write])
  const calls = []
  const client = {
    async post(url, body) {
      calls.push([url, body])
      return { data: { rows: [{ ok: false }], total: 1 } }
    },
  }
  const signal = new AbortController().signal
  await executeFlow(
    plan,
    { id: 5 },
    (s, p) => resourceStep(client, '/api', 'http', s, p, { signal }),
    () => {},
    signal,
  )
  assert.deepEqual(calls[1], [
    '/api/http/request',
    { endpointId: 'update', variables: { order_id: 5, enabled: false }, write: true, limit: 100 },
  ])
})

test('HTTP interface mode, variable mappings, and column links survive round trips', () => {
  const { layout } = prepareLayout({
    name: 'Orders',
    pages: [
      {
        name: 'Lookup',
        id: 'p',
        widgets: [
          {
            id: 'orders',
            kind: 'table',
            source: 'api',
            mode: 'resource',
            table: 'find',
            httpVariables: { order_id: 1 },
            rowActions: [
              {
                id: 'row',
                kind: 'http',
                source: 'api',
                endpointId: 'update',
                label: 'Update',
                style: 'default',
                columns: { order_id: 'id' },
              },
            ],
          },
          {
            id: 'update',
            kind: 'button',
            source: 'api',
            mode: 'resource',
            action: 'http',
            table: 'update',
            link: 'orders',
            workflowColumns: { order_id: 'id' },
          },
        ],
      },
    ],
  })
  const [orders, button] = layout.pages[0].widgets
  const config = parseHttpConfig({ ...importOpenApi(spec), credential: 'test' })
  const resolve = (id) => (id === 'api' ? { config, writable: true } : undefined)
  checkHttpWidget(orders, resolve)
  checkHttpWidget(button, resolve)
  assert.throws(() => checkHttpWidget({ ...orders, table: 'update' }, resolve), /matching/)
  assert.throws(() => checkHttpWidget({ ...orders, httpVariables: {} }, resolve), /Missing HTTP/)
  assert.throws(() => checkHttpWidget(button, () => ({ config, writable: false })), /accessible/)
  assert.equal(orders.httpVariables.order_id, 1)
  assert.equal(button.action, 'http')
  assert.equal(orders.rowActions[0].endpointId, 'update')
  assert.equal(orders.rowActions[0].columns.order_id, 'id')
  const link = { sourceType: 'http', sourceId: 'api', target: 'find', field: 'order_id' }
  assert.equal(resolveRelation(link, 'id', { id: 17 }, () => false).filter, '{"order_id":"17"}')
})

test('HTTP save hints point to missing settings, duplicate IDs and invalid endpoint fields', async () => {
  const { httpIssue } = await import('../src/datasources/http/validation.ts')
  const valid = { name: 'Products', id: 'products', path: '/products', method: 'POST' }
  const config = { baseUrl: 'https://example.test', endpoints: [valid] }
  const issue = (patch) => httpIssue({ ...config, ...patch }, [])
  assert.equal(issue({}), undefined)
  assert.match(issue({ endpoints: [] }).message, /Add an endpoint/)
  assert.deepEqual(issue({ baseUrl: '' }).path, ['baseUrl'])
  assert.deepEqual(issue({ authType: 'bearer' }).path, ['credential'])
  assert.equal(httpIssue({ ...config, authType: 'bearer' }, ['credential']), undefined)
  assert.deepEqual(issue({ timeoutMs: '' }).path, ['timeoutMs'])
  assert.deepEqual(issue({ endpoints: [valid, valid] }).path, ['endpoints', 1, 'id'])
  const body = issue({ endpoints: [{ ...valid, bodyType: 'json', body: '{' }] })
  assert.deepEqual(body.path, ['endpoints', 0, 'body'])
  assert.match(body.message, /Products.*valid JSON/)
  const header = issue({
    endpoints: [{ ...valid, params: [{ in: 'header', name: '', value: '' }] }],
  })
  assert.match(header.message, /Products.*Parameter 1.*name/)
  assert.deepEqual(header.path, ['endpoints', 0, 'params', 0, 'name'])
  assert.deepEqual(issue({ variables: [{ name: 'key', secret: true }] }).path, [
    'variables',
    0,
    'value',
  ])
})
