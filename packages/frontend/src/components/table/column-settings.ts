import type { SQLTableTabData } from '@/types/sql'
import type { DataSourceType } from '@/types/datasources'

export const languages = {
  json: 'JSON',
  markdown: 'Markdown',
  html: 'HTML',
  xml: 'XML',
  yaml: 'YAML',
  sql: 'SQL',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  css: 'CSS',
  python: 'Python',
  bash: 'Shell',
  go: 'Go',
  java: 'Java',
  rust: 'Rust',
  diff: 'Diff',
}

export type Language = keyof typeof languages
export type ColumnRelation = {
  sourceId: string
  sourceType: DataSourceType
  target: string
  field?: string
  objectId?: boolean
  valuePath?: string
}
export type ColumnSetting = {
  field: string
  language?: Language
  relation?: ColumnRelation
  additional?: ColumnRelation[]
}

export function columnScope(data: SQLTableTabData, user?: string, schema?: string) {
  return (
    'starquery.columns.v1.' +
    JSON.stringify([
      data.serverId,
      data.serverId === 'local-computer' ? 'local' : data.serverUrl,
      user,
      data.projectId,
      data.sourceId,
      schema,
      data.tableName,
    ])
  )
}

export function relationKind(type: DataSourceType) {
  switch (type) {
    case 'minio':
    case 's3':
      return 'object'
    case 'redis':
      return 'key'
    case 'http':
      return 'http'
    case 'convex':
      return 'document'
    case 'mongodb':
    case 'elasticsearch':
      return 'search'
    default:
      return 'sql'
  }
}

export const valueToken = '{{value}}'
const placeholder = /\{\{([^{}]+)\}\}/g

