import type { Row, Snapshot } from './result-data'
export const joinModes = ['Inner', 'Left', 'Right', 'Full'] as const
export function joinResults(
  left: Snapshot,
  right: Snapshot,
  a: string,
  b: string,
  mode: (typeof joinModes)[number],
) {
  if (!left.columns.includes(a) || !right.columns.includes(b))
    throw new Error('Choose a column on each side.')
  const matches = new Map<unknown, number[]>()
  function key(value: unknown) {
    if (value != null && !['number', 'string', 'boolean'].includes(typeof value))
      throw new Error('Choose scalar keys. Objects and arrays cannot be matched.')
    return value
  }
  right.rows.forEach((row, i) => {
    const value = key(row[b])
    if (value == null) return
    const list = matches.get(value) ?? []
    list.push(i)
    matches.set(value, list)
  })
  const seen = new Set<number>()
  const rows: Row[] = []
  const columns = [
    ...left.columns.map((c) => 'left.' + c),
    ...right.columns.map((c) => 'right.' + c),
  ]
  function append(l?: Row, r?: Row) {
    if (rows.length >= 10000 || (rows.length + 1) * columns.length > 500000)
      throw new Error('Join exceeds 10,000 rows or 500,000 cells. Narrow the inputs.')
    const row: Row = {}
    for (const c of left.columns) row['left.' + c] = l?.[c] ?? null
    for (const c of right.columns) row['right.' + c] = r?.[c] ?? null
    rows.push(row)
  }
  for (const row of left.rows) {
    const hits = matches.get(key(row[a]))
    if (!hits && (mode === 'Left' || mode === 'Full')) append(row)
    for (const i of hits ?? []) {
      seen.add(i)
      append(row, right.rows[i])
    }
  }
  if (mode === 'Right' || mode === 'Full')
    right.rows.forEach((row, i) => {
      if (!seen.has(i)) append(undefined, row)
    })
  return { name: left.name + ' × ' + right.name, columns, rows }
}

export function dayOf(value: unknown) {
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\d(?:[T ]|$)/.test(value)) {
    const key = value.slice(0, 10)
    const date = new Date(key + 'T00:00:00Z')
    if (Number.isFinite(date.getTime()) && date.toISOString().startsWith(key)) return key
  }
  if (value instanceof Date && Number.isFinite(value.getTime()))
    return value.toISOString().slice(0, 10)
  if (typeof value === 'number' || typeof value === 'string') {
    const text = String(value)
    if (/^\d{10}(\d{3})?$/.test(text))
      return new Date(Number(value) * (text.length === 10 ? 1000 : 1)).toISOString().slice(0, 10)
  }
}
export function coordinates(lat: unknown, lon: unknown): [number, number] | undefined {
  const valid = (v: unknown) => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')
  if (valid(lat) && valid(lon) && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180)
    return [Number(lat), Number(lon)]
}

export type JoinSource = Snapshot & {
  table?: string
  source?: string
  links?: {
    table: string
    columns: string[]
    referencedTable: string
    referencedColumns: string[]
  }[]
}
export function suggestJoin(left: JoinSource, right: JoinSource) {
  if (left.source && left.source === right.source && left.table && right.table) {
    const links = [...(left.links ?? []), ...(right.links ?? [])]
    for (const link of links) {
      if (link.columns.length !== 1 || link.referencedColumns.length !== 1) continue
      if (
        link.table === left.table &&
        link.referencedTable === right.table &&
        left.columns.includes(link.columns[0]) &&
        right.columns.includes(link.referencedColumns[0])
      )
        return [link.columns[0], link.referencedColumns[0]]
      if (
        link.table === right.table &&
        link.referencedTable === left.table &&
        right.columns.includes(link.columns[0]) &&
        left.columns.includes(link.referencedColumns[0])
      )
        return [link.referencedColumns[0], link.columns[0]]
    }
  }
  const common = left.columns.find((c) => right.columns.includes(c) && !/^_?id$/i.test(c))
  return [common ?? left.columns[0], common ?? right.columns[0]]
}
