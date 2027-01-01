import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import type { DefaultSQLAdapter } from '../../adapters/database/sql/default-sql-adapter/DefaultSQLAdapter.ts'
import { MySQLAdapter } from '../../adapters/database/sql/mysql-adapter/MySQLAdapter.ts'
import { PostgresAdapter } from '../../adapters/database/sql/postgres-adapter/PostgresAdapter.ts'
import { requireSingleRow, TableEditConflict } from '../../adapters/database/sql/shared/table-edits.ts'
import { SqliteAdapter } from '../../adapters/database/sql/sqlite-adapter/SqliteAdapter.ts'
import { DuckDbSqlAdapter } from '../duckdb/adapter.ts'

const network = {
  host: '127.0.0.1',
  user: 'review',
  database: 'review',
  password: process.env.STARQUERY_TEST_PASSWORD ?? '',
}
const drivers: Record<string, () => DefaultSQLAdapter> = {
  sqlite: () => new SqliteAdapter({ filePath: ':memory:' }),
  duckdb: () => new DuckDbSqlAdapter({ filePath: ':memory:' }),
}
if (process.env.STARQUERY_TEST_MYSQL_PORT) {
  drivers.mysql = () =>
    new MySQLAdapter({ ...network, tls: { mode: 'require' }, port: Number(process.env.STARQUERY_TEST_MYSQL_PORT) })
}
if (process.env.STARQUERY_TEST_POSTGRES_PORT) {
  drivers.postgres = () => new PostgresAdapter({ ...network, port: Number(process.env.STARQUERY_TEST_POSTGRES_PORT) })
}

test('ambiguous and missing driver row counts are conflicts', () => {
  for (const count of [2, 0, undefined, null, -1]) assert.throws(() => requireSingleRow(count), TableEditConflict)
})

for (const [name, create] of Object.entries(drivers)) {
  test(name + ' rejects ambiguous grid edits, rolls back stale batches and keeps exact keys', async (t) => {
    const db = create()
    await db.connect()
    const table = 'grid_' + randomUUID().replaceAll('-', '')
    t.after(async () => {
      try {
        await db.execute(`DROP TABLE IF EXISTS ${table}`)
      } finally {
        await db.close()
      }
    })
    const page = () => db.getTableRows({ table, page: 1, pageSize: 10, sortBy: 'id' })
    const duplicate = { id: 1, label: 'same' }
    await db.execute(`CREATE TABLE ${table} (id INT, label VARCHAR(64))`)
    assert.equal((await db.saveTableChanges({ table, insertedRows: [duplicate, duplicate] })).inserted, 2)
    const update = (original: Record<string, unknown>) => ({ original, changes: { label: 'changed' } })
    await assert.rejects(db.saveTableChanges({ table, updatedRows: [update(duplicate)] }), TableEditConflict)
    await assert.rejects(
      db.saveTableChanges({ table, primaryKeys: ['id'], deletedRows: [duplicate] }),
      TableEditConflict,
    )
    assert.deepEqual(
      (await page()).rows.map((row) => row.label),
      ['same', 'same'],
    )
    await db.dropTable(table)

    await db.execute(`CREATE TABLE ${table} (tenant INT, id BIGINT, label VARCHAR(64), PRIMARY KEY (tenant, id))`)
    await db.saveTableChanges({ table, insertedRows: [{ tenant: 1, ...duplicate }] })
    const original = (await page()).rows[0]
    const stale = { tenant: 1, id: 9 }
    for (const row of [{ id: 1 }, { id: null, tenant: 1 }, { id: 2 ** 53, tenant: 1 }]) {
      await assert.rejects(db.saveTableChanges({ table, deletedRows: [row] }), TableEditConflict)
    }
    await assert.rejects(
      db.saveTableChanges({ table, primaryKeys: ['id'], updatedRows: [update(original)] }),
      TableEditConflict,
    )
    await assert.rejects(db.saveTableChanges({ table, updatedRows: [update(stale)] }), TableEditConflict)
    await assert.rejects(
      db.saveTableChanges({
        table,
        insertedRows: [{ tenant: 2, ...duplicate }],
        updatedRows: [update(original)],
        deletedRows: [stale],
      }),
      TableEditConflict,
    )
    assert.deepEqual((await page()).rows, [original])
    assert.equal((await db.saveTableChanges({ table, updatedRows: [update(original)] })).updated, 1)
    assert.equal((await page()).rows[0].label, 'changed')
    assert.equal((await db.saveTableChanges({ table, deletedRows: [original] })).deleted, 1)

    const ids =
      name === 'sqlite' ? ['2026-01-02 12:34:56', '2026-01-02 12:34:56.000'] : ['9007199254740992', '9007199254740993']
    if (name === 'sqlite') {
      await db.dropTable(table)
      await db.execute(`CREATE TABLE ${table} (tenant INT, id TIMESTAMP PRIMARY KEY, label VARCHAR(64))`)
    }
    await db.saveTableChanges({ table, insertedRows: ids.map((id) => ({ tenant: 1, id, label: 'old' })) })
    const { rows } = await page()
    assert.deepEqual(
      rows.map((row) => row.id),
      ids,
    )
    await db.saveTableChanges({ table, updatedRows: [update(rows[1])] })
    assert.deepEqual(
      (await page()).rows.map((row) => row.label),
      ['old', 'changed'],
    )
    await db.saveTableChanges({ table, deletedRows: [rows[1]] })
    assert.deepEqual((await page()).rows, [rows[0]])

    if (name === 'mysql') {
      await db.execute(`ALTER TABLE ${table} ENGINE=MyISAM`)
      await assert.rejects(
        db.saveTableChanges({ table, updatedRows: [update(rows[0])], deletedRows: [stale] }),
        /transactional table engine/,
      )
      assert.deepEqual((await page()).rows, [rows[0]])
    }
    if (name === 'postgres') {
      // PostgreSQL inheritance does not extend the parent's primary key to the child.
      const child = table + '_child'
      await db.execute(`CREATE TABLE ${child} () INHERITS (${table})`)
      try {
        await db.execute(`INSERT INTO ${child} SELECT * FROM ONLY ${table}`)
        await assert.rejects(db.saveTableChanges({ table, deletedRows: [rows[0]] }), TableEditConflict)
        assert.equal((await page()).total, 2)
      } finally {
        await db.dropTable(child)
      }
    }
  })
}
