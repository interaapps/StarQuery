import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compare, numeric } from '../src/components/analysis/result-data.ts'
import { normalizeWhereClause } from '../src/datasources/shared-sql/fragments.ts'
import { lookupLiteral, browseSchema } from '../src/datasources/shared-sql/lookup-literal.ts'

function snapshot(rows) {
  return { name: 'Test', columns: ['id', 'amount', 'data'], rows }
}

test('keyed comparison handles reordering, additions, removals and changed cells', () => {
  const a = snapshot([{ id: 1, amount: 0 }, { id: 2, amount: 15 }, { id: 3 }])
  const b = snapshot([{ id: 2, amount: 15 }, { id: 4 }, { id: 1, amount: null }])
  const diff = compare(a, b, 'id')
  assert.deepEqual([diff.added, diff.removed, diff.changed], [1, 1, 1])
  assert.deepEqual(diff.differences[0].fields, ['amount'])
  assert.equal(diff.differences[0].before.amount, 0)
})
test('keyed comparison distinguishes types and rejects duplicate or absent keys', () => {
  const rows = snapshot([{ id: 1 }, { id: '1' }])
  assert.equal(compare(rows, rows, 'id').differences.length, 0)
  assert.throws(() => compare(rows, snapshot([{ id: 1 }, { id: 1 }]), 'id'), /Duplicate/)
  assert.throws(() => compare(snapshot([{ id: null }]), rows, 'id'), /non-null/)
  assert.equal(compare(snapshot([{ id: 1 }]), snapshot([{ id: 2 }]), '').changed, 1)
})
test('nested property order is immaterial, but array order and missing fields matter', () => {
  const a = snapshot([{ id: 1, data: { b: 1, a: [1, 2] } }])
  const b = snapshot([{ id: 1, data: { a: [1, 2], b: 1 } }])
  assert.equal(compare(a, b, 'id').changed, 0)
  b.rows[0].data.a.reverse()
  assert.equal(compare(a, b, 'id').changed, 1)
  assert.equal(compare(snapshot([{ id: 1 }]), snapshot([{ id: 1, data: null }]), 'id').changed, 1)
})
test('numeric conversion keeps zero and never charts blanks as zero', () => {
  assert.equal(numeric('0'), 0)
  assert.equal(numeric('-5.4e2'), -540)
  for (const value of [false, null, undefined, '', ' ', 'abc', Infinity, '1e400'])
    assert.equal(numeric(value), null)
})
test('lookup values preserve quotes and refuse unsupported SQL fragments', () => {
  assert.equal(lookupLiteral("O'Neil", 'postgres'), "'O''Neil'")
  assert.equal(lookupLiteral(false, 'postgres'), 'FALSE')
  assert.equal(lookupLiteral(0, 'mysql'), '0')
  for (const v of [null, NaN, {}, Infinity, 'a\\b']) assert.throws(() => lookupLiteral(v, 'sqlite'))
  for (const v of ['a;b', 'a--b', '/*', '\0'])
    assert.throws(() => normalizeWhereClause('id = ' + lookupLiteral(v, 'sqlite')))
})

test('table and relation lookups select the schema configured for the server adapter', () => {
  assert.equal(browseSchema('postgres', ' reporting '), 'reporting')
  assert.equal(browseSchema('postgres', undefined), 'public')
  assert.equal(browseSchema('cockroachdb', ''), 'public')
  assert.equal(browseSchema('mssql', ''), 'dbo')
  assert.equal(browseSchema('mysql', 'other'), undefined)
})
