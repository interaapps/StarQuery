import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { startBackendServer } from '../../server.ts'
import { SqlSessions } from './sessions.ts'

test('result pages have an owner, stable rows, limits and a release operation', async (t) => {
  const sessions = new SqlSessions()
  t.after(() => sessions.close())
  const rows = [{ a: 1 }, { a: 2 }, { a: 3 }]
  const [snapshot] = sessions.snapshot([{ type: 'SELECT', columns: ['a'], rows }], 'a', 1)
  assert.ok('pageId' in snapshot)
  assert.deepEqual(snapshot.rows, [{ a: 1 }])
  rows[1].a = 4
  const get = (owner: string, n: number) => sessions.page(snapshot.pageId, owner, n, 1)
  assert.throws(() => get('b', 2), /expired/)
  assert.throws(() => get('a', -1), /Invalid/)
  sessions.release(snapshot.pageId, 'b')
  assert.deepEqual(get('a', 2).rows, [{ a: 2 }])
  sessions.release(snapshot.pageId, 'a')
  assert.throws(() => get('a', 1), /expired/)
})

test('single-page results never accumulate in the shared snapshot budget', async (t) => {
  const sessions = new SqlSessions()
  t.after(() => sessions.close())
  const row = JSON.stringify({ blob: 'x'.repeat(500000) })
  const result = { type: 'SELECT' as const, columns: ['blob'], rows: [] }
  const [snapshot] = sessions.snapshot([result], 'owner', 1, new Map([[0, [row, row]]]))
  assert.ok('pageId' in snapshot)
  for (let n = 0; n < 70; n++) sessions.snapshot([result], 'owner', 1, new Map([[0, [row]]]))
  assert.equal(sessions.page(snapshot.pageId, 'owner', 2, 1).rows.length, 1)
})

test('SQLite manual sessions, error recovery, paged DML and table backup restore', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'sq-workbench-'))
  const server = await startBackendServer(
    {},
    { STARQUERY_MODE: 'local', PORT: '0', STARQUERY_META_DRIVER: 'sqlite', STARQUERY_META_SQLITE_PATH: ':memory:' },
  )
  t.after(async () => {
    await server.close()
    await rm(dir, { recursive: true, force: true })
  })
  const [project] = await server.metaStore.listProjects()
  const source = async (name: string) =>
    server.metaStore.createDataSource({
      projectId: project.id,
      name,
      type: 'sqlite',
      config: { filePath: join(dir, name + '.sqlite') },
    })
  const first = await source('first'),
    second = await source('second')
  async function send(path: string, body: unknown, expected = 200, id = first.id) {
    const res = await fetch(server.url + '/api/projects/' + project.id + '/sources/' + id + '/query' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = (await res.json()) as {
      transactionId: string
      statement: number
      sql: string
      rows: unknown[]
      results: { rows: Record<string, unknown>[]; total: number; pageId: string }[]
    }
    assert.equal(res.status, expected, JSON.stringify(data))
    return data
  }
  await send('/admin', { action: 'sessions' }, 403)
  await send('', {
    query:
      "CREATE TABLE t(id integer primary key, v text); CREATE INDEX t_v ON t(v); INSERT INTO t VALUES (1,'a;''b'), (2,NULL)",
  })
  // Authorization and feature checks must happen before connecting to an external server.
  const pg = await server.metaStore.createDataSource({
    projectId: project.id,
    name: 'Disabled tools',
    type: 'postgres',
    config: { host: '127.0.0.1', port: 1, user: 'test', password: 'test', database: 'test' },
  })
  await send('/admin', { action: 'users' }, 403, pg.id)
  const { transactionId } = await send('/transaction', { action: 'begin' })
  const control = (action: string) => send('/transaction', { transactionId, action, name: 'sq_1' })
  await send('', { query: 'delete from t', transactionId }, 400, second.id)
  await send('', { query: 'drop table t', transactionId }, 400)
  await control('savepoint')
  await send('', { query: 'delete from t', transactionId })
  const count = async (id?: string) =>
    (await send('', { query: 'SELECT count(*) AS n FROM t', transactionId: id })).results[0].rows[0].n
  assert.equal(await count(), 2)
  assert.equal(await count(transactionId), 0)
  const error = await send('', { query: 'SELECT 1;SELECT missing FROM t', transactionId }, 400)
  assert.equal(error.statement, 1)
  await send('/transaction', { action: 'commit', transactionId }, 400)
  await control('revert')
  assert.equal(await count(transactionId), 2)
  await send('', { query: 'INSERT INTO t VALUES (3,1)', transactionId })
  await control('commit')
  await send('', { query: 'SELECT 1', transactionId }, 400)
  assert.equal(await count(), 3)
  const other = await send('/transaction', { action: 'begin' })
  await send('', { query: 'DELETE FROM t', ...other })
  await send('/transaction', { action: 'rollback', ...other })
  assert.equal(await count(), 3)
  const { sql } = await send('/backup', { mode: 'both', tables: ['t'] })
  await send('/backup', { mode: 'both', tables: ['unknown'] }, 400)
  await send('', { query: sql }, 200, second.id)
  const select = { query: 'select * from t order by id' }
  assert.deepEqual((await send('', select)).results, (await send('', select, 200, second.id)).results)
  const { results } = await send('', { query: 'DELETE FROM t RETURNING id', pageSize: 1 })
  assert.equal(results[0].total, 3)
  const body = { pageId: results[0].pageId, page: 2, pageSize: 1 }
  await send('/page', body, 400, second.id)
  await send('/page', { ...body, pageSize: 0 }, 400)
  assert.equal((await send('/page', body)).rows.length, 1)
  assert.equal(await count(), 0)
})

