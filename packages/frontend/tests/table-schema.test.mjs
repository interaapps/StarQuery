import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  createDefaultTableSchema,
  createIndexDraft,
  createKeyDraft,
  createVirtualColumnDraft,
  createVirtualForeignKeyDraft,
} from '../src/types/table-schema.ts'
import {
  renameColumn,
  schemaIssue,
  syncPrimaryKey,
  togglePrimaryKey,
} from '../src/datasources/shared-sql/schema/designer.ts'

test('the column checkboxes and key editor share one ordered primary key', () => {
  const schema = createDefaultTableSchema()
  const [id, name] = schema.columns
  name.nullable = true
  togglePrimaryKey(schema, name, false)
  assert.equal(schema.keys.length, 1)
  assert.equal(schema.keys[0].columns, 'id, name')
  assert.equal(name.nullable, false)
  schema.keys[0].columns = 'name'
  syncPrimaryKey(schema, false)
  assert.equal(id.primaryKey, false)
  assert.equal(name.primaryKey, true)
  togglePrimaryKey(schema, name, false)
  assert.deepEqual(schema.keys, [])
  togglePrimaryKey(schema, id, false)
  assert.equal(schema.keys[0].type, 'primary')
  assert.equal(schema.keys[0].columns, 'id')
})

test('SQLite auto increment is cleared when switching to a composite key', () => {
  const schema = createDefaultTableSchema()
  schema.columns[0].type = 'INTEGER'
  togglePrimaryKey(schema, schema.columns[1], true)
  assert.equal(schema.columns[0].autoIncrement, false)
  assert.equal(schemaIssue(schema, 'sqlite'), undefined)
})

test('renaming through an empty or duplicate value preserves local references and their order', () => {
  const schema = createDefaultTableSchema()
  schema.name = 'orders'
  schema.indexes.push(createIndexDraft({ name: 'idx', columns: 'name, id' }))
  schema.virtualForeignKeys.push(
    createVirtualForeignKeyDraft({
      name: 'owner',
      columns: 'id',
      referencedTable: 'users',
      referencedColumns: 'id',
    }),
    createVirtualForeignKeyDraft({
      name: 'parent',
      columns: 'id',
      referencedTable: 'orders',
      referencedColumns: 'id',
      displayColumns: 'id, name',
    }),
  )
  const column = schema.columns[0]
  renameColumn(schema, column, '')
  assert.equal(schemaIssue(schema, 'postgres').section, 'columns')
  renameColumn(schema, column, 'name')
  assert.match(schemaIssue(schema, 'postgres').message, /Duplicate/)
  renameColumn(schema, column, 'order_id')
  assert.equal(schema.keys[0].columns, 'order_id')
  assert.equal(schema.indexes[0].columns, 'name, order_id')
  assert.equal(schema.virtualForeignKeys[0].columns, 'order_id')
  assert.equal(schema.virtualForeignKeys[0].referencedColumns, 'id')
  assert.equal(schema.virtualForeignKeys[1].referencedColumns, 'order_id')
  assert.equal(schema.virtualForeignKeys[1].displayColumns, 'order_id, name')
  assert.equal(schemaIssue(schema, 'postgres'), undefined)
})

test('invalid relations point to the entry and field that need attention', () => {
  const schema = createDefaultTableSchema()
  const relation = createVirtualForeignKeyDraft({ name: 'customer', columns: 'id, name' })
  schema.virtualForeignKeys.push(relation)
  const issue = () => schemaIssue(schema, 'mysql')
  assert.equal(issue().section, 'virtualForeignKeys')
  assert.equal(issue().id, relation.id)
  assert.equal(issue().field, 'referencedTable')
  relation.referencedTable = 'customers'
  relation.referencedColumns = 'id'
  assert.equal(issue().field, 'referencedColumns')
  relation.referencedColumns = 'id, name'
  assert.equal(issue(), undefined)
  schema.columns.pop()
  assert.equal(issue().field, 'columns')
})

test('duplicate primary keys and duplicate generated column names prevent saving', () => {
  const schema = createDefaultTableSchema()
  schema.keys.push(createKeyDraft({ type: 'primary', name: 'other', columns: 'name' }))
  assert.equal(schemaIssue(schema, 'postgres').section, 'keys')
  schema.keys.pop()
  schema.virtualColumns.push(createVirtualColumnDraft({ name: 'id', expression: '1' }))
  assert.equal(schemaIssue(schema, 'postgres').section, 'virtualColumns')
})

test('auto-increment columns in a MySQL draft must lead a key or an index', () => {
  const schema = createDefaultTableSchema()
  togglePrimaryKey(schema, schema.columns[0], false)
  assert.equal(schemaIssue(schema, 'mysql').field, 'autoIncrement')
  schema.indexes.push(createIndexDraft({ name: 'idx', columns: 'id, name' }))
  assert.equal(schemaIssue(schema, 'mysql'), undefined)
})
