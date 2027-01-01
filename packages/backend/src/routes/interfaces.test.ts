import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRawAuthToken } from '../auth/tokens.ts'
import { startBackendServer } from '../server.ts'
import { loadSqliteDatabaseConstructor } from '../shared/sqlite-driver.ts'
import { buildProjectAccessPermissions } from './project-user-access.ts'

test('interfaces isolate drafts, authorize publishing and constrain operator writes', async (t) => {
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
  const directory = await mkdtemp(join(tmpdir(), 'sq-interfaces-'))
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
    const request = (method = 'GET', path = '', body?: unknown) =>
      fetch(url + '/api/projects/' + project.id + '/interfaces' + path, {
        method,
        headers: {
          authorization: 'Bearer ' + token.raw,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      })
    return { id: user.id, request }
  }
  const owner = await account('owner', 'write'),
    editor = await account('editor'),
    viewer = await account('viewer'),
    operator = await account('operator')
  const table = {
    id: 'table',
    kind: 'table',
    title: 'Orders',
    width: 12,
    height: 8,
    source: source.id,
    mode: 'table',
    table: 'orders',
    sql: '',
    saved: '',
    fields: [],
    formats: {},
    labels: {},
    limit: 100,
    sort: '',
    desc: false,
    link: '',
    from: '',
    to: '',
    filter: '',
    value: '',
    field: '',
    category: '',
    display: '',
    content: '',
    action: 'refresh',
    target: '',
    confirm: '',
    create: false,
    edit: false,
    remove: false,
    parent: '',
  }
  const button = {
    ...table,
    id: 'ship',
    kind: 'button',
    action: 'set',
    target: 'table',
    field: 'status',
    value: 'Shipped',
  }
  const layout = {
    name: 'Shop',
    pages: [{ name: 'Home', id: 'home', widgets: [table, button] }],
  }
  const access = {
    [viewer.id]: 'viewer',
    [operator.id]: 'operator',
    [editor.id]: 'editor',
  }
  const input = { publish: false, layout }
  assert.equal((await viewer.request('POST', '', input)).status, 403)
  assert.equal(
    (
      await owner.request('POST', '', {
        ...input,
        layout: { ...layout, pages: [] },
      })
    ).status,
    400,
  )
  const response = await owner.request('POST', '', input)
  assert.equal(response.status, 201)
  type Result = {
    id: string
    revision: string
    history?: unknown[]
    layout: { name: string }
    access?: unknown
  }
  const read = async (r: Response) => {
    assert.ok(r.ok)
    return (await r.json()) as Result
  }
  const saved = await read(response)
  const path = '/' + saved.id
  assert.deepEqual(await viewer.request().then(read), [])
  assert.equal((await editor.request('GET', path)).status, 404)
  const publish = { ...input, revision: saved.revision, publish: true, access }
  const published = await owner.request('PUT', path, publish).then(read)
  assert.equal(published.history.length, 1)
  assert.equal((await owner.request('PUT', path, publish)).status, 409)
  const revision = published.revision
  assert.equal((await editor.request('PUT', path, { ...publish, revision })).status, 403)
  assert.equal((await editor.request('PUT', path, { ...input, revision, access })).status, 403)
  assert.equal((await viewer.request('PUT', path, { ...input, revision })).status, 403)
  const edited = await editor
    .request('PUT', path, {
      ...input,
      revision,
      layout: { ...layout, name: 'Private draft' },
    })
    .then(read)
  assert.equal(edited.layout.name, 'Private draft')
  const view = await viewer.request('GET', path).then(read)
  assert.equal(view.layout.name, 'Shop')
  assert.equal(view.history, undefined)
  assert.equal(view.access, undefined)
  const action = {
    revision: edited.revision,
    button: 'ship',
    original: { id: 1 },
    field: 'price',
    value: '0',
  }
  const run = path + '/actions'
  assert.equal((await viewer.request('POST', run, action)).status, 403)
  assert.equal(
    (
      await operator.request('POST', run, {
        ...action,
        original: { status: 'Open' },
      })
    ).status,
    400,
  )
  assert.equal((await operator.request('POST', run, { ...action, button: 'table' })).status, 403)
  assert.equal((await operator.request('POST', run, action)).status, 200)
  const check = new Database(filePath)
  assert.deepEqual(
    check
      .prepare('SELECT * FROM orders ORDER BY id')
      .all()
      .map((row) => ({ ...(row as object) })),
    [
      { id: 1, status: 'Shipped', price: 10 },
      { id: 2, status: 'Open', price: 20 },
    ],
  )
  check.close()
  assert.equal((await editor.request('DELETE', path, action)).status, 403)
  const revoked = await owner.request('PUT', path, { ...publish, revision: edited.revision, access: {} }).then(read)
  assert.equal(
    (
      await operator.request('POST', run, {
        ...action,
        revision: revoked.revision,
      })
    ).status,
    404,
  )
  assert.equal((await owner.request('DELETE', path, { revision })).status, 409)
  assert.equal((await owner.request('DELETE', path, { revision: revoked.revision })).status, 204)
  assert.deepEqual(await owner.request().then(read), [])
})
