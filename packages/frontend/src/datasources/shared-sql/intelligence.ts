import type { SQLTableDetails } from '@/types/sql'
import type { Relation } from './relations'
import { parseSql } from '../../../../types/sql.mts'

export function currentStatement(doc: string, pos: number, dialect: string) {
  const list = parseSql(doc, dialect)
  return (
    list.find((s) => s.from === pos) ??
    list.find((s) => s.from <= pos && pos <= s.to + Number(doc[s.to] === ';')) ??
    list.find((s) => s.from >= pos) ??
    list[list.length - 1]
  )
}

export function analyze(text: string, tables: SQLTableDetails[]) {
  const aliases = new Map<string, string>()
  const local = new Map<string, string[]>()
  const sql = text
    .replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'/g, ' ')
    .replace(/["\x60\[\]]/g, '')
  const clause =
    /^(where|join|full|inner|outer|left|right|cross|on|group|order|having|limit|union|offset|returning|set|as|using)$/i
  for (const [, table, alias] of sql.matchAll(
    /\b(?:from|join|update|into)\s+(?:\w+\.)?(\w+)(?:\s+(?:as\s+)?(?!join\b|where\b|left\b|right\b|inner\b|full\b|outer\b|cross\b|on\b)(\w+))?/gi,
  )) {
    aliases.set((alias && !clause.test(alias) ? alias : table).toLowerCase(), table)
  }
  for (const m of sql.matchAll(
    /(?:\b(\w+)\s+as\s*|\b(?:from|join)\s*)\(\s*select\s+((?:[^()]|\([^()]*\))*)\)\s*(?:as\s+)?(\w+)?/gi,
  )) {
    const name = m[1] || m[3]
    if (!name) continue
    const base = m[2].match(/\bfrom\s+(\w+)/i)?.[1]
    local.set(
      name.toLowerCase(),
      m[2]
        .split(/\bfrom\b/i)[0]
        .split(',')
        .flatMap((part) => {
          if (part.trim().endsWith('*'))
            return tables.find((t) => t.name === base)?.columns.map((c) => c.name) ?? []
          return part.trim().match(/(\w+)$/)?.[1] ?? []
        }),
    )
    if (!m[1]) aliases.set(name.toLowerCase(), name)
  }
  function lookup(ref: string) {
    const key = ref.toLowerCase()
    const name = aliases.get(key) ?? ref
    return tables.find((t) => t.name.toLowerCase() === name.toLowerCase())
  }
  function columns(ref: string) {
    return (
      local.get((aliases.get(ref.toLowerCase()) ?? ref).toLowerCase()) ??
      lookup(ref)?.columns.map((c) => c.name) ??
      []
    )
  }
  return { aliases, local, lookup, columns }
}

export function joinOptions(before: string, links: Relation[], quote: (name: string) => string) {
  const match = before.match(/\bjoin\s+(?:(\w+)(?:\s+(?:as\s+)?(?!on\b)(\w+))?\s+on\s+)?\w*$/i)
  if (!match) return []
  const { aliases } = analyze(before.slice(0, match.index), [])
  const options: string[] = []
  for (const [alias, from] of aliases)
    for (const link of links) {
      const reverse = link.referencedTable.toLowerCase() === from.toLowerCase()
      if (!reverse && link.table.toLowerCase() !== from.toLowerCase()) continue
      const to = reverse ? link.table : link.referencedTable
      if (match[1] && match[1].toLowerCase() !== to.toLowerCase()) continue
      const first = reverse ? link.referencedColumns : link.columns
      const second = reverse ? link.columns : link.referencedColumns
      const left = alias === from.toLowerCase() ? quote(from) : alias
      const right = match[2] || quote(to)
      const on = first
        .map((key, i) => left + '.' + quote(key) + ' = ' + right + '.' + quote(second[i]))
        .join(' AND ')
      options.push((match[1] ? '' : quote(to) + ' ON ') + on)
    }
  return options
}

export function diagnosticRange(
  doc: string,
  start: number,
  sql: string,
  info: { position?: number; line?: number },
  message: string,
) {
  const near = message.match(/(?:near|column|table|function)[:\s]+["'\x60]?([\w.]+)/i)?.[1]
  const line = Number(info.line ?? message.match(/at line (\d+)/i)?.[1])
  let at = info.position
    ? Array.from(sql)
        .slice(0, info.position - 1)
        .join('').length
    : near
      ? sql.toLowerCase().indexOf(near.toLowerCase())
      : -1
  if (at < 0)
    at =
      line > 1
        ? sql
            .split('\n')
            .slice(0, line - 1)
            .join('\n').length + 1
        : 0
  const from = Math.min(doc.length, Math.max(0, start + at))
  return {
    from,
    to: Math.min(doc.length, from + (doc.slice(from).match(/^[\w.]+/)?.[0].length ?? 1)),
  }
}
