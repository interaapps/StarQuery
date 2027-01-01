import { quoteSqlIdentifier } from './dialect'
import { lookupLiteral } from './lookup-literal'
import type { SQLTableColumn, DataSourceType } from '@/types/sql'

export const operations = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'UPSERT',
  'CREATE',
  'ALTER',
  'DROP',
  'TRUNCATE',
]
export function generate(
  kind: string,
  driver: DataSourceType,
  table: string,
  cols: SQLTableColumn[],
  rows: Record<string, unknown>[] = [],
  schema?: string,
) {
  const quote = (s: string) => quoteSqlIdentifier(s, driver)
  const target = (schema ? quote(schema) + '.' : '') + quote(table)
  const keys = cols.filter((c) => c.primaryKey).map((c) => c.name)
  const fields = cols.map((c) => c.name)
  const editable = fields.filter((f) => !keys.includes(f))
  const list = (names: string[]) => names.map(quote).join(', ')
  const mysql = ['mysql', 'mariadb'].includes(driver)
  if (kind === 'CREATE') {
    const defs = cols.map(
      (c) => quote(c.name) + ' ' + (c.type || 'TEXT') + (c.nullable ? '' : ' NOT NULL'),
    )
    if (keys.length) defs.push('PRIMARY KEY (' + list(keys) + ')')
    return (
      '-- Column template. Review defaults, constraints and indexes.\nCREATE TABLE ' +
      target +
      ' (\n  ' +
      defs.join(',\n  ') +
      '\n);'
    )
  }
  if (kind === 'ALTER')
    return 'ALTER TABLE ' + target + ' ADD COLUMN ' + quote('new_column') + ' TEXT;'
  if (kind === 'DROP') return 'DROP TABLE ' + target + ';'
  if (kind === 'TRUNCATE') return 'TRUNCATE TABLE ' + target + ';'
  if (!keys.length && ['DELETE', 'UPDATE', 'UPSERT'].includes(kind))
    throw new Error('A primary key is required.')
  if (!editable.length && ['UPDATE', 'UPSERT'].includes(kind))
    throw new Error('No updatable columns.')
  return (rows.length ? rows : [undefined])
    .map((row) => {
      function value(field: string) {
        if (!row) return ':' + field
        const v = row[field]
        if (v === null) return 'NULL'
        return lookupLiteral(typeof v === 'object' ? JSON.stringify(v) : v, driver)
      }
      const where = keys.map((f) => quote(f) + ' = ' + value(f)).join(' AND ')
      if (kind === 'SELECT')
        return (
          'SELECT ' +
          list(fields) +
          '\nFROM ' +
          target +
          (row && where ? '\nWHERE ' + where : '') +
          ';'
        )
      if (kind === 'DELETE') return 'DELETE FROM ' + target + '\nWHERE ' + where + ';'
      if (kind === 'UPDATE')
        return (
          'UPDATE ' +
          target +
          '\nSET ' +
          editable.map((f) => quote(f) + ' = ' + value(f)).join(', ') +
          '\nWHERE ' +
          where +
          ';'
        )
      const insert =
        'INSERT INTO ' +
        target +
        ' (' +
        list(fields) +
        ')\nVALUES (' +
        fields.map(value).join(', ') +
        ')'
      if (kind === 'INSERT') return insert + ';'
      return (
        insert +
        (mysql
          ? '\nON DUPLICATE KEY UPDATE '
          : '\nON CONFLICT (' + list(keys) + ') DO UPDATE SET ') +
        editable
          .map(
            (f) => quote(f) + ' = ' + (mysql ? 'VALUES(' + quote(f) + ')' : 'excluded.' + quote(f)),
          )
          .join(', ') +
        ';'
      )
    })
    .join('\n\n')
}
