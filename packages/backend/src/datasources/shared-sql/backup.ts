import type { DefaultSQLAdapter } from '../../adapters/database/sql/default-sql-adapter/DefaultSQLAdapter.ts'
import type { DataSourceRecord } from '../../meta/types.ts'
import { assertIdentifier } from '../../adapters/database/sql/shared/identifier.ts'

// Build literals in the database, before drivers can coerce decimals, dates, binary or 64-bit keys.
export async function tableBackup(db: DefaultSQLAdapter, source: DataSourceRecord, input: Record<string, unknown>) {
  const { tables, mode } = input
  const pg = source.type === 'postgres',
    sqlite = source.type === 'sqlite',
    mysql = ['mysql', 'mariadb'].includes(source.type)
  if (!pg && !sqlite && !mysql) throw new Error('Unsupported backup driver')
  if (
    !Array.isArray(tables) ||
    !tables.length ||
    tables.length > 100 ||
    new Set(tables).size !== tables.length ||
    !['both', 'schema', 'data'].includes(String(mode))
  )
    throw new Error('Choose up to 100 tables and a backup mode.')
  const schema = String(source.config.schema ?? 'public')
  const q = mysql ? String.fromCharCode(96) : '"'
  const quote = (s: string) => q + s.replaceAll(q, q + q) + q
  const definitions: string[] = [],
    inserts: string[] = [],
    after: string[] = []
  let bytes = 0
  function append(out: string[], statement: string) {
    bytes += Buffer.byteLength(statement) + 2
    if (bytes > 16 * 1024 * 1024) throw new Error('Table backup exceeds 16 MiB. Select fewer tables.')
    out.push(statement + ';')
  }
  async function rows(sql: string, params?: unknown[]) {
    const r = await db.execute(sql, params)
    if (r.type !== 'SELECT') throw new Error('Could not read table metadata')
    return r.rows
  }
  await db.execute(
    pg
      ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'
      : mysql
        ? 'START TRANSACTION WITH CONSISTENT SNAPSHOT'
        : 'BEGIN',
  )
  try {
    const existing = new Set((await db.getTables()).map((t) => t.name))
    // Create referenced MySQL tables before their children. Never disable foreign key checks.
    let ordered = tables
    if (mysql) {
      const deps = await rows(
        'SELECT TABLE_NAME AS child,REFERENCED_TABLE_NAME AS parent FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND REFERENCED_TABLE_SCHEMA=DATABASE() AND TABLE_NAME<>REFERENCED_TABLE_NAME',
      )
      const pending = new Set(tables)
      ordered = []
      while (pending.size) {
        const name = [...pending].find((t) => !deps.some((d) => d.child === t && pending.has(d.parent)))
        if (!name) throw new Error('Cyclic foreign keys require a native database backup.')
        ordered.push(name)
        pending.delete(name)
      }
    }
    for (const table of ordered) {
      if (typeof table !== 'string' || !existing.has(table)) throw new Error('Unknown table')
      assertIdentifier(table)
      const target = (pg ? quote(schema) + '.' : '') + quote(table)
      let fields: string[]
      if (sqlite) {
        const info = await rows('PRAGMA table_xinfo(' + target + ')')
        fields = info.filter((c) => !c.hidden).map((c) => String(c.name))
        if (mode !== 'data') {
          const ddl = await rows(
            "SELECT type,sql FROM sqlite_master WHERE tbl_name=? AND type IN ('table','index') AND sql IS NOT NULL",
            [table],
          )
          for (const d of ddl) append(d.type === 'table' ? definitions : after, String(d.sql))
        }
      } else if (mysql) {
        const info = await rows('SHOW COLUMNS FROM ' + target)
        fields = info.filter((c) => !/(VIRTUAL|STORED) GENERATED/i.test(String(c.Extra))).map((c) => String(c.Field))
        if (mode !== 'data') append(definitions, String((await rows('SHOW CREATE TABLE ' + target))[0]['Create Table']))
      } else {
        const info = await rows(
          'SELECT attname,attidentity,attgenerated,attnotnull,format_type(atttypid,atttypmod) AS type, pg_get_expr(d.adbin,d.adrelid) AS expr FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid=$1::regclass AND attnum>0 AND NOT attisdropped ORDER BY attnum',
          [target],
        )
        fields = info.filter((c) => !c.attgenerated).map((c) => String(c.attname))
        if (mode !== 'data') {
          const cols = info.map((c) => {
            const serial = String(c.expr).startsWith('nextval(')
            const extra = c.attgenerated
              ? ' GENERATED ALWAYS AS (' + c.expr + ') STORED'
              : c.attidentity || serial
                ? ' GENERATED ' + (c.attidentity === 'a' ? 'ALWAYS' : 'BY DEFAULT') + ' AS IDENTITY'
                : c.expr
                  ? ' DEFAULT ' + c.expr
                  : ''
            return quote(String(c.attname)) + ' ' + c.type + extra + (c.attnotnull ? ' NOT NULL' : '')
          })
          const constraints = await rows(
            "SELECT conname,contype,pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid=$1::regclass AND contype IN ('p','f','c','u','x')",
            [target],
          )
          for (const c of constraints) {
            const text = 'CONSTRAINT ' + quote(String(c.conname)) + ' ' + c.def
            if (c.contype === 'f') append(after, 'ALTER TABLE ' + target + ' ADD ' + text)
            else cols.push(text)
          }
          append(definitions, 'CREATE TABLE ' + target + ' (\n  ' + cols.join(',\n  ') + '\n)')
          const indexes = await rows(
            'SELECT indexdef FROM pg_indexes i WHERE schemaname=$1 AND tablename=$2 AND NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=$3::regclass AND c.conname=i.indexname)',
            [schema, table, target],
          )
          for (const idx of indexes) append(after, String(idx.indexdef))
          if (mode === 'both')
            for (const c of info.filter((c) => c.attidentity || String(c.expr).startsWith('nextval('))) {
              const col = String(c.attname)
              const args = [target, col].map((s) => "'" + s.replaceAll("'", "''") + "'").join(',')
              append(
                after,
                'SELECT setval(pg_get_serial_sequence(' +
                  args +
                  '),max(' +
                  quote(col) +
                  ')) FROM ' +
                  target +
                  ' HAVING count(*)>0',
              )
            }
        }
      }
      if (mode === 'schema') continue
      if (!fields.length) throw new Error('Table has no writable columns')
      const projection = fields.map((field, i) => {
        const col = quote(field)
        const expr = pg
          ? 'quote_nullable(' + col + ')'
          : sqlite
            ? 'CASE WHEN typeof(' +
              col +
              ")='text' THEN 'CAST(X'''||hex(" +
              col +
              ")||''' AS TEXT)' ELSE quote(" +
              col +
              ') END'
            : 'IF(' + col + " IS NULL,'NULL',CONCAT('UNHEX(''',HEX(CAST(" + col + " AS BINARY)),''')'))"
        return expr + ' AS c' + i
      })
      const prefix =
        'INSERT INTO ' +
        target +
        ' (' +
        fields.map(quote).join(', ') +
        ') ' +
        (pg ? 'OVERRIDING SYSTEM VALUE ' : '') +
        'VALUES ('
      const records = await rows('SELECT ' + projection.join(',') + ' FROM ' + target + ' LIMIT 20001')
      if (records.length > 20000) throw new Error('Backup limited to 20,000 rows per table.')
      for (const row of records) append(inserts, prefix + fields.map((_, i) => row['c' + i]).join(', ') + ')')
    }
    const header = ['-- Starquery table backup · ' + source.type + ' · ' + mode]
    if (!mysql) header.push('BEGIN;')
    if (sqlite) header.push('PRAGMA defer_foreign_keys=ON;')
    if (mysql && mode !== 'schema') definitions.push('START TRANSACTION;')
    const footer = mysql && mode === 'schema' ? [] : ['COMMIT;']
    return { sql: [...header, ...definitions, ...inserts, ...after, ...footer].join('\n'), rows: inserts.length }
  } finally {
    await db.execute('ROLLBACK')
  }
}
