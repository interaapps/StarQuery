import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRawAuthToken } from '../auth/tokens.ts'
import { startBackendServer } from '../server.ts'
import { loadSqliteDatabaseConstructor } from '../shared/sqlite-driver.ts'
import { buildProjectAccessPermissions } from './project-user-access.ts'

test('project workflows validate graphs, datasource access and concurrent saves', async (t) => {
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
  const directory = await mkdtemp(join(tmpdir(), 'sq-workflows-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const filePath = join(directory, 'demo.sqlite')
  const Database = await loadSqliteDatabaseConstructor()
  const db = new Database(filePath)
  db.exec(
    "CREATE TABLE orders (id INTEGER PRIMARY KEY, status TEXT, price REAL); INSERT INTO orders VALUES (1,'Open',10),(2,'Open',20)",
  )
  db.close()
  const source = await metaStore.createDataSource({
    projectId: project.id,
    name: 'Shop',
    type: 'sqlite',
    config: { filePath },
  })
  async function account(name: string, level: 'read' | 'write' = 'read') {
    const user = await metaStore.createUser({
      name,
      email: name + '@example.com',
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
    const request = (method = 'GET', path = '', body?: unknown, projectId = project.id) =>
      fetch(url + '/api/projects/' + projectId + '/workflows' + path, {
        method,
        headers: {
          authorization: 'Bearer ' + token.raw,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      })
    return { id: user.id, request }
  }

  const owner = await account('owner', 'write')
  const reader = await account('reader')
  const other = await metaStore.createProject({ name: 'Other project' })
  const read = {
    id: 'load',
    kind: 'table',
    name: 'Read orders',
    source: source.id,
    query: 'orders',
    bindings: {},
    from: { step: 'start', port: 'next' },
    position: { x: 120, y: 20 },
  }
  const branch = {
    id: 'if',
    name: 'Have orders?',
    kind: 'branch',
    source: '',
    query: '',
    bindings: {},
    from: { step: 'load', port: 'next' },
    predicate: { test: 'rows', field: '', value: '' },
  }
  const sql = {
    id: 'copy',
    kind: 'sql',
    name: 'Select order',
    source: source.id,
    query: 'SELECT * FROM orders WHERE id=:id AND status=:status',
    bindings: { id: { type: 'step', step: read.id, field: 'id' } },
    from: { step: 'if', port: 'yes' },
  }
  const definition = { name: 'Send orders', description: '', steps: [read, branch, sql] }
  assert.equal((await reader.request('POST', '', { definition })).status, 403)
  assert.equal((await owner.request('GET', '', undefined, other.id)).status, 403)
  for (const steps of [
    [{ ...read, source: 'unavailable' }],
    [{ ...read, from: { step: branch.id, port: 'yes' } }, branch],
    [read, branch, { ...sql, from: { step: branch.id, port: 'next' } }],
  ]) {
    assert.equal((await owner.request('POST', '', { definition: { ...definition, steps } })).status, 400)
  }
  const created = await owner.request('POST', '', { definition })
  assert.equal(created.status, 201)
  const entry = (await created.json()) as { id: string; revision: string; definition: unknown }
  assert.deepEqual(entry.definition, definition)
  const path = '/' + entry.id
  assert.deepEqual(await (await owner.request('GET', path)).json(), entry)
  assert.deepEqual(await (await owner.request()).json(), [
    { id: entry.id, name: definition.name, description: '', count: 3, inputs: ['status'], revision: entry.revision },
  ])
  assert.deepEqual(await (await reader.request()).json(), [])
  assert.equal((await reader.request('GET', path)).status, 404)
  const update = { revision: entry.revision, definition: { ...definition, steps: [read, branch] } }
  const result = await owner.request('PUT', path, update)
  assert.equal(result.status, 200)
  const next = (await result.json()) as { revision: string }
  assert.notEqual(next.revision, entry.revision)
  assert.deepEqual(await (await reader.request('GET', path)).json(), next)
  assert.equal((await owner.request('PUT', path, update)).status, 409)
  assert.equal((await owner.request('DELETE', path, update)).status, 409)
  assert.equal((await reader.request('DELETE', path, next)).status, 403)
  assert.equal((await owner.request('DELETE', path, next)).status, 204)
  assert.equal((await owner.request('GET', path)).status, 404)
})
