import test from 'node:test'
import assert from 'node:assert/strict'
import { joinResults, dayOf, coordinates, suggestJoin } from '../src/components/analysis/views.ts'
import { copyContent, detectPasteFormat } from '../src/services/data-export.ts'
import { binaryBytes, binaryType, encode64, hexDump } from '../src/services/binary.ts'
import { createLink, parseLink } from '../src/services/links.ts'
import { fakeRows } from '../src/components/table/fake-rows.ts'
import { remaining } from '../src/datasources/redis/ttl.ts'
import { columnRelations, resolveRelation } from '../src/components/table/column-settings.ts'

test('Join tabs uses foreign keys, qualifies collisions, preserves duplicate pairs and excludes nulls', () => {
  const customers = {
    source: 'db',
    name: 'A',
    table: 'customers',
    columns: ['id'],
    rows: [{ id: 1 }, { id: null }, { id: '1' }],
    links: [
      {
        table: 'orders',
        columns: ['customer_id'],
        referencedTable: 'customers',
        referencedColumns: ['id'],
      },
    ],
  }
  const orders = {
    source: 'db',
    name: 'B',
    table: 'orders',
    columns: ['id', 'customer_id'],
    rows: [
      { id: 55, customer_id: 1 },
      { id: 56, customer_id: 1 },
      { id: 57, customer_id: null },
    ],
  }
  assert.deepEqual(suggestJoin(customers, orders), ['id', 'customer_id'])
  assert.deepEqual(suggestJoin(orders, customers), ['customer_id', 'id'])
  const join = (mode) => joinResults(customers, orders, 'id', 'customer_id', mode).rows
  assert.deepEqual(
    join('Inner').map((r) => [r['left.id'], r['right.id']]),
    [
      [1, 55],
      [1, 56],
    ],
  )
  assert.equal(join('Left').length, 4)
  assert.equal(join('Right').length, 3)
  assert.equal(join('Full').length, 5)
  const many = { ...customers, rows: Array(101).fill({ id: 1 }) }
  assert.throws(() => joinResults(many, many, 'id', 'id', 'Full'), /exceeds/)
})
test('date and coordinate columns skip missing and invalid values, including non-leap days', () => {
  assert.equal(dayOf('2024-02-29 12:00:00'), '2024-02-29')
  assert.equal(dayOf('2023-02-29'), undefined)
  assert.equal(dayOf(1704067200), '2024-01-01')
  assert.deepEqual(coordinates('0', -180), [0, -180])
  for (const v of [null, ' ', undefined, 91, NaN]) assert.equal(coordinates(v, 0), undefined)
})
test('binary inspector decodes data URIs, PostgreSQL, Buffer, SQLite and Mongo payloads', () => {
  for (const data of [
    'SGVsbG8',
    'data:text/plain;base64,SGVsbG8=',
    String.raw`\x48656c6c6f`,
    { type: 'Buffer', data: [72, 101, 108, 108, 111] },
    { 0: 72, 1: 101, 2: 108, 3: 108, 4: 111 },
    { $binary: { base64: 'SGVsbG8=' } },
  ]) {
    const bytes = binaryBytes(data)
    assert.equal(encode64(bytes), 'SGVsbG8=')
    assert.match(hexDump(bytes), /48 65 6c 6c 6f +Hello/)
  }
  assert.equal(binaryType(binaryBytes('JVBERi0=')), 'application/pdf')
  assert.equal(binaryType(binaryBytes('iVBORw0KGgo=')), 'image/png')
  assert.equal(binaryBytes([0, 256]), undefined)
  assert.equal(binaryBytes('https://invalid'), undefined)
})
test('Smart Clipboard preserves nested values, escaping and non-ASCII text', () => {
  const input = { columns: ['data'], rows: [{ data: { msg: '$name', x: [true, null] } }] }
  assert.match(copyContent('TypeScript', input), /as const;/)
  assert.match(copyContent('Kotlin', input), /\\\$name/)
  assert.match(copyContent('Python', input), /True, None/)
  assert.equal(
    copyContent('Base64', { ...input, rows: [{ data: 'Bär' }] }),
    Buffer.from('Bär').toString('base64'),
  )
  assert.throws(() => copyContent('Base64', { ...input, rows: [] }))
})
test('StarQuery links safely round-trip composite keys and reject unrecognized paths, parameters and credentials', () => {
  const target = {
    project: 'p',
    source: 's',
    kind: 'table',
    name: 'Weiß & Co',
    keys: [
      ['id', 4],
      ['slug', '?a=b#c'],
    ],
  }
  const url = createLink(target)
  assert.deepEqual(parseLink(url), target)
  for (const invalid of [
    url + '&sql=DELETE',
    url + '&source=x',
    url.replace('open/', 'me@open/'),
    url.replace('table', 'query'),
    url.replace('starquery:', 'https:'),
  ])
    assert.throws(() => parseLink(invalid))
  const resource = { project: 'p', source: 's', kind: 'resource', name: 'files/a b/%?#' }
  assert.deepEqual(parseLink(createLink(resource)), resource)
})
test('a single user ID resolves multiple local resources while honoring masking', () => {
  const setting = {
    field: 'id',
    relation: { sourceType: 'redis', sourceId: 'r', target: 'user:{{value}}' },
    additional: [{ sourceType: 's3', sourceId: 's', target: 'photos/{{value}}.jpg' }],
  }
  const links = columnRelations(setting)
  assert.deepEqual(
    links.map((l) => resolveRelation(l, 'id', { id: 4 }, () => false).path),
    ['user:4', 'photos/4.jpg'],
  )
  assert.ok(links.every((l) => !resolveRelation(l, 'id', { id: 4 }, () => true)))
})
test('fake rows respect enum, defaulted, generated, masked and immutable fields', () => {
  const fields = [
    { field: 'id', autoIncrement: true },
    { field: 'status', enumValues: ['open', 'closed'] },
    { field: 'email' },
    { field: 'code', readOnly: true },
    { field: 'a', defaultValue: 0 },
    { field: 'hidden' },
    { field: 'n', type: 'integer', primaryKey: true },
  ]
  const rows = fakeRows(fields, 2, [{ n: 12 }], (f) => f === 'hidden')
  assert.deepEqual(Object.keys(rows[0]), ['status', 'email', 'n'])
  assert.equal(rows[1].n, 14)
  assert.equal(rows[1].status, 'closed')
  assert.match(rows[1].email, /@example.com$/)
  assert.throws(() => fakeRows(fields, 501, [], () => false))
})
test('Redis countdown is elapsed-time based with separate missing and persistent states', () => {
  assert.equal(remaining(3601000, 0), '1:00:01')
  assert.equal(remaining(61000, 1000), '01:00')
  assert.equal(remaining(61000, 60750), '1 s')
  assert.equal(remaining(61000, 61000), 'Expired')
  assert.equal(remaining(-1, 500), 'Persistent')
  assert.equal(remaining(-2, 500), 'Expired')
  assert.equal(remaining(null, 0), '—')
})

test('Smart Clipboard recognizes JSON objects and delimited data without splitting quoted fields', () => {
  assert.equal(detectPasteFormat(' {"id": 3}'), 'JSON')
  assert.equal(detectPasteFormat('[\n {"id": 2}]'), 'JSON')
  assert.equal(detectPasteFormat('"last, first";city\nA;Berlin'), 'CSV (semicolon)')
  assert.equal(detectPasteFormat('id,city\n4,Leipzig'), 'CSV')
  assert.equal(detectPasteFormat('last, first\tcity\nA\tBerlin'), 'TSV')
  assert.equal(detectPasteFormat('{"key":42}\tdata', 'sheet.tsv'), 'TSV')
})
