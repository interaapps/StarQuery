import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createRawAuthToken } from '../../auth/tokens.ts'
import { startBackendServer } from '../../server.ts'
import { buildProjectAccessPermissions } from '../../routes/project-user-access.ts'
import { loadAppConfig } from '../../config/app-config.ts'
import { checkEndpoint, httpInputs, parseHttpConfig } from '../../../../types/http.mts'
import { buildRequest, executeHttp, publicAddress } from './request.ts'

const config = {
  baseUrl: 'https://example.test/api/',
  params: [
    { in: 'header', name: 'X-Tenant', value: '{{tenant}}' },
    { in: 'query', name: 'limit', value: '10' },
  ],
  variables: [
    { name: 'tenant', value: 'global' },
    { name: 'key', value: 'private-key', secret: true },
  ],
  authType: 'bearer',
  credential: 'private-token',
  endpoints: [
    {
      id: 'list',
      name: 'List orders',
      method: 'GET',
      path: '/orders/{id}',
      responsePath: 'data.items',
      params: [
        { in: 'header', name: 'x-tenant', value: '{{key}}' },
        { in: 'query', name: 'limit', value: '{{limit}}' },
        { in: 'query', name: 'filter', value: '{{filter}}' },
        { in: 'cookie', name: 'lang', value: '{{lang}}' },
      ],
      variables: [
        { name: 'limit', value: '25', type: 'number' },
        { name: 'lang', optional: true },
      ],
    },
    {
      id: 'save',
      name: 'Save',
      group: 'Sales',
      method: 'POST',
      path: '/orders',
      bodyType: 'json',
      body: '{"name":"{{name}}","count":"{{count}}","active":"{{active}}","meta":"{{meta}}","skip":"{{skip}}"}',
      variables: [
        { name: 'count', type: 'number' },
        { name: 'active', type: 'boolean' },
        { name: 'meta', type: 'json' },
        { name: 'skip', optional: true },
      ],
    },
  ],
}

test('HTTP variables are encoded by location, preserve JSON types and omit optional values', async () => {
  const c = parseHttpConfig(config)
  const [list, save] = c.endpoints
  const get = await buildRequest(c, list, { id: 'a/b ?', filter: 'a&admin=true', lang: 'en;test' })
  assert.equal(
    get.url.href,
    'https://example.test/api/orders/a%2Fb%20%3F?limit=25&filter=a%26admin%3Dtrue',
  )
  assert.equal(get.headers['x-tenant'], 'private-key')
  assert.equal(get.headers.authorization, 'Bearer private-token')
  assert.equal(get.headers.cookie, 'lang=en%3Btest')
  const name = 'a","admin":true,"other":"'
  const result = await buildRequest(c, save, {
    name,
    active: 'false',
    count: '0',
    meta: '{"ok":true}',
    tenant: 'caller',
  })
  assert.equal(result.headers['x-tenant'], 'caller')
  assert.deepEqual(JSON.parse(result.body.toString()), {
    name,
    count: 0,
    active: false,
    meta: { ok: true },
  })
  await assert.rejects(buildRequest(c, list, { id: '..', filter: 'test' }), /Invalid path/)
  await assert.rejects(buildRequest(c, list, { id: 'x' }), /Missing HTTP variable/)
  await assert.rejects(buildRequest(c, list, { id: 'x', filter: 'test', limit: 'NaN' }), /number/)
  const fields = [{ in: 'form' as const, name: 'message', value: '{{msg}}' }]
  const form = await buildRequest(
    c,
    { ...save, params: fields, bodyType: 'form' },
    { msg: 'a&b c' },
  )
  assert.equal(form.body.toString(), 'message=a%26b+c')
  const multi = await buildRequest(
    c,
    { ...save, params: fields, bodyType: 'multipart' },
    { msg: 'hello' },
  )
  assert.match(multi.headers['content-type'], /^multipart\/form-data; boundary=/)
  assert.match(multi.body.toString(), /name="message"\r\n\r\nhello/)
})

test('HTTP global secrets stay protected when imported variables have the same name', async () => {
  const c = parseHttpConfig({
    ...config,
    endpoints: [
      {
        id: 'save',
        name: 'Save',
        method: 'POST',
        path: '/post',
        bodyType: 'json',
        body: '{"auth":"{{key}}"}',
        variables: [{ name: 'key', value: 'ignored' }],
      },
    ],
  })
  const ep = c.endpoints[0]
  assert.deepEqual(
    httpInputs(c, ep).map((v) => v.name),
    ['tenant'],
  )
  assert.throws(() => checkEndpoint(c, 'save', true, { key: 'override' }), /protected/)
  const basic = await buildRequest({ ...c, authType: 'basic', authName: 'alice' }, ep, {})
  assert.equal(
    basic.headers.authorization,
    'Basic ' + Buffer.from('alice:private-token').toString('base64'),
  )
  assert.equal(JSON.parse(basic.body.toString()).auth, 'private-key')
  assert.ok(basic.secrets.includes('private-key'))
  const query = await buildRequest({ ...c, authType: 'query', authName: 'api_key' }, ep, {})
  assert.equal(query.url.searchParams.get('api_key'), 'private-token')
  const header = await buildRequest({ ...c, authType: 'header', authName: 'x-api-key' }, ep, {})
  assert.equal(header.headers['x-api-key'], 'private-token')
  const anonymous = await buildRequest(c, { ...ep, auth: false }, {})
  assert.equal(anonymous.headers.authorization, undefined)
})

