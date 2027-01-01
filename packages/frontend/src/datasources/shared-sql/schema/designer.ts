import {
  createKeyDraft,
  parseColumns,
  type TableColumnDraft,
  type TableSchemaDraft,
  type TableSchemaSectionId,
  type TableVirtualColumnDraft,
} from '../../../types/table-schema.ts'
import type { DataSourceType } from '@/types/sql'

const commonTypes = [
  'INT',
  'BIGINT',
  'VARCHAR(255)',
  'TEXT',
  'BOOLEAN',
  'DATE',
  'TIMESTAMP',
  'DECIMAL(10,2)',
]

export function columnTypes(type: DataSourceType) {
  switch (type) {
    case 'sqlite':
      return ['INTEGER', 'TEXT', 'REAL', 'BLOB', 'NUMERIC']
    case 'postgres':
    case 'cockroachdb':
      return [...commonTypes, 'UUID', 'JSONB', 'TIMESTAMPTZ', 'DOUBLE PRECISION', 'BYTEA']
    case 'mysql':
    case 'mariadb':
      return [...commonTypes, 'INT UNSIGNED', 'TINYINT', 'DATETIME', 'JSON', 'DOUBLE', 'BLOB']
    case 'mssql':
      return [
        'INT',
        'BIGINT',
        'BIT',
        'VARCHAR(255)',
        'NVARCHAR(255)',
        'DATE',
        'DATETIME2',
        'DECIMAL(10,2)',
        'UNIQUEIDENTIFIER',
      ]
    case 'oracle':
      return ['NUMBER', 'VARCHAR2(255)', 'CHAR(1)', 'DATE', 'TIMESTAMP', 'CLOB', 'BLOB']
    case 'clickhouse':
      return [
        'UInt64',
        'UInt32',
        'Int64',
        'Int32',
        'Float64',
        'String',
        'Bool',
        'Date',
        'DateTime',
        'UUID',
      ]
    default:
      return commonTypes
  }
}

export function syncPrimaryKey(schema: TableSchemaDraft, sqlite: boolean) {
  const primary = schema.keys.find((key) => key.type === 'primary')
  const names = parseColumns(primary?.columns ?? '')
  for (const column of schema.columns) {
    column.primaryKey = names.includes(column.referenceName ?? column.name.trim())
    if (column.primaryKey) column.nullable = false
    if (sqlite && (!column.primaryKey || names.length > 1)) column.autoIncrement = false
  }
}

export function togglePrimaryKey(
  schema: TableSchemaDraft,
  column: TableColumnDraft,
  sqlite: boolean,
) {
  const name = column.referenceName ?? column.name.trim()
  if (!name) return
  const key = schema.keys.find((key) => key.type === 'primary')
  if (!key) {
    schema.keys.push(createKeyDraft({ type: 'primary', name: 'pk_' + name, columns: name }))
  } else {
    const names = parseColumns(key.columns)
    key.columns = (
      names.includes(name) ? names.filter((item) => item !== name) : [...names, name]
    ).join(', ')
    if (!key.columns) schema.keys.splice(schema.keys.indexOf(key), 1)
  }
  syncPrimaryKey(schema, sqlite)
}

export function updateReferences(schema: TableSchemaDraft, renames: Map<string, string>) {
  const rename = (list: string) =>
    parseColumns(list)
      .map((name) => renames.get(name) ?? name)
      .join(', ')
  for (const entry of [
    ...schema.keys,
    ...schema.indexes,
    ...schema.foreignKeys,
    ...schema.virtualForeignKeys,
  ]) {
    entry.columns = rename(entry.columns)
    if ('referencedTable' in entry && entry.referencedTable.trim() === schema.name.trim()) {
      entry.referencedColumns = rename(entry.referencedColumns)
      if ('displayColumns' in entry) entry.displayColumns = rename(entry.displayColumns)
    }
  }
}

