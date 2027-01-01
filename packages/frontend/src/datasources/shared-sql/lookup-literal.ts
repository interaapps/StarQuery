import type { DataSourceType } from '@/types/datasources'

// Values come from stored data. Never splice arbitrary SQL expressions into a lookup.
export function lookupLiteral(value: unknown, type: DataSourceType) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') {
    if (type === 'mssql' || type === 'oracle') return value ? '1' : '0'
    return value ? 'TRUE' : 'FALSE'
  }
  if (typeof value === 'string' && !value.includes('\\') && value.length <= 4096) {
    return (type === 'mssql' ? "N'" : "'") + value.replace(/'/g, "''") + "'"
  }
  throw new Error('This value cannot be used in a lookup.')
}

// Match the backend's table browser, including when a login has another default schema.
export function browseSchema(type: DataSourceType, configured: unknown) {
  if (type !== 'mssql' && type !== 'postgres' && type !== 'cockroachdb') return undefined
  const name = typeof configured === 'string' ? configured.trim() : ''
  return name || (type === 'mssql' ? 'dbo' : 'public')
}
