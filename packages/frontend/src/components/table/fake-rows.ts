import type { SQLTableColumn } from '@/types/sql'

export function fakeRows(
  columns: SQLTableColumn[],
  count: number,
  existing: Record<string, unknown>[],
  masked: (field: string) => boolean,
) {
  if (!Number.isInteger(count) || count < 1 || count > 500) throw new Error('Choose 1–500 rows.')
  const start = Math.floor(Math.random() * 80000) + 10000
  const fields = columns.filter(
    (c) => !c.readOnly && !c.autoIncrement && c.defaultValue == null && !masked(c.field),
  )
  if (!fields.length) throw new Error('No writable fields without defaults.')
  const max = new Map(
    fields
      .filter((c) => c.primaryKey)
      .map((c) => [
        c.field,
        existing.reduce((n, r) => {
          const value = Number(r[c.field])
          return Number.isSafeInteger(value) ? Math.max(value, n) : n
        }, 0),
      ]),
  )
  function generate(c: SQLTableColumn, i: number) {
    const type = (c.type ?? '').toLowerCase()
    const field = c.field.toLowerCase(),
      n = start + i
    if (c.enumValues?.length) return c.enumValues[i % c.enumValues.length]
    if (/uuid|uniqueidentifier/.test(type)) return crypto.randomUUID()
    if (/bool|tinyint\(1\)/.test(type)) return i % 2 === 0
    if (/timestamp|date|^time/.test(type)) {
      const date = new Date(Date.now() - i * 86400000).toISOString()
      return type === 'date'
        ? date.slice(0, 10)
        : /^time(?!stamp)/.test(type)
          ? date.slice(11, 19)
          : date.slice(0, 19).replace('T', ' ')
    }
    if (/json/.test(type)) return JSON.stringify({ sample: n })
    if (!c.primaryKey && /number|numeric|decimal|real|float|double/.test(type)) {
      if (/^(lat|latitude)$/.test(field)) return 48 + i / 100
      if (/^(lng|lon|longitude)$/.test(field)) return 11 + i / 100
    }
    if (/int|serial|number|numeric|decimal|real|float|double|money/.test(type))
      return c.primaryKey
        ? (max.get(c.field) ?? 0) + i + 1
        : /decimal|double|real|float|numeric/.test(type)
          ? Number((Math.random() * 99).toFixed(2))
          : 1 + (n % 100)
    const first = ['Sam', 'Alex', 'Nora', 'Ari', 'Mila'][i % 5]
    const last = ['Reed', 'Blake', 'Park', 'Quinn', 'Lopez'][n % 5]
    const value = /mail/.test(field)
      ? 'user' + n + '@example.com'
      : /phone|mobile/.test(field)
        ? '+120255501' + String(n % 100).padStart(2, '0')
        : /username|login/.test(field)
          ? 'user' + n
          : /first.?name/.test(field)
            ? first
            : /last.?name/.test(field)
              ? last
              : /name/.test(field)
                ? first + ' ' + last
                : /url|website/.test(field)
                  ? 'https://example.com/' + n
                  : /country/.test(field)
                    ? ['DE', 'AT', 'CH'][i % 3]
                    : /city/.test(field)
                      ? ['Berlin', 'Vienna', 'Bern'][i % 3]
                      : /lat(itude)?$/.test(field)
                        ? String(48 + i / 100)
                        : /l(ng|on|ongitude)$/.test(field)
                          ? String(11 + i / 100)
                          : c.field + ' ' + n
    const length = type.match(/char\((\d+)\)/)?.[1]
    return length ? value.slice(0, Number(length)) : value
  }
  return Array.from({ length: count }, (_, i) =>
    Object.fromEntries(fields.map((c) => [c.field, generate(c, i)])),
  )
}
