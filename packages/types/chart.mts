import { z } from 'zod'

// The same declarative specification drives MCP charts and the local editor.
// All labels, values and drill-down indices come from the supplied data.
export const kinds = [
  'bar',
  'horizontal',
  'line',
  'area',
  'pie',
  'doughnut',
  'scatter',
  'histogram',
] as const
export const aggregates = [
  'none',
  'count',
  'sum',
  'avg',
  'median',
  'min',
  'max',
  'distinct',
] as const
export const buckets = ['none', 'day', 'week', 'month', 'quarter', 'year'] as const
export const orders = ['input', 'x_asc', 'x_desc', 'value_desc', 'value_asc'] as const
export const formats = ['number', 'compact', 'percent', 'USD', 'EUR', 'GBP'] as const
export const palettes = ['berry', 'ocean', 'forest', 'sunset'] as const
export const maxSeries = 10
const column = z.string().min(1).max(512)
export const chartSpec = z.strictObject({
  title: z.string().trim().min(1).max(160),
  kind: z.enum(kinds),
  x: column,
  y: column.describe('Measure. Omit for row count or histogram.').optional(),
  series: z
    .array(column)
    .max(maxSeries - 1)
    .describe('Additional numeric measures alongside y.')
    .optional(),
  splitBy: column
    .describe('One series per distinct value. Requires grouping, up to 10 values.')
    .optional(),
  aggregate: z
    .enum(aggregates)
    .describe(
      'Group by X. none keeps each row. count counts all rows. distinct counts non-null values of y.',
    )
    .optional(),
  bucket: z
    .enum(buckets)
    .describe('UTC time interval for an ISO date X. Requires grouping.')
    .optional(),
  order: z
    .enum(orders)
    .describe(
      'Sort after aggregation. Value order uses the first measure, or total across split series.',
    )
    .optional(),
  limit: z.int().min(1).max(2000).describe('Show the first N points after sorting.').optional(),
  stacked: z.boolean().describe('Stack bar or area series.').optional(),
  bins: z.int().min(2).max(80).describe('Histogram bin count.').optional(),
  format: z.enum(formats).describe('Percent expects a fraction, e.g. 0.25 for 25%.').optional(),
  palette: z.enum(palettes).optional(),
})
export type ChartSpec = z.infer<typeof chartSpec>
export type ChartKind = ChartSpec['kind']
export type ChartData = { columns: string[]; rows: Record<string, unknown>[] }
export type ChartPoint = {
  label: string
  x: number | null
  values: (number | null)[]
  rows: number[]
}
export type Plot = {
  points: ChartPoint[]
  labels: string[]
  seriesKeys?: string[]
  omitted: number
  skipped: number
}

export function numeric(value: unknown) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string' || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim()))
    return null
  return Number.isFinite(Number(value)) ? Number(value) : null
}
function cell(row: Record<string, unknown>, field: string) {
  return Object.prototype.hasOwnProperty.call(row, field) ? row[field] : undefined
}
function label(value: unknown) {
  if (value == null) return 'NULL'
  if (value === '') return '(empty)'
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}
function key(value: unknown) {
  return typeof value + ':' + JSON.stringify(value)
}
export function timeBucket(value: unknown, bucket: ChartSpec['bucket']) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}(?:[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?)?$/i.test(value)
  )
    return null
  const iso = value.replace(' ', 'T')
  const date = new Date(iso.length === 10 || /(?:Z|[+-]\d\d:?\d\d)$/i.test(iso) ? iso : iso + 'Z')
  if (
    !Number.isFinite(date.getTime()) ||
    new Date(iso.slice(0, 10)).toISOString().slice(0, 10) !== iso.slice(0, 10)
  )
    return null
  if (bucket === 'week') date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
  const day = date.toISOString().slice(0, 10)
  if (bucket === 'year') return day.slice(0, 4)
  if (bucket === 'quarter') return day.slice(0, 4) + ' Q' + (1 + Math.floor(date.getUTCMonth() / 3))
  if (bucket === 'month') return day.slice(0, 7)
  return day
}

