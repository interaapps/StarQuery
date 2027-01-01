export type Row = Record<string, unknown>
export type Snapshot = { name: string; columns: string[]; rows: Row[] }
type Difference = {
  key: string
  kind: 'added' | 'removed' | 'changed'
  before?: Row
  after?: Row
  fields: string[]
}

export { numeric } from '../../../../types/chart.mts'
export function display(value: unknown) {
  if (value === undefined) return '—'
  if (value === null) return 'NULL'
  return typeof value === 'string' ? value : JSON.stringify(value)
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map((key) => JSON.stringify(key) + ':' + canonical((value as Row)[key]))
        .join(',') +
      '}'
    )
  return JSON.stringify(value) ?? 'undefined'
}
export function compare(before: Snapshot, after: Snapshot, field: string) {
  const fields = [...new Set([...before.columns, ...after.columns])]
  function index(rows: Row[]) {
    const map = new Map<string, Row>()
    rows.forEach((row, i) => {
      const value = field ? row[field] : i + 1
      if (value == null || typeof value === 'object')
        throw new Error('Choose a key with a non-null scalar value in every row.')
      const key = canonical(value)
      if (map.has(key))
        throw new Error('Duplicate key ' + key + '. Choose a unique column or compare by position.')
      map.set(key, row)
    })
    return map
  }
  const left = index(before.rows),
    right = index(after.rows)
  const differences: Difference[] = []
  let added = 0,
    removed = 0,
    changed = 0
  for (const [key, row] of left) {
    const next = right.get(key)
    if (!next) {
      removed++
      differences.push({ key, kind: 'removed', before: row, fields: before.columns })
      continue
    }
    const modified = fields.filter((col) => canonical(row[col]) !== canonical(next[col]))
    if (modified.length) {
      changed++
      differences.push({ key, kind: 'changed', before: row, after: next, fields: modified })
    }
  }
  for (const [key, row] of right)
    if (!left.has(key)) {
      added++
      differences.push({ key, kind: 'added', after: row, fields: after.columns })
    }
  return { differences, added, removed, changed }
}
