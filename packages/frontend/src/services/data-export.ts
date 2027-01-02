import { binaryBytes, encode64 } from './binary.ts'
export type DataExportFormat = 'csv' | 'json' | 'sql' | 'xml' | 'html'

export type DataExportInput = {
  fileBaseName: string
  columns: string[]
  rows: Record<string, unknown>[]
  dialect?: string
  tableName?: string
}

const EXPORT_FILE_EXTENSIONS: Record<DataExportFormat, string> = {
  csv: 'csv',
  json: 'json',
  sql: 'sql',
  xml: 'xml',
  html: 'html',
}

const EXPORT_MIME_TYPES: Record<DataExportFormat, string> = {
  csv: 'text/csv;charset=utf-8',
  json: 'application/json;charset=utf-8',
  sql: 'text/plain;charset=utf-8',
  xml: 'application/xml;charset=utf-8',
  html: 'text/html;charset=utf-8',
}

function normalizeValue(value: unknown): string {
  if (value === null || value === undefined) {
    return ''
  }

  if (value instanceof Date) {
    return value.toISOString()
  }

  if (typeof value === 'object') {
    return JSON.stringify(value)
  }

  return String(value)
}

function escapeCsvValue(value: unknown) {
  const normalized = normalizeValue(value)
  return `"${normalized.replace(/"/g, '""')}"`
}