function measure(
  data: ChartData,
  rows: number[],
  column: string,
  aggregate: ChartSpec['aggregate'],
) {
  if (aggregate === 'count') return rows.length
  const cells = rows.map((i) => cell(data.rows[i], column))
  if (aggregate === 'distinct') return new Set(cells.filter((v) => v != null).map(key)).size
  const values = cells.map(numeric).filter((n): n is number => n !== null)
  if (!values.length) return null
  if (aggregate === 'min') return values.reduce((a, b) => Math.min(a, b))
  if (aggregate === 'max') return values.reduce((a, b) => Math.max(a, b))
  if (aggregate === 'median') {
    values.sort((a, b) => a - b)
    const mid = Math.floor(values.length / 2)
    return values.length % 2 ? values[mid] : values[mid - 1] / 2 + values[mid] / 2
  }
  const total = values.reduce((a, b) => a + b, 0)
  return aggregate === 'avg' ? total / values.length : total
}

export function circular(kind: ChartKind) {
  return kind === 'pie' || kind === 'doughnut'
}
export function canStack(kind: ChartKind) {
  return kind === 'bar' || kind === 'horizontal' || kind === 'area'
}

function histogram(data: ChartData, s: ChartSpec): Plot {
  const nums = data.rows.map((r) => numeric(cell(r, s.x)))
  let min = Infinity,
    max = -Infinity,
    count = 0
  for (const n of nums)
    if (n !== null) {
      min = Math.min(n, min)
      max = Math.max(n, max)
      count++
    }
  if (!count) throw new Error('Choose a numeric X column for a histogram.')
  const bins = min === max ? 1 : (s.bins ?? Math.min(40, Math.ceil(Math.sqrt(count))))
  const step = (max - min) / bins
  if (!Number.isFinite(step)) throw new Error('The numeric range is too large for a histogram.')
  const edge = (i: number) =>
    i === 0 ? min : i === bins ? max : Number((min + i * step).toPrecision(15))
  const points = Array.from(
    { length: bins },
    (_, i): ChartPoint => ({
      label:
        bins === 1
          ? String(min)
          : '[' + edge(i) + ', ' + edge(i + 1) + (i === bins - 1 ? ']' : ')'),
      x: edge(i),
      rows: [],
      values: [0],
    }),
  )
  nums.forEach((v, i) => {
    if (v === null) return
    const point = points[step ? Math.min(bins - 1, Math.floor((v - min) / step)) : 0]
    point.rows.push(i)
    point.values[0] = point.rows.length
  })
  return { points, labels: ['Rows'], skipped: nums.length - count, omitted: 0 }
}

