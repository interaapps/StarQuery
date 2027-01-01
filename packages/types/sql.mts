export type BindValue = string | number | boolean | null
export type Bindings = Record<string, BindValue>

// Scan once for both statement boundaries and named parameters. Preserve literals verbatim.
export function parseSql(input: string, dialect = '', parameters: Bindings = {}) {
  const mysql = ['mysql', 'mariadb'].includes(dialect)
  const pg = ['postgres', 'cockroachdb', 'duckdb'].includes(dialect)
  let statementStart = 0
  const statements: { sql: string; names: string[]; original: string; from: number; to: number }[] = []
  let start = 0,
    names: string[] = []
  const parts: string[] = []
  let hasCode = false
  function finish(end: number) {
    parts.push(input.slice(start, end))
    const sql = parts.join('').trim()
    const raw = input.slice(statementStart, end)
    const original = raw.trim()
    const from = statementStart + raw.length - raw.trimStart().length
    if (sql && hasCode) statements.push({ sql, names, original, from, to: from + original.length })
    hasCode = false
    statementStart = end + 1
    start = end + 1
    parts.length = 0
    names = []
  }
  for (let i = 0; i < input.length; i++) {
    const c = input[i],
      next = input[i + 1]
    if (
      c !== ';' &&
      !/\s/.test(c) &&
      !(c === '-' && next === '-') &&
      !(mysql && c === '#') &&
      !(c === '/' && next === '*')
    )
      hasCode = true
    if ((c === '-' && next === '-') || (mysql && c === '#')) {
      const end = input.indexOf('\n', i)
      i = end < 0 ? input.length : end
    } else if (c === '/' && next === '*') {
      let depth = 1
      i++
      while (depth && ++i < input.length) {
        if (input.startsWith('*/', i)) {
          depth--
          i++
        } else if (pg && input.startsWith('/*', i)) {
          depth++
          i++
        }
      }
    } else if (c === '$' && pg) {
      const tag = input.slice(i).match(/^\$(?:[a-z_]\w*)?\$/i)?.[0]
      if (tag) {
        const end = input.indexOf(tag, i + tag.length)
        i = end < 0 ? input.length : end + tag.length - 1
      }
    } else if (c === "'" || c === '"' || c === '`' || (c === '[' && ['mssql', 'sqlite'].includes(dialect))) {
      const end = c === '[' ? ']' : c
      const escapes = mysql || dialect === 'clickhouse' || (pg && /[eE]/.test(input[i - 1] ?? ''))
      while (++i < input.length) {
        if (escapes && input[i] === '\\') i++
        else if (input[i] === end) {
          if (input[i + 1] !== end) break
          i++
        }
      }
    } else if (c === ';') finish(i)
    else if (c === ':' && !/[\w:]/.test(input[i - 1] ?? '') && /[a-z_]/i.test(next ?? '')) {
      const name = input.slice(i + 1).match(/^\w+/)![0]
      names.push(name)
      const n = names.length
      const v = parameters?.[name]
      const clickType =
        v === null
          ? 'Nullable(String)'
          : typeof v === 'boolean'
            ? 'Bool'
            : typeof v === 'number'
              ? Number.isInteger(v)
                ? 'Int64'
                : 'Float64'
              : 'String'
      const token =
        dialect === 'postgres' || dialect === 'cockroachdb'
          ? '$' + n
          : dialect === 'mssql'
            ? '@p' + n
            : dialect === 'oracle'
              ? ':' + n
              : dialect === 'clickhouse'
                ? '{sq' + n + ':' + clickType + '}'
                : '?'
      parts.push(input.slice(start, i), token)
      i += name.length
      start = i + 1
    }
  }
  finish(input.length)
  return statements
}
