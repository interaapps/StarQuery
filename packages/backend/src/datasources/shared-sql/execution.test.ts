import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { RunningQuery, bindStatements } from './execution.ts'
import { SqliteAdapter } from '../../adapters/database/sql/sqlite-adapter/SqliteAdapter.ts'
import { validPreview } from '../mongodb/routes.ts'

test('parameters skip quotes, dollar bodies, nested comments, casts and reset at statement boundaries', () => {
  const query = "select :id::int, ':skip;''x', $$:skip;$$, :id /* :a /* :b */ */; -- :c\nselect :value"
  const batch = bindStatements(query, 'postgres', { id: 12, value: null })
  assert.equal(batch.length, 2)
  assert.match(batch[0].sql, /\$1::int/)
  assert.deepEqual(batch[0].params, [12, 12])
  assert.equal(batch[1].sql, '-- :c\nselect $1')
  assert.deepEqual(batch[1].params, [null])
  assert.throws(() => bindStatements('select :missing', 'sqlite', {}))
  assert.throws(() => bindStatements('select :constructor', 'sqlite', {}))
  assert.equal(bindStatements('select :a,:b', 'mssql', { a: 1, b: 2 })[0].sql, 'select @p1,@p2')
})
test('SQLite binds hostile input as data and isolates cancellation from the next batch', async () => {
  const db = new SqliteAdapter({ filePath: ':memory:' })
  const value = "x'; DELETE FROM t;--"
  const run = () =>
    new RunningQuery().run(
      db,
      bindStatements('create table t(v);insert into t values (:value);select v from t', 'sqlite', { value }),
    )
  const job = new RunningQuery()
  const pending = job.run(
    db,
    bindStatements(
      'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<100000000) SELECT sum(i) FROM n',
      'sqlite',
    ),
  )
  await delay(120)
  await Promise.all([job.cancel(), job.cancel()])
  await assert.rejects(pending, /stopped/)
  const result = (await run())[2]
  assert.equal(result.type, 'SELECT')
  if (result.type === 'SELECT') assert.equal(result.rows[0].v, value)
})
test('aggregation previews reject nested writes and server-side functions', () => {
  assert.equal(validPreview([{ $match: { active: true } }, { $limit: 5 }]), true)
  for (const stage of [
    { $out: 'data' },
    { $lookup: { pipeline: [{ $merge: 'data' }] } },
    { $match: { $where: 'code' } },
    { $group: {}, $limit: 5 },
  ])
    assert.equal(validPreview([stage]), false)
})