test('DuckDB HTTP reports committed writes, paginates exact BIGINTs and rejects keyless edits', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'sq-duckdb-'))
  const server = await startBackendServer(
    {},
    { STARQUERY_MODE: 'local', PORT: '0', STARQUERY_META_DRIVER: 'sqlite', STARQUERY_META_SQLITE_PATH: ':memory:' },
  )
  t.after(async () => {
    await server.close()
    await rm(dir, { recursive: true, force: true })
  })
  const [project] = await server.metaStore.listProjects()
  const source = await server.metaStore.createDataSource({
    projectId: project.id,
    name: 'DuckDB',
    type: 'duckdb',
    config: { filePath: join(dir, 'test.duckdb') },
  })
  const base = `${server.url}/api/projects/${project.id}/sources/${source.id}`
  async function post(path: string, body: unknown, status = 200) {
    const response = await fetch(base + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await response.json() as {
      results: { type: string; result: { affectedRows: number }; rows: unknown[]; pageId: string }[]
      rows: unknown[]
    }
    assert.equal(response.status, status, JSON.stringify(data))
    return data
  }
  const query = async (query: string, pageSize?: number) => (await post('/query', { query, pageSize })).results[0]
  await query('CREATE TABLE t(id BIGINT)')
  const insert = await query('INSERT INTO t VALUES (9007199254740993)', 50)
  assert.equal(insert.type, 'RESULT')
  assert.equal(insert.result.affectedRows, 1)
  assert.deepEqual((await query('SELECT COUNT(*) AS n FROM t')).rows, [{ n: '1' }])
  await post('/tables/t/save', { deletedRows: [{ id: '9007199254740993' }] }, 409)
  const grid = await fetch(base + '/tables/t/rows?page=1&pageSize=10')
  assert.equal(grid.status, 200)
  assert.deepEqual((await grid.json() as { rows: unknown[] }).rows, [{ id: '9007199254740993' }])
  const first = await query('SELECT id FROM t UNION ALL SELECT 1 ORDER BY id', 1)
  assert.deepEqual(first.rows, [{ id: '1' }])
  const second = await post('/query/page', { pageId: first.pageId, page: 2, pageSize: 1 })
  assert.deepEqual(second.rows, [{ id: '9007199254740993' }])
})
