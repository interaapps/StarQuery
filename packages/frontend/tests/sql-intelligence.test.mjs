import test from 'node:test'
import assert from 'node:assert/strict'
import {
  currentStatement,
  analyze,
  joinOptions,
  diagnosticRange,
} from '../src/datasources/shared-sql/intelligence.ts'
import { parseSql } from '../../types/sql.mts'
import { parseSpreadsheet } from '../src/services/data-export.ts'

test('current statement respects comments, literal semicolons and dialect-specific bodies', () => {
  const sql = "  select ';';\n -- test;\n select $$ ; $$; -- after"
  const chunks = parseSql(sql, 'postgres')
  assert.equal(chunks.length, 2)
  for (const s of chunks) assert.equal(sql.slice(s.from, s.to), s.original)
  assert.equal(currentStatement(sql, sql.indexOf(';'), 'postgres').original, "select ';'")
  assert.equal(currentStatement(sql, sql.length, 'postgres').from, sql.indexOf('-- test'))
  assert.equal(currentStatement(' -- empty', 1, 'sqlite'), undefined)
})
test('columns from aliases, CTEs and derived tables', () => {
  const tables = [{ name: 'orders', columns: [{ name: 'id' }, { name: 'amount' }] }]
  assert.deepEqual(analyze('select o.id from orders as o where o.id=1', tables).columns('o'), [
    'id',
    'amount',
  ])
  assert.deepEqual(
    analyze(
      'WITH t AS (SELECT id, SUM(amount) AS n FROM orders GROUP BY id) SELECT t.n FROM t',
      tables,
    ).columns('t'),
    ['id', 'n'],
  )
  assert.deepEqual(analyze('select d.* from (select * from orders) d', tables).columns('d'), [
    'id',
    'amount',
  ])
})
test('composite JOIN completions in both directions honor aliases and ON', () => {
  const links = [
    {
      table: 'orders',
      columns: ['tenant', 'customer_id'],
      referencedTable: 'customers',
      referencedColumns: ['tenant', 'id'],
    },
  ]
  const suggest = (sql) => joinOptions(sql, links, (s) => s)
  assert.deepEqual(suggest('SELECT * FROM orders o JOIN '), [
    'customers ON o.tenant = customers.tenant AND o.customer_id = customers.id',
  ])
  assert.deepEqual(suggest('SELECT * FROM customers c JOIN orders AS o ON '), [
    'c.tenant = o.tenant AND c.id = o.customer_id',
  ])
  assert.deepEqual(suggest('SELECT * FROM orders JOIN other ON '), [])
})
test('diagnostics map code points, selected fragments and SQLite tokens', () => {
  const sql = "select '🐶', bad"
  const doc = 'test; ' + sql
  assert.equal(diagnosticRange(doc, 6, sql, { position: 13 }, 'bad').from, doc.indexOf('bad'))
  assert.equal(diagnosticRange(doc, 6, sql, {}, 'no such column: bad').from, doc.indexOf('bad'))
})
test('CSV accepts multiline cells, quoted delimiters and escaped quotes', () => {
  assert.deepEqual(parseSpreadsheet('a,b\r\n"one,\ntwo","three""!"\r\n', ','), [
    ['a', 'b'],
    ['one,\ntwo', 'three"!'],
  ])
  assert.throws(() => parseSpreadsheet('a,b\n1,2,3', ','))
})