function escapeXmlValue(value: unknown) {
  return normalizeValue(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function toXmlElementName(value: string, fallback: string) {
  const normalized = value
    .trim()
    .replace(/[^A-Za-z0-9_.-]+/g, '_')
    .replace(/^[^A-Za-z_]+/, '')

  return normalized || fallback
}

function escapeSqlIdentifier(identifier: string, dialect = '') {
  if (['mysql', 'mariadb', 'clickhouse'].includes(dialect))
    return '`' + identifier.split('`').join('``') + '`'
  if (dialect === 'mssql') return '[' + identifier.split(']').join(']]') + ']'
  return `"${identifier.replace(/"/g, '""')}"`
}

function serializeSqlValue(value: unknown, dialect = '') {
  if (value === null || value === undefined) {
    return 'NULL'
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : 'NULL'
  }

  if (typeof value === 'boolean') {
    if (['mssql', 'oracle'].includes(dialect)) return value ? '1' : '0'
    return value ? 'TRUE' : 'FALSE'
  }

  const normalized = normalizeValue(value)
  if (['mysql', 'mariadb', 'clickhouse'].includes(dialect) && normalized.includes('\\')) {
    const hex = Array.from(new TextEncoder().encode(normalized), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('')
    return dialect === 'clickhouse'
      ? "unhex('" + hex + "')"
      : "CONVERT(X'" + hex + "' USING utf8mb4)"
  }
  return (dialect === 'mssql' ? 'N' : '') + `'${normalized.replace(/'/g, "''")}'`
}

function buildCsvContent(input: DataExportInput) {
  const header = input.columns.map((column) => escapeCsvValue(column)).join(',')
  const rows = input.rows.map((row) =>
    input.columns.map((column) => escapeCsvValue(row[column])).join(','),
  )
  return [header, ...rows].join('\n')
}

function buildJsonContent(input: DataExportInput) {
  return JSON.stringify(input.rows, null, 2)
}

function buildSqlContent(input: DataExportInput) {
  const tableName = escapeSqlIdentifier(
    input.tableName || input.fileBaseName || 'exported_rows',
    input.dialect,
  )
  const columnList = input.columns
    .map((column) => escapeSqlIdentifier(column, input.dialect))
    .join(', ')

  return input.rows
    .map((row) => {
      const values = input.columns
        .map((column) => serializeSqlValue(row[column], input.dialect))
        .join(', ')
      return `INSERT INTO ${tableName} (${columnList}) VALUES (${values});`
    })
    .join('\n')
}

function buildXmlContent(input: DataExportInput) {
  const rows = input.rows
    .map(
      (row) =>
        `  <row>\n${input.columns
          .map((column, index) => {
            const elementName = toXmlElementName(column, `column_${index + 1}`)
            return `    <${elementName}>${escapeXmlValue(row[column])}</${elementName}>`
          })
          .join('\n')}\n  </row>`,
    )
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>\n<rows>\n${rows}\n</rows>\n`
}

function buildHtmlContent(input: DataExportInput) {
  const header = input.columns.map((column) => `<th>${escapeXmlValue(column)}</th>`).join('')
  const rows = input.rows
    .map(
      (row) =>
        `<tr>${input.columns
          .map((column) => `<td>${escapeXmlValue(row[column])}</td>`)
          .join('')}</tr>`,
    )
    .join('\n')

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeXmlValue(input.fileBaseName)}</title>
    <style>
      body { font-family: sans-serif; margin: 24px; }
      table { border-collapse: collapse; width: 100%; }
      th, td { border: 1px solid #d4d4d8; padding: 8px; text-align: left; vertical-align: top; }
      th { background: #f5f5f5; }
    </style>
  </head>
  <body>
    <table>
      <thead><tr>${header}</tr></thead>
      <tbody>
${rows}
      </tbody>
    </table>
  </body>
</html>
`
}

export function buildExportContent(format: DataExportFormat, input: DataExportInput) {
  switch (format) {
    case 'csv':
      return buildCsvContent(input)
    case 'json':
      return buildJsonContent(input)
    case 'sql':
      return buildSqlContent(input)
    case 'xml':
      return buildXmlContent(input)
    case 'html':
      return buildHtmlContent(input)
  }
}

export function triggerDataExport(format: DataExportFormat, input: DataExportInput) {
  const content = buildExportContent(format, input)
  const blob = new Blob([content], { type: EXPORT_MIME_TYPES[format] })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${input.fileBaseName}.${EXPORT_FILE_EXTENSIONS[format]}`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export const copyFormats = [
  'JSON',
  'SQL',
  'Markdown',
  'HTML',
  'WHERE IN',
  'CSV',
  'TypeScript',
  'Python',
  'Kotlin',
  'Base64',
] as const
export function copyContent(format: (typeof copyFormats)[number], input: DataExportInput) {
  const { columns, rows } = input
  if (format === 'Base64') {
    if (columns.length !== 1 || rows.length !== 1) throw new Error('Select one cell.')
    const value = rows[0][columns[0]]
    return encode64(binaryBytes(value, false) ?? new TextEncoder().encode(normalizeValue(value)))
  }
  if (format === 'TypeScript') return 'const rows = ' + buildJsonContent(input) + ' as const;'
  if (format === 'Python' || format === 'Kotlin') {
    const kotlin = format === 'Kotlin'
    function literal(value: unknown): string {
      if (value == null) return kotlin ? 'null' : 'None'
      if (typeof value === 'boolean' && !kotlin) return value ? 'True' : 'False'
      if (
        typeof value === 'number' &&
        kotlin &&
        Number.isInteger(value) &&
        Math.abs(value) > 2147483647 &&
        Number.isSafeInteger(value)
      )
        return value + 'L'
      if (Array.isArray(value))
        return (
          (kotlin ? 'listOf<Any?>(' : '[') + value.map(literal).join(', ') + (kotlin ? ')' : ']')
        )
      if (typeof value === 'object')
        return (
          (kotlin ? 'mapOf<String, Any?>(' : '{') +
          Object.entries(value)
            .map(([k, v]) => literal(k) + (kotlin ? ' to ' : ': ') + literal(v))
            .join(', ') +
          (kotlin ? ')' : '}')
        )
      const text = JSON.stringify(value)
      return kotlin ? text.split('$').join('\\$') : text
    }
    return (
      (kotlin ? 'val rows = listOf(' : 'rows = [') +
      '\n  ' +
      rows.map(literal).join(',\n  ') +
      (kotlin ? '\n)' : '\n]')
    )
  }
  if (format === 'WHERE IN') {
    if (columns.length !== 1 || !rows.length)
      throw new Error('Select one column with at least one row.')
    const field = escapeSqlIdentifier(columns[0], input.dialect)
    const values = new Set(rows.map((row) => serializeSqlValue(row[columns[0]], input.dialect)))
    const nullable = values.delete('NULL')
    const clause = field + ' IN (' + [...values].join(', ') + ')'
    return (
      'WHERE ' +
      (!nullable
        ? clause
        : values.size
          ? '(' + clause + ' OR ' + field + ' IS NULL)'
          : field + ' IS NULL')
    )
  }
  if (format === 'Markdown') {
    const line = (values: unknown[]) =>
      '| ' +
      values
        .map((v) =>
          normalizeValue(v)
            .split('\\')
            .join('\\\\')
            .split('|')
            .join('\\|')
            .replace(/\r?\n/g, '<br>'),
        )
        .join(' | ') +
      ' |'
    return [
      line(columns),
      line(columns.map(() => '---')),
      ...rows.map((row) => line(columns.map((c) => row[c]))),
    ].join('\n')
  }
  return buildExportContent(format.toLowerCase() as DataExportFormat, input)
}

export const pasteFormats = ['TSV', 'CSV', 'CSV (semicolon)', 'JSON'] as const
export type PasteFormat = (typeof pasteFormats)[number]

export function detectPasteFormat(text: string, filename = ''): PasteFormat {
  if (/\.json$/i.test(filename) || (!filename && /^\s*(?:\{|\[\s*\{)/.test(text))) return 'JSON'
  if (/\.tsv$/i.test(filename)) return 'TSV'
  // Look at separators outside quoted cells only. Users can override the guess before importing.
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"') quoted = !quoted
    if (quoted) continue
    if (c === '\r' || c === '\n') break
    if (c === '\t') return 'TSV'
    if (c === ';' || c === ',') {
      if (!filename && text.includes('\t')) return 'TSV'
      return c === ';' ? 'CSV (semicolon)' : 'CSV'
    }
  }
  return filename ? 'CSV' : 'TSV'
}

export function parseSpreadsheet(text: string, separator = '\t') {
  if (text.length > 5_000_000) throw new Error('Paste up to 5 MB at a time.')
  const rows: string[][] = []
  let row: string[] = [],
    value = '',
    quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') value += c
      else if (text[i + 1] === '"') {
        value += '"'
        i++
      } else quoted = false
    } else if (c === '"' && !value) quoted = true
    else if (c === separator || c === '\r' || c === '\n') {
      if (row.length >= 500 || rows.length > 10000)
        throw new Error('Paste up to 10,000 rows and 500 columns.')
      row.push(value)
      value = ''
      if (c !== separator) {
        if (c === '\r' && text[i + 1] === '\n') i++
        rows.push(row)
        row = []
      }
    } else value += c
  }
  if (quoted) throw new Error('Incomplete quoted cell.')
  if (row.length || value || text.endsWith('"')) rows.push([...row, value])
  if (
    !rows.length ||
    rows.length > 10001 ||
    rows.some((r) => r.length !== rows[0].length) ||
    rows[0].length > 500
  )
    throw new Error('Paste a rectangular selection of up to 10,000 rows and 500 columns.')
  return rows
}