// Only read field and array selectors. A template is never an executable expression.
function selectors(path: string) {
  if (!path.startsWith('value')) return
  const segment = /\.(?:[^\s.[\]{}"']+)|\[(\d+|"(?:[^"\\]|\\.)*")\]/y
  const fields: string[] = []
  let index = 5
  while (index < path.length) {
    segment.lastIndex = index
    const part = segment.exec(path)
    if (!part) return
    try {
      fields.push(part[1]?.startsWith('"') ? JSON.parse(part[1]) : (part[1] ?? part[0].slice(1)))
    } catch {
      return
    }
    index = segment.lastIndex
  }
  return fields
}

function jsonObject(input: unknown): unknown {
  if (typeof input !== 'string') return input
  if (!/^\s*[\[{]/.test(input)) return
  try {
    return JSON.parse(input)
  } catch {
    return
  }
}

const owns = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key)

// Limit suggestions to keep large documents and arrays usable. Manual paths still work.
export function jsonFields(input: unknown, masked: (name: string) => boolean) {
  const paths: string[] = []
  let scanned = 0
  function visit(value: unknown, path: string, depth: number) {
    if (!value || typeof value !== 'object' || depth > 8) return
    for (const key in value) {
      if (++scanned > 300 || paths.length >= 60) return
      if (!owns(value, key) || masked(key) || /[{}]/.test(key)) continue
      const suffix = Array.isArray(value)
        ? '[' + key + ']'
        : /^[\w$-]+$/.test(key)
          ? '.' + key
          : '[' + JSON.stringify(key) + ']'
      const child = (value as Record<string, unknown>)[key]
      if (child && typeof child === 'object') visit(child, path + suffix, depth + 1)
      else paths.push(path + suffix)
    }
  }
  visit(jsonObject(input), 'value', 0)
  return paths
}

export function objectTemplate(paths: string[]) {
  for (const name of paths) {
    if (!name.endsWith('.bucket')) continue
    for (const key of ['path', 'key', 'objectKey']) {
      const field = name.slice(0, -6) + key
      if (paths.includes(field)) return '{{' + name + '}}/{{' + field + '}}'
    }
  }
}

export function relationError(link: ColumnRelation, columns?: string[]) {
  const { target, field, sourceType } = link
  const kind = relationKind(sourceType)
  if (link.valuePath !== undefined && !selectors(link.valuePath)?.length)
    return 'Enter a JSON field such as value.user.id.'
  if (kind === 'http') return target && field ? '' : 'Select an endpoint and variable.'
  if (kind === 'sql') return target && field ? '' : 'Select a table and column.'
  if (kind === 'search') {
    if (sourceType === 'mongodb' && !/^[^/]+\/[^/]+$/.test(target))
      return 'Enter a database and collection.'
    if (!target.trim()) return 'Enter an index.'
    if (!field?.trim() || field.startsWith('$')) return 'Enter a field name.'
    return ''
  }
  if (kind === 'document') return /^[^/]+$/.test(target.trim()) ? '' : 'Enter a table name.'
  const invalid = 'Use {{value}}, {{value.path}} or {{row.column}}.'
  if (/[{}]{2}/.test(target.replace(placeholder, ''))) return invalid
  let usesCell = false
  for (const [, token] of target.matchAll(placeholder)) {
    if (token.startsWith('row.') && token.length > 4) {
      if (columns && !columns.includes(token.slice(4))) return 'Unknown column ' + token.slice(4)
    } else if (selectors(token)) usesCell = true
    else return invalid
  }
  return usesCell ? '' : 'Include {{value}} or a JSON field such as {{value.path}}.'
}

function scalar(value: unknown) {
  if (
    (typeof value === 'string' && value.trim()) ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  )
    return value
}

export function resolveRelation(
  link: ColumnRelation,
  column: string,
  row: Record<string, unknown>,
  masked: (name: string) => boolean,
) {
  if (!owns(row, column) || masked(column) || relationError(link)) return
  const cell = row[column]
  let parsed: unknown
  function read(path: string) {
    if (path.startsWith('row.')) {
      const key = path.slice(4)
      return owns(row, key) && !masked(key) ? scalar(row[key]) : undefined
    }
    if (path === 'value') return scalar(cell)
    const keys = selectors(path)
    if (!keys) return
    parsed ??= jsonObject(cell)
    let current = parsed
    for (const key of keys) {
      if (!current || typeof current !== 'object' || !owns(current, key) || masked(key)) return
      if (Array.isArray(current) && !/^\d+$/.test(key)) return
      current = (current as Record<string, unknown>)[key]
    }
    return scalar(current)
  }
  const { target, field, sourceType } = link
  const kind = relationKind(sourceType)
  if (kind === 'object' || kind === 'key') {
    let missing = false
    let path = target.replace(placeholder, (_, token: string) => {
      const part = read(token)
      if (part === undefined) missing = true
      return String(part)
    })
    if (missing) return
    if (kind === 'object') {
      path = path.replace(/^s3:\/\//i, '').replace(/^\/+/, '')
      if (!/^[^/:\s]+\/.+/.test(path)) return
    }
    return { path, value: path, label: path }
  }
  const value = read(link.valuePath ?? 'value')
  if (value === undefined) return
  if (kind === 'http')
    return {
      path: target,
      value,
      label: target + ' · ' + field + ' = ' + value,
      filter: JSON.stringify({ [field!]: String(value) }),
    }
  if (kind === 'sql') return { path: target, value, label: target + '.' + field + ' = ' + value }
  if (kind === 'search') {
    if (link.objectId && !/^[a-f\d]{24}$/i.test(String(value))) return
    const filter =
      sourceType === 'mongodb'
        ? { [field!]: { $eq: link.objectId ? { $oid: value } : value } }
        : { query: { term: { [field!]: value } } }
    return {
      path: target,
      value,
      label: target + ' · ' + field + ' = ' + value,
      filter: JSON.stringify(filter, null, 2),
    }
  }
  const path = target + '/_doc/' + encodeURIComponent(String(value))
  return { path, value, label: path }
}

export function columnRelations(setting: ColumnSetting) {
  return [...(setting.relation ? [setting.relation] : []), ...(setting.additional ?? [])]
}
export function readSettings(key: string): ColumnSetting[] {
  const saved = JSON.parse(localStorage.getItem(key) ?? '[]')
  if (!Array.isArray(saved)) throw new Error('Invalid local column settings.')
  return saved
}
