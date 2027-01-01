import type { AxiosInstance } from 'axios'
import type { DataSourceRecord } from '@/types/workspace'
import type { SQLExecutionResult } from '@/types/sql'
import type { VirtualForeignKeyConfig } from '@/types/table-schema'
import { quoteSqlIdentifier } from './dialect'
import { browseSchema, lookupLiteral } from './lookup-literal'
import { normalizeWhereClause } from './fragments'

export type Relation = VirtualForeignKeyConfig & { table: string }
const mysql = `SELECT TABLE_NAME AS child_table, CONSTRAINT_NAME AS fk_name, COLUMN_NAME AS child_field,
  REFERENCED_TABLE_NAME AS parent_table, REFERENCED_COLUMN_NAME AS parent_field
  FROM information_schema.KEY_COLUMN_USAGE
  WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_SCHEMA = DATABASE()
  ORDER BY TABLE_NAME, CONSTRAINT_NAME, ORDINAL_POSITION`
const postgres = `SELECT c.relname AS child_table, fk.conname AS fk_name, a.attname AS child_field,
  p.relname AS parent_table, b.attname AS parent_field
  FROM pg_constraint fk JOIN pg_class c ON c.oid=fk.conrelid JOIN pg_class p ON p.oid=fk.confrelid
  JOIN pg_namespace n ON n.oid=c.relnamespace
  CROSS JOIN LATERAL generate_subscripts(fk.conkey,1) AS i
  JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=fk.conkey[i]
  JOIN pg_attribute b ON b.attrelid=p.oid AND b.attnum=fk.confkey[i]
  WHERE fk.contype='f' AND n.nspname=:schema AND p.relnamespace=c.relnamespace
  ORDER BY c.relname, fk.conname, i`
const catalogs: Partial<Record<DataSourceRecord['type'], string>> = {
  mysql,
  mariadb: mysql,
  postgres,
  cockroachdb: postgres,
  sqlite: `SELECT t.name AS child_table, f.id AS fk_name, f."from" AS child_field, f."table" AS parent_table,
    COALESCE(f."to",(SELECT name FROM pragma_table_info(f."table") WHERE pk=f.seq+1)) AS parent_field
    FROM sqlite_master t JOIN pragma_foreign_key_list(t.name) f WHERE t.type='table'
    ORDER BY t.name,f.id,f.seq`,
  mssql: `SELECT OBJECT_NAME(parent_object_id) AS child_table, constraint_object_id AS fk_name,
    COL_NAME(parent_object_id,parent_column_id) AS child_field, OBJECT_NAME(referenced_object_id) AS parent_table,
    COL_NAME(referenced_object_id,referenced_column_id) AS parent_field FROM sys.foreign_key_columns
    WHERE OBJECT_SCHEMA_NAME(parent_object_id)=:schema AND OBJECT_SCHEMA_NAME(referenced_object_id)=:schema
    ORDER BY constraint_object_id,constraint_column_id`,
  oracle: `SELECT a.table_name AS "child_table", a.constraint_name AS "fk_name", a.column_name AS "child_field",
    b.table_name AS "parent_table", b.column_name AS "parent_field"
    FROM user_constraints c JOIN user_cons_columns a ON a.constraint_name=c.constraint_name
    JOIN user_cons_columns b ON b.constraint_name=c.r_constraint_name AND b.position=a.position
    WHERE c.constraint_type='R' AND c.r_owner=USER ORDER BY a.constraint_name,a.position`,
}
export async function loadRelations(
  client: AxiosInstance,
  source: DataSourceRecord,
  allowQuery: boolean,
  signal?: AbortSignal,
) {
  const virtual = source.config.virtualForeignKeys as
    | Record<string, VirtualForeignKeyConfig[]>
    | undefined
  const links: Relation[] = Object.entries(virtual ?? {}).flatMap(([table, entries]) =>
    Array.isArray(entries)
      ? entries
          .filter(
            (entry) =>
              Array.isArray(entry?.columns) &&
              Array.isArray(entry.referencedColumns) &&
              typeof entry.referencedTable === 'string',
          )
          .map((entry) => ({ ...entry, table }))
      : [],
  )
  const catalog = catalogs[source.type]
  if (!allowQuery || !catalog)
    return { links, notice: 'Only configured relationships are available.' }
  try {
    const schema = browseSchema(source.type, source.config.schema)
    const query = schema
      ? catalog.replace(/:schema/g, () => lookupLiteral(schema, source.type))
      : catalog
    const { data } = await client.post<{ results: SQLExecutionResult[] }>(
      `/api/projects/${source.projectId}/sources/${source.id}/query`,
      { query },
      { signal },
    )
    const result = data.results[0]
    if (result?.type !== 'SELECT') throw new Error()
    const keys = new Map<string, Relation>()
    for (const row of result.rows) {
      const table = String(row.child_table)
      const name = String(row.fk_name)
      const key = JSON.stringify([table, name])
      const link: Relation = keys.get(key) ?? {
        table,
        name,
        columns: [],
        referencedTable: String(row.parent_table),
        referencedColumns: [],
      }
      link.columns.push(String(row.child_field))
      link.referencedColumns.push(String(row.parent_field))
      keys.set(key, link)
    }
    links.push(...keys.values())
    return { links, notice: '' }
  } catch {
    return { links, notice: 'Database relationships could not be loaded.' }
  }
}

export function lookupFilter(type: DataSourceRecord['type'], fields: string[], values: unknown[]) {
  if (!fields.length || fields.length !== values.length) throw new Error('Incomplete relationship')
  const clause = fields
    .map((field, i) => {
      return quoteSqlIdentifier(field, type) + ' = ' + lookupLiteral(values[i], type)
    })
    .join(' AND ')
  return normalizeWhereClause(clause)!
}