export function renameColumn(
  schema: TableSchemaDraft,
  column: TableColumnDraft | TableVirtualColumnDraft,
  nextName: string,
) {
  const previous = column.referenceName ?? column.name.trim()
  column.name = nextName
  const next = nextName.trim()
  // Keep the last unambiguous name while a field is empty or temporarily duplicates another.
  if (
    !next ||
    [...schema.columns, ...schema.virtualColumns].some(
      (c) => c.id !== column.id && c.name.trim() === next,
    )
  ) {
    column.referenceName = previous
    return
  }
  delete column.referenceName
  if (previous && previous !== next) updateReferences(schema, new Map([[previous, next]]))
}

export type SchemaIssue = {
  section: TableSchemaSectionId
  id: string
  message: string
  field?:
    | 'autoIncrement'
    | 'type'
    | 'expression'
    | 'columns'
    | 'referencedTable'
    | 'referencedColumns'
    | 'sql'
}

export function schemaIssue(
  schema: TableSchemaDraft,
  sourceType: DataSourceType,
): SchemaIssue | undefined {
  const columns = new Set<string>()
  const mysql = sourceType === 'mysql' || sourceType === 'mariadb'
  for (const section of ['columns', 'virtualColumns'] as const) {
    for (const column of schema[section]) {
      const name = column.name.trim()
      const at = { section, id: column.id }
      if (!name) return { ...at, message: 'Enter a column name.' }
      if (columns.has(name)) return { ...at, message: 'Duplicate column name “' + name + '”.' }
      columns.add(name)
      if (!column.type.trim())
        return { ...at, field: 'type', message: 'Choose a data type for “' + name + '”.' }
      if ('expression' in column && !column.expression.trim())
        return { ...at, field: 'expression', message: 'Enter an expression for “' + name + '”.' }
      if (
        mysql &&
        'autoIncrement' in column &&
        column.autoIncrement &&
        !column.originalName &&
        ![...schema.keys, ...schema.indexes].some((key) => parseColumns(key.columns)[0] === name)
      ) {
        return {
          ...at,
          field: 'autoIncrement',
          message: 'Auto increment requires “' + name + '” to lead a key or index.',
        }
      }
      if (
        sourceType === 'sqlite' &&
        'autoIncrement' in column &&
        !column.originalName &&
        column.autoIncrement &&
        column.type.trim().toUpperCase() !== 'INTEGER'
      ) {
        return { ...at, field: 'type', message: 'SQLite auto increment requires INTEGER.' }
      }
    }
  }

  let hasPrimary = false
  for (const section of [
    'keys',
    'indexes',
    'foreignKeys',
    'checks',
    'triggers',
    'virtualForeignKeys',
  ] as const) {
    const names = new Set<string>()
    for (const entry of schema[section]) {
      const at = { section, id: entry.id }
      const name = entry.name.trim()
      if (!name && !('type' in entry && entry.type === 'primary' && mysql)) {
        return { ...at, message: 'Enter a name for this entry.' }
      }
      if (names.has(name)) return { ...at, message: 'Duplicate name “' + name + '”.' }
      names.add(name)
      if ('type' in entry && entry.type === 'primary') {
        if (hasPrimary)
          return { ...at, field: 'type', message: 'Use one primary key with one or more columns.' }
        hasPrimary = true
      }
      if ('expression' in entry && !entry.expression.trim())
        return { ...at, field: 'expression', message: 'Enter a check expression.' }
      if ('sql' in entry && !entry.sql.trim())
        return { ...at, field: 'sql', message: 'Enter the CREATE TRIGGER statement.' }
      if (!('columns' in entry)) continue
      const local = parseColumns(entry.columns)
      // Existing SQLite indexes can have no column metadata.
      if (!local.length && !(sourceType === 'sqlite' && 'method' in entry && entry.originalName)) {
        return { ...at, field: 'columns', message: 'Select columns for “' + name + '”.' }
      }
      const missing = local.find((item) => !columns.has(item))
      if (missing)
        return {
          ...at,
          field: 'columns',
          message: '“' + name + '” refers to missing column “' + missing + '”.',
        }
      if ('referencedTable' in entry) {
        if (!entry.referencedTable.trim())
          return { ...at, field: 'referencedTable', message: 'Enter a referenced table.' }
        if (parseColumns(entry.referencedColumns).length !== local.length) {
          return {
            ...at,
            field: 'referencedColumns',
            message: 'Choose one referenced column for each local column.',
          }
        }
      }
    }
  }
}