test('private HTTP origins require exact host, scheme and port', () => {
  const origins = (s: string) =>
    loadAppConfig({ STARQUERY_HTTP_PRIVATE_ORIGINS: s }).httpPrivateOrigins
  assert.deepEqual(origins(' http://localhost:9000, https://internal.example.com/ '), [
    'http://localhost:9000',
    'https://internal.example.com',
  ])
  for (const entry of ['https://a.com/path', 'https://user@example.com', 'file:///', '*'])
    assert.throws(() => origins(entry))
})

test('fixed HTTP origins, reserved headers, unique IDs and hosted destinations', () => {
  for (const baseUrl of [
    'file:///private',
    'https://user:pass@a.com',
    'http://example.test?test',
    'https://{{host}}',
  ])
    assert.throws(() => parseHttpConfig({ ...config, baseUrl }))
  for (const path of ['//other.test', '/../admin', '/%2e%2e/admin', '/bad?query'])
    assert.throws(() =>
      parseHttpConfig({ ...config, endpoints: [{ ...config.endpoints[0], path }] }),
    )
  for (const name of ['Host', 'Content-Length', 'Connection', 'X-HTTP-Method-Override'])
    assert.throws(() =>
      parseHttpConfig({ ...config, params: [{ in: 'header', name, value: 'x' }] }),
    )
  assert.throws(() =>
    parseHttpConfig({ ...config, endpoints: [...config.endpoints, ...config.endpoints] }),
  )
  for (const ip of [
    '127.0.0.1',
    '::1',
    '::ffff:127.0.0.1',
    '169.254.169.254',
    '10.2.3.4',
    '192.168.10.1',
    'fe80::1',
  ])
    assert.equal(publicAddress(ip), false)
  for (const ip of ['1.1.1.1', '2606:4700:4700::1111']) assert.equal(publicAddress(ip), true)
})

