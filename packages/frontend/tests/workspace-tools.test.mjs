import test from 'node:test'
import assert from 'node:assert/strict'
import { copyContent, parseSpreadsheet } from '../src/services/data-export.ts'
import { generate, targets } from '../src/components/analysis/codegen.ts'

test('Excel paste respects cells spanning lines, escaped quotes, empty cells and CRLF', () => {
  assert.deepEqual(parseSpreadsheet('name\tmessage\textra\r\nLee\t"hello\r\n""all""\t!"\t\r\n'), [
    ['name', 'message', 'extra'],
    ['Lee', 'hello\r\n"all"\t!', ''],
  ])
  assert.throws(() => parseSpreadsheet('a\tb\nc'))
  assert.throws(() => parseSpreadsheet('"a'))
})
test('clipboard formats quote identifiers and values and preserve SQL NULL semantics', () => {
  const data = {
    fileBaseName: 'test',
    columns: ['my"id'],
    rows: [{ 'my"id': "a'|<b>" }, { 'my"id': null }],
  }
  assert.equal(copyContent('WHERE IN', data), `WHERE ("my""id" IN ('a''|<b>') OR "my""id" IS NULL)`)
  assert.match(copyContent('SQL', data), /INSERT INTO "test"/)
  assert.match(copyContent('Markdown', data), /\\\|/)
  assert.match(copyContent('HTML', data), /&lt;b&gt;/)
  assert.deepEqual(JSON.parse(copyContent('JSON', data)), data.rows)
  assert.throws(() => copyContent('WHERE IN', { ...data, columns: ['x', 'y'] }))
})
test('generators preserve keys, nullability and projected values', () => {
  const data = { name: 'orders', columns: ['id', 'customer_id', 'in stock'], rows: [] }
  const cols = data.columns.map((field, i) => ({
    name: field,
    field,
    type: i === 2 ? 'boolean' : 'integer',
    nullable: !!i,
    primaryKey: !i,
  }))
  const links = [
    {
      name: 'fk',
      table: 'orders',
      columns: ['customer_id'],
      referencedTable: 'customers',
      referencedColumns: ['id'],
    },
  ]
  const code = targets.map((t) => generate(data, t, data.name, cols, links))
  assert.equal(new Set(code).size, 8)
  for (const text of code) {
    assert.match(text, /customers/)
    assert.doesNotMatch(text, /undefined/)
  }
  assert.match(code[0], /"in stock": boolean \| null/)
  assert.match(code[1], /boolean\(\).nullable/)
  assert.match(code[2], /foreignColumns: \[Customers.id\]/)
  assert.match(code[3], /@relation\(fields: \[customer_id\]/)
  assert.match(code[4], /customer_id: Int\?/)
  assert.match(code[5], /@Id/)
  assert.match(code[6], /CustomerId \*int/)
  assert.match(code[7], /Field\(alias="in stock"\)/)
  assert.match(
    generate({ ...data, columns: ['price'], rows: [{ price: 2.5 }] }, targets[0], 'prices'),
    /"price": number/,
  )
})
