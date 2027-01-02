import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRawAuthToken } from '../auth/tokens.ts'
import type { AppMode } from '../config/app-config.ts'
import { startBackendServer } from '../server.ts'
import { loadSqliteDatabaseConstructor } from '../shared/sqlite-driver.ts'
import { buildProjectAccessPermissions } from './project-user-access.ts'

async function startTestServer(t: TestContext, mode: AppMode, authenticate = true) {
  const server = await startBackendServer({ auth: { enabled: authenticate } }, {
    STARQUERY_MODE: mode,
    HOST: '127.0.0.1',
    PORT: '0',
    STARQUERY_META_DRIVER: 'sqlite',
    STARQUERY_META_SQLITE_PATH: ':memory:',
    STARQUERY_REQUEST_BODY_LIMIT: '32kb',
  })
  t.after(() => server.close())
  return server
}

test('local mode rejects public listeners and foreign browser requests before parsing', async (t) => {
  await assert.rejects(startBackendServer({ mode: 'local', host: '0.0.0.0' }, {}), /loopback/)
  const { url } = await startTestServer(t, 'local', false)
  const response = await fetch(url + '/api/projects', {
    method: 'POST',
    headers: { origin: 'https://other.example.com', 'content-type': 'application/json' },
    body: '{',
  })
  assert.equal(response.status, 403)
  assert.equal(response.headers.has('access-control-allow-origin'), false)
  const sameOrigin = await fetch(url + '/api/projects', { headers: { origin: url } })
  assert.equal(sameOrigin.status, 200)
  assert.equal(sameOrigin.headers.get('access-control-allow-origin'), url)
})

test('the Electron backend requires its private token even for loopback callers', async (t) => {
  const server = await startBackendServer({
    mode: 'local', host: '127.0.0.1', port: 0, desktopToken: 'desktop-test',
    auth: { enabled: false }, metaStore: { driver: 'sqlite', sqlitePath: ':memory:' },
  }, {})
  t.after(() => server.close())
  assert.equal('desktopToken' in server.config, false)
  for (const route of ['/api/server/info', '/api/projects']) {
    const url = server.url + route
    assert.equal((await fetch(url)).status, 403)
    assert.equal((await fetch(url, { headers: { 'X-StarQuery-Desktop': 'other' } })).status, 403)
    assert.equal((await fetch(url, { headers: { 'X-StarQuery-Desktop': 'desktop-test' } })).status, 200)
  }
})

test('a port conflict fails startup instead of reporting a listening server', async (t) => {
  const { config } = await startTestServer(t, 'hosted')
  await assert.rejects(startBackendServer(config, {}), { code: 'EADDRINUSE' })
})

test('hosted APIs require authentication before parsing and use bounded JSON errors', async (t) => {
  const { url } = await startTestServer(t, 'hosted')
  const post = (path: string, body: string) => fetch(url + path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body,
  })
  assert.equal((await post('/api/projects', '{')).status, 401)
  const malformed = await post('/api/auth/login', '{"password":"private-value"')
  assert.equal(malformed.status, 400)
  assert.doesNotMatch(await malformed.text(), /private-value|SyntaxError|node_modules/)
  assert.equal((await post('/api/auth/login', '{"email":42}')).status, 400)
  assert.equal((await post('/api/auth/login', JSON.stringify({ password: 'a'.repeat(17000) }))).status, 413)
  assert.equal((await fetch(url + '/api/server/info')).status, 200)
})

test('SQL readers can page through rows while raw expressions and mutations require write access', async (t) => {
  const { metaStore, url } = await startTestServer(t, 'local')
  const directory = await mkdtemp(join(tmpdir(), 'starquery-access-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const filePath = join(directory, 'example.sqlite')
  const Database = await loadSqliteDatabaseConstructor()
  const db = new Database(filePath)
  db.exec('CREATE TABLE items (id INTEGER PRIMARY KEY); INSERT INTO items VALUES (1), (2)')
  db.close()

  const [project] = await metaStore.listProjects()
  const source = await metaStore.createDataSource({
    projectId: project.id, type: 'sqlite', name: 'Example', config: { filePath },
  })
  const user = await metaStore.createUser({
    name: 'Reader', email: 'reader@example.com', permissions: buildProjectAccessPermissions(project.id, 'read'),
  })
  const token = createRawAuthToken()
  await metaStore.createAuthToken({
    userId: user.id, kind: 'session', storage: 'session', name: 'Test',
    tokenPrefix: token.prefix, tokenHash: token.hash,
  })
  const base = `${url}/api/projects/${project.id}/sources/${source.id}`
  const request = (method: string, path: string, body?: unknown) => fetch(base + path, {
    method,
    headers: { authorization: `Bearer ${token.raw}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

  const health = await request('GET', '/health')
  assert.equal(health.status, 200)
  const { status, latencyMs } = await health.json() as { status: string; latencyMs: number }
  assert.equal(status, 'online')
  assert.ok(latencyMs >= 0)
  assert.equal((await fetch(base + '/health')).status, 401)
  const page = await request('GET', '/tables/items/rows?page=2&pageSize=1')
  assert.equal(page.status, 200)
  assert.partialDeepStrictEqual(await page.json(), { rows: [{ id: 2 }] })
  assert.equal((await request('GET', '/tables/items/rows?pageSize=1001')).status, 400)
  assert.equal((await request('GET', '/tables/items/rows?where=id=1')).status, 403)
  assert.equal((await request('POST', '/tables', {})).status, 403)
  assert.equal((await request('DELETE', '/tables/items')).status, 403)
  assert.equal((await request('POST', '/tables/items/save', {})).status, 403)
  assert.equal((await request('POST', '/query', { query: 'SELECT 1' })).status, 403)

  await metaStore.updateUser(user.id, { permissions: buildProjectAccessPermissions(project.id, 'write') })
  assert.equal((await request('POST', '/query', { query: 'SELECT 1' })).status, 200)
  assert.equal((await request('POST', '/tables/items/save', { insertedRows: [{ id: 3 }] })).status, 200)
  const updated = await request('GET', '/tables/items/rows')
  assert.partialDeepStrictEqual(await updated.json(), { total: 3 })
})