test('HTTP datasource CRUD, resource discovery, access checks, response extraction, cancellation and errors', async (t) => {
  const hits: string[] = []
  const remote = createServer((req, res) => {
    hits.push(req.url)
    if (req.url.startsWith('/slow')) return
    if (req.url.startsWith('/redirect')) {
      res.writeHead(302, { location: '/elsewhere' })
      res.end()
      return
    }
    if (req.url.startsWith('/fail')) {
      res.writeHead(422)
      res.end('rejected')
      return
    }
    res.setHeader('content-type', 'application/json')
    res.setHeader('set-cookie', 'session=private-cookie')
    res.end(
      JSON.stringify({
        data: { items: [{ id: 1 }, { id: 2 }] },
        echo: [req.headers.authorization, req.headers['x-tenant']],
      }),
    )
  })
  remote.listen(0, '127.0.0.1')
  await once(remote, 'listening')
  t.after(() => {
    remote.closeAllConnections()
    remote.close()
  })
  const baseUrl = 'http://127.0.0.1:' + (remote.address() as { port: number }).port
  const c = parseHttpConfig({
    ...config,
    baseUrl,
    endpoints: [
      ...config.endpoints,
      ...['redirect', 'fail', 'slow'].map((id) => ({
        id,
        name: id,
        method: 'GET',
        path: '/' + id,
      })),
    ],
  })
  const server = await startBackendServer(
    { auth: { enabled: true } },
    {
      STARQUERY_MODE: 'local',
      HOST: '127.0.0.1',
      PORT: '0',
      STARQUERY_META_DRIVER: 'sqlite',
      STARQUERY_META_SQLITE_PATH: ':memory:',
    },
  )
  t.after(() => server.close())
  const { metaStore } = server
  const [project] = await metaStore.listProjects()
  const root = server.url + '/api/projects/' + project.id
  async function account(level: 'read' | 'write') {
    const user = await metaStore.createUser({
      name: level,
      email: level + '@example.com',
      permissions: buildProjectAccessPermissions(project.id, level),
    })
    const token = createRawAuthToken()
    await metaStore.createAuthToken({
      userId: user.id,
      kind: 'session',
      storage: 'session',
      name: 'Test',
      tokenPrefix: token.prefix,
      tokenHash: token.hash,
    })
    return (path: string, body?: unknown, method = body ? 'POST' : 'GET') =>
      fetch(root + path, {
        method,
        headers: { authorization: 'Bearer ' + token.raw, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
  }
  const owner = await account('write'),
    reader = await account('read')
  const manual = {
    name: 'Manual API',
    type: 'http',
    config: {
      baseUrl,
      endpoints: [{ id: 'endpoint_123', name: 'New endpoint', method: 'GET', path: '/' }],
    },
  }
  const first = await owner('/sources', manual)
  assert.equal(first.status, 201)
  const { id: manualId } = (await first.json()) as { id: string }
  const duplicate = await owner('/sources', {
    ...manual,
    config: { ...manual.config, authType: 'bearer', credential: 'private-token' },
  })
  assert.equal(duplicate.status, 409)
  const reason = await duplicate.text()
  assert.match(reason, /already exists/)
  assert.doesNotMatch(reason, /private-token|INSERT|params:/i)
  const invalid = await owner('/sources', {
    ...manual,
    name: 'Missing URL',
    config: { ...manual.config, baseUrl: '' },
  })
  assert.equal(invalid.status, 400)
  assert.match(await invalid.text(), /base URL/)
  const created = await owner('/sources', { name: 'Shop', type: 'http', config: c })
  assert.equal(created.status, 201)
  const source = (await created.json()) as { id: string; config: typeof c }
  assert.doesNotMatch(JSON.stringify(source), /private-/)
  assert.equal((await owner('/sources/' + manualId, { name: 'Shop' }, 'PUT')).status, 409)
  const path = '/sources/' + source.id
  const url = path + '/http/request'
  source.config.variables.reverse()
  assert.equal((await owner(path, { config: source.config }, 'PUT')).status, 200)
  const saved = await metaStore.getDataSource(source.id)
  assert.equal(saved.config.credential, config.credential)
  assert.equal((saved.config.variables as typeof c.variables)[0].value, 'private-key')
  assert.doesNotMatch(await (await reader('/sources')).text(), /private-/)
  const listing = (await (await reader(path + '/resources')).json()) as {
    items: { id: string; metadata: { group: string; method: string; endpointName: string } }[]
  }
  assert.equal(listing.items.length, 5)
  assert.equal(listing.items[0].metadata.group, 'Orders')
  assert.equal(listing.items[0].metadata.endpointName, 'List orders')
  assert.equal(listing.items[1].metadata.group, 'Sales')
  assert.equal(listing.items[1].metadata.method, 'POST')
  const filtered = (await (await reader(path + '/resources?search=sales')).json()) as typeof listing
  assert.deepEqual(
    filtered.items.map((item) => item.id),
    ['save'],
  )
  assert.equal((await reader(url, { endpointId: 'save', write: true })).status, 403)
  assert.equal((await owner(url, { endpointId: 'save' })).status, 400)
  const variables = { id: 1, filter: 'a' }
  assert.equal(
    (await reader(url, { endpointId: 'list', variables: { ...variables, key: 'overwrite' } }))
      .status,
    400,
  )
  assert.equal(
    (await reader(url, { endpointId: 'list', url: 'https://example.test', variables })).status,
    400,
  )
  const step = {
    id: 'a',
    kind: 'httpRead',
    source: source.id,
    name: 'Read',
    query: 'save',
    payload: '{}',
    bindings: {},
    from: { step: 'start', port: 'next' },
  }
  const workflow = (s: typeof step) => ({
    definition: { name: 'Example', description: '', steps: [s] },
  })
  assert.equal((await owner('/workflows', workflow(step))).status, 400)
  assert.equal(
    (
      await owner(
        '/workflows',
        workflow({ ...step, query: 'list', payload: '{"id":"{{id}}","filter":"test"}' }),
      )
    ).status,
    201,
  )
  assert.equal(hits.length, 0)
  const result = (await (
    await reader(url, { endpointId: 'list', variables, limit: 1, preview: true })
  ).json()) as { rows: unknown[]; total: number }
  assert.deepEqual(result.rows, [{ id: 1 }])
  assert.equal(result.total, 2)
  assert.doesNotMatch(JSON.stringify(result), /private-/)
  assert.deepEqual(hits, ['/orders/1?limit=25&filter=a'])
  assert.equal(
    (
      await owner(url, {
        endpointId: 'save',
        write: true,
        variables: { name: 'x', count: 1, active: true, meta: {} },
      })
    ).status,
    200,
  )
  assert.equal((await reader(url, { endpointId: 'redirect' })).status, 502)
  assert.equal(hits.length, 3)
  assert.equal((await reader(url, { endpointId: 'fail' })).status, 502)
  const fail = (await (await reader(url, { endpointId: 'fail', preview: true })).json()) as {
    status: number
    body: string
  }
  assert.equal(fail.status, 422)
  assert.equal(fail.body, 'rejected')
  await assert.rejects(
    executeHttp(c, c.endpoints[4], {}, true, new AbortController().signal, 100),
    /public destination/,
  )
  await assert.rejects(
    executeHttp(
      { ...c, timeoutMs: 100 },
      c.endpoints[4],
      {},
      false,
      new AbortController().signal,
      100,
    ),
    /timed out/,
  )
  await assert.rejects(
    executeHttp(c, c.endpoints[4], {}, false, AbortSignal.abort(), 100),
    /cancelled/,
  )
})
