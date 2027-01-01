import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { startBackendServer } from '../../server.ts'
import { createRawAuthToken } from '../../auth/tokens.ts'
import { buildProjectAccessPermissions } from '../../routes/project-user-access.ts'
import type { SavedSql } from '../../meta/repositories/saved-sql-repository.ts'
import { isViewQuery } from './saved-sql.ts'

test('virtual views accept one SELECT, including CTEs, comments and quoted keywords', () => {
  for (const sql of [
    "SELECT 'delete; update' AS note;",
    '/* report */ WITH x AS (SELECT 1) SELECT * FROM x;',
    '-- one\nSELECT "insert", `delete` FROM items',
  ])
    assert.equal(isViewQuery(sql), true, sql)
  for (const sql of [
    '',
    '-- empty',
    'SELECT 1; SELECT 2',
    'DROP TABLE items',
    'SELECT * INTO copy FROM items',
    'WITH x AS (DELETE FROM items RETURNING *) SELECT * FROM x',
    'WITH x AS (SELECT 1) UPDATE items SET n=0',
  ])
    assert.equal(isViewQuery(sql), false, sql)
})

function request(url: string, method = 'GET', body?: unknown, token?: string) {
  return fetch(url, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) },
    body: JSON.stringify(body),
  })
}

test('SQL entries survive a restart, enforce revisions and never execute on save', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'starquery-saved-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const start = () =>
    startBackendServer(
      { auth: { enabled: false } },
      {
        STARQUERY_MODE: 'local',
        HOST: '127.0.0.1',
        PORT: '0',
        STARQUERY_META_DRIVER: 'sqlite',
        STARQUERY_META_SQLITE_PATH: join(directory, 'meta.sqlite'),
      },
    )
  let server = await start()
  t.after(() => server.close())
  const [project] = await server.metaStore.listProjects()
  const source = await server.metaStore.createDataSource({
    projectId: project.id,
    type: 'sqlite',
    name: 'Reports',
    config: { filePath: join(directory, 'reports.sqlite') },
  })
  const base = `/api/projects/${project.id}/sources/${source.id}`
  const path = base + '/saved-sql'
  const script = {
    name: ' Daily ',
    kind: 'script',
    query: 'CREATE TABLE items (id INT); INSERT INTO items VALUES (1);',
  }
  const created = await request(server.url + path, 'POST', script)
  assert.equal(created.status, 201)
  const entry = (await created.json()) as SavedSql
  assert.equal(entry.name, 'Daily')
  assert.equal((await request(server.url + path, 'POST', { ...script, name: 'daily' })).status, 409)
  for (const patch of [{ name: ' ' }, { name: 'x'.repeat(121) }, { kind: 'view' }, { query: '' }, { kind: 'other' }]) {
    assert.equal((await request(server.url + path, 'POST', { ...script, ...patch })).status, 400)
  }
  const view = { name: 'Daily', kind: 'view', query: 'SELECT * FROM items;' }
  assert.equal((await request(server.url + path, 'POST', view)).status, 201)
  await server.close()
  server = await start()
  const endpoint = server.url + path
  const listing = (await (await request(endpoint)).json()) as Omit<SavedSql, 'query'>[]
  assert.equal(listing.length, 2)
  assert.equal('query' in listing[0], false)
  const item = endpoint + '/' + entry.id
  assert.deepEqual(await (await request(item)).json(), entry)
  assert.deepEqual(await (await request(server.url + base + '/tables')).json(), [])
  const edited = { ...entry, name: 'Sales', query: 'SELECT 2;' }
  const updated = (await (await request(item, 'PUT', edited)).json()) as SavedSql
  assert.notEqual(updated.revision, entry.revision)
  assert.equal((await request(item, 'PUT', entry)).status, 409)
  assert.equal((await request(item, 'DELETE', entry)).status, 409)
  assert.deepEqual(await (await request(item)).json(), updated)
  assert.equal((await request(item, 'DELETE', updated)).status, 204)
  assert.equal((await request(item)).status, 404)
  await server.metaStore.deleteDataSource(source.id)
  assert.deepEqual(await server.metaStore.savedSql(source.id, null).list(), [])
})

test('saved SQL is private to the writer and the datasource', async (t) => {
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
  const { metaStore, url } = server
  const [project] = await metaStore.listProjects()
  async function sourcePath(name: string) {
    const source = await metaStore.createDataSource({ name, projectId: project.id, type: 'sqlite', config: {} })
    return `${url}/api/projects/${project.id}/sources/${source.id}/saved-sql`
  }
  async function login(name: string, access: 'read' | 'write') {
    const user = await metaStore.createUser({
      name,
      email: name + '@example.com',
      permissions: buildProjectAccessPermissions(project.id, access),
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
    return token.raw
  }
  const path = await sourcePath('One')
  const other = await sourcePath('Two')
  const alice = await login('alice', 'write')
  const bob = await login('bob', 'write')
  const reader = await login('reader', 'read')
  const input = { name: 'Private', kind: 'view', query: 'SELECT 1' }
  assert.equal((await request(path)).status, 401)
  assert.equal((await request(path, 'GET', undefined, reader)).status, 403)
  assert.equal((await request(path, 'POST', input, reader)).status, 403)
  const entry = (await (await request(path, 'POST', input, alice)).json()) as SavedSql
  assert.ok(entry.id)
  for (const [base, token] of [
    [path, bob],
    [other, alice],
  ]) {
    assert.deepEqual(await (await request(base, 'GET', undefined, token)).json(), [])
    const target = base + '/' + entry.id
    assert.equal((await request(target, 'GET', undefined, token)).status, 404)
    assert.equal((await request(target, 'PUT', entry, token)).status, 404)
    assert.equal((await request(target, 'DELETE', entry, token)).status, 404)
    assert.equal((await request(base, 'POST', input, token)).status, 201)
  }
  assert.deepEqual(await (await request(path + '/' + entry.id, 'GET', undefined, alice)).json(), entry)
})