export function buildPlot(data: ChartData, s: ChartSpec): Plot {
  const { kind, x, y, splitBy, aggregate = 'none', bucket = 'none', series = [] } = s
  const grouped = aggregate !== 'none'
  const fields = y ? [y, ...series] : []
  if (!data.rows.length) throw new Error('No rows to chart.')
  for (const field of [x, ...fields, ...(splitBy ? [splitBy] : [])])
    if (!data.columns.includes(field))
      throw new Error('Unknown chart column “' + field + '”. Use exact column names.')
  if (kind === 'histogram') {
    if (
      y ||
      grouped ||
      bucket !== 'none' ||
      splitBy ||
      series.length ||
      s.stacked ||
      s.limit ||
      (s.order && s.order !== 'input')
    )
      throw new Error('A histogram uses numeric X and bins only.')
    return histogram(data, s)
  }
  if (s.bins !== undefined) throw new Error('Bins apply only to histograms.')
  if (!y && aggregate !== 'count') throw new Error('Choose Y or use count for row counts.')
  if (aggregate === 'count' && series.length)
    throw new Error('Row counts have no additional measures.')
  if (new Set(fields).size !== fields.length) throw new Error('Choose different measures.')
  if ((splitBy || bucket !== 'none') && !grouped)
    throw new Error('Choose an aggregation to group by series or date.')
  if ((circular(kind) || kind === 'scatter') && (series.length || splitBy))
    throw new Error('Choose one measure for this chart.')
  if (kind === 'scatter' && (grouped || bucket !== 'none'))
    throw new Error('Scatter plots use numeric X and Y without grouping.')
  if (splitBy && series.length) throw new Error('Use either splitBy or additional measures.')
  if (s.stacked && !canStack(kind)) throw new Error('Use bar, horizontal or area for stacking.')
  if (aggregate !== 'count' && aggregate !== 'distinct')
    for (const field of fields)
      if (!data.rows.some((r) => numeric(cell(r, field)) !== null))
        throw new Error('No numeric values in “' + field + '”. Use count or distinct instead.')

  const order = s.order ?? (bucket === 'none' ? 'input' : 'x_asc')
  const limit = s.limit ?? 2000
  let omitted = 0
  const categories = new Map<string, string>()
  const groups = new Map<string, { name: unknown; rows: number[] }>()
  let skipped = 0
  data.rows.forEach((row, i) => {
    const value = bucket === 'none' ? cell(row, x) : timeBucket(cell(row, x), bucket)
    if (
      (bucket !== 'none' && value === null) ||
      (kind === 'scatter' && (numeric(value) === null || numeric(cell(row, y!)) === null))
    ) {
      skipped++
      return
    }
    if (!grouped && order === 'input' && groups.size >= limit) {
      omitted++
      return
    }
    const id = grouped ? key(value) : String(i)
    let group = groups.get(id)
    if (!group) {
      group = { name: value, rows: [] }
      groups.set(id, group)
    }
    group.rows.push(i)
    if (splitBy) {
      categories.set(key(cell(row, splitBy)), label(cell(row, splitBy)))
      if (categories.size > maxSeries)
        throw new Error('Choose a breakdown with at most ' + maxSeries + ' values.')
    }
  })
  if (!groups.size)
    throw new Error(
      kind === 'scatter' ? 'Choose two numeric axes.' : 'Choose an ISO date or timestamp for X.',
    )
  const labels = splitBy ? [...categories.values()] : aggregate === 'count' ? ['Rows'] : fields
  const points: ChartPoint[] = []
  for (const { name, rows } of groups.values()) {
    const values = splitBy
      ? [...categories.keys()].map((c) => {
          const indices = rows.filter((i) => key(cell(data.rows[i], splitBy)) === c)
          return indices.length ? measure(data, indices, y ?? '', aggregate) : null
        })
      : aggregate === 'count'
        ? [rows.length]
        : fields.map((f) =>
            grouped ? measure(data, rows, f, aggregate) : numeric(cell(data.rows[rows[0]], f)),
          )
    if (values.some((v) => v !== null && !Number.isFinite(v)))
      throw new Error('A calculated value is outside the numeric range.')
    points.push({ label: label(name), x: numeric(name), values, rows })
  }
  const rank = (p: ChartPoint) =>
    splitBy ? p.values.reduce<number>((sum, v) => sum + (v ?? 0), 0) : p.values[0]
  if (order !== 'input') {
    const direction = order.endsWith('desc') ? -1 : 1
    const collator = new Intl.Collator(undefined, { numeric: true })
    points.sort((a, b) => {
      if (order.startsWith('x_'))
        return (
          direction *
          (a.x !== null && b.x !== null ? a.x - b.x : collator.compare(a.label, b.label))
        )
      const left = rank(a),
        right = rank(b)
      if (left === null || right === null) return Number(left === null) - Number(right === null)
      return direction * (left - right)
    })
  }
  const shown = points.slice(0, limit)
  if (
    circular(kind) &&
    (shown.some((p) => (p.values[0] ?? 0) < 0) || !shown.some((p) => (p.values[0] ?? 0) > 0))
  )
    throw new Error(
      'Pie and doughnut charts require non-negative values and at least one positive value.',
    )
  return {
    points: shown,
    labels,
    seriesKeys: splitBy ? [...categories.keys()] : undefined,
    skipped,
    omitted: omitted + points.length - shown.length,
  }
}

export function sourceRows(
  data: ChartData,
  s: ChartSpec,
  plot: Plot,
  point: number,
  dataset?: number,
) {
  const indices = plot.points[point]?.rows ?? []
  const group = dataset !== undefined ? plot.seriesKeys?.[dataset] : undefined
  return indices
    .map((i) => data.rows[i])
    .filter((row) => !s.splitBy || group === undefined || key(cell(row, s.splitBy)) === group)
}
