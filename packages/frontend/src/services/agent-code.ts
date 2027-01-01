import MarkdownIt from 'markdown-it'
import Papa from 'papaparse'
import type { Snapshot } from '../components/analysis/result-data'

const sql =
  /^(?:sql|postgres(?:ql)?|pgsql|mysql|mariadb|sqlite|tsql|plsql|duckdb|clickhouse|bigquery|mssql)$/i
export function language(info: string) {
  const name = info.trim().toLowerCase().split(/\s+/)[0]
  if (sql.test(name)) return 'sql'
  return name || 'text'
}
export type ReplyPart = { html: string } | { lang: string; code: string; closed: boolean }
const md = new MarkdownIt({ html: false, linkify: false, breaks: true }).disable([
  'link',
  'image',
  'autolink',
])
export function parseReply(text: string): ReplyPart[] {
  const tokens = md.parse(text, {})
  const lines = text.split(/\r?\n/)
  const parts: ReplyPart[] = []
  let start = 0
  function prose(end: number) {
    if (end > start)
      parts.push({ html: md.renderer.render(tokens.slice(start, end), md.options, {}) })
  }
  for (const [i, t] of tokens.entries()) {
    if (t.level !== 0 || (t.type !== 'fence' && t.type !== 'code_block')) continue
    prose(i)
    const end = t.map?.[1] ?? 0
    const closing = lines[end - 1]?.trim() ?? ''
    const closed =
      t.type === 'code_block' ||
      (!!t.map &&
        end > t.map[0] + 1 &&
        closing.length >= t.markup.length &&
        [...closing].every((c) => c === t.markup[0]))
    parts.push({ lang: language(t.info), code: t.content, closed })
    start = i + 1
  }
  prose(tokens.length)
  return parts
}
export function csvPreview(code: string, lang: string): Snapshot {
  const parsed = Papa.parse<string[]>(code, {
    delimiter: lang === 'tsv' ? '\t' : '',
    delimitersToGuess: [',', ';', '\t', '|'],
    skipEmptyLines: true,
  })
  if (parsed.errors.some((e) => e.type === 'Quotes'))
    throw new Error('Unclosed or invalid CSV quotes.')
  const [head, ...body] = parsed.data
  if (!head || body.some((row) => row.length !== head.length))
    throw new Error('Check the header and column counts.')
  if (head.length > 100) throw new Error('Preview supports up to 100 columns.')
  const columns: string[] = []
  for (const [i, h] of head.entries()) {
    const base = h.trim() || 'Column ' + (i + 1)
    let name = base,
      n = 1
    while (columns.includes(name)) name = base + ' (' + ++n + ')'
    columns.push(name)
  }
  return {
    name: 'Generated ' + lang.toUpperCase(),
    columns,
    rows: body.map((row) => Object.fromEntries(columns.map((c, i) => [c, row[i]]))),
  }
}
