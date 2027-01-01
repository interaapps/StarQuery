import {
  numeric,
  timeBucket,
  type ChartData,
  type ChartSpec,
  type ChartKind,
} from '../../../../types/chart.mts'

export const types: Record<ChartKind, [string, string]> = {
  bar: ['Columns', 'chart-bar'],
  horizontal: ['Bars', 'chart-bar'],
  line: ['Line', 'chart-line'],
  area: ['Area', 'chart-area-line'],
  pie: ['Pie', 'chart-pie'],
  doughnut: ['Donut', 'chart-donut'],
  scatter: ['Scatter', 'chart-scatter'],
  histogram: ['Histogram', 'chart-histogram'],
}
export const aggregationNames = {
  none: 'Each row',
  count: 'Count rows',
  sum: 'Sum',
  avg: 'Average',
  min: 'Minimum',
  max: 'Maximum',
  median: 'Median',
  distinct: 'Count distinct',
}
export const sortNames = {
  input: 'Original order',
  x_asc: 'X · ascending',
  x_desc: 'X · descending',
  value_desc: 'Highest first',
  value_asc: 'Lowest first',
}
export const colorSets = {
  berry: [
    '#df437e',
    '#7885ee',
    '#2db6a0',
    '#eca044',
    '#a278e3',
    '#4ca8e5',
    '#f3705e',
    '#8aba51',
    '#e67eb4',
    '#9198a9',
  ],
  ocean: [
    '#388ae8',
    '#24c2bc',
    '#7767db',
    '#64bbec',
    '#edb852',
    '#db6b99',
    '#81ad5a',
    '#9974c4',
    '#1591a0',
    '#6c93b4',
  ],
  forest: [
    '#20a67a',
    '#89bb43',
    '#e2ad3f',
    '#3592ad',
    '#70d4a3',
    '#9981e4',
    '#ea6a52',
    '#d86a9d',
    '#4eb3c7',
    '#719378',
  ],
  sunset: [
    '#ed8140',
    '#d44762',
    '#f5bd46',
    '#a871d6',
    '#598add',
    '#cf689f',
    '#45a49f',
    '#bd863e',
    '#758c9d',
    '#8bb559',
  ],
}
export function formatter(format: ChartSpec['format']) {
  const currency = format === 'USD' || format === 'EUR' || format === 'GBP'
  return new Intl.NumberFormat(undefined, {
    ...(currency
      ? { style: 'currency', currency: format }
      : format === 'percent'
        ? { style: 'percent' }
        : {}),
    notation: format === 'compact' ? 'compact' : 'standard',
    maximumFractionDigits: currency || format === 'percent' ? 2 : 4,
  })
}

export function numericFields(data: ChartData) {
  return data.columns.filter((c) => data.rows.some((row) => numeric(row[c]) !== null))
}
export function describePlot({ x, y, aggregate, bucket, kind, splitBy, series }: ChartSpec) {
  if (kind === 'histogram') return 'Distribution of ' + x
  const metrics = aggregate === 'count' ? 'Rows' : [y, ...(series ?? [])].join(', ')
  return (
    (aggregate && !['none', 'count'].includes(aggregate)
      ? aggregationNames[aggregate] + ' of '
      : '') +
    metrics +
    ' by ' +
    x +
    (bucket && bucket !== 'none' ? ' · ' + bucket + ' (UTC)' : '') +
    (splitBy ? ' · ' + splitBy : '')
  )
}
export function autoTitle(spec: ChartSpec) {
  return describePlot(spec).slice(0, 160).trim()
}
function suggestion(spec: Omit<ChartSpec, 'title'>): ChartSpec {
  return { ...spec, title: autoTitle({ ...spec, title: '' }) }
}
export function suggestChart(data: ChartData, numbers = numericFields(data)): ChartSpec {
  const columns = data.columns
  const date = columns.find(
    (c) => timeBucket(data.rows.find((r) => r[c] != null)?.[c], 'day') !== null,
  )
  const category = columns.find((c) => !numbers.includes(c) && c !== date && !/(^|_)id$/i.test(c))
  const measure = numbers.find((c) => !/(^|_)id$/i.test(c)) ?? numbers[0]
  if (columns.length === 1 && measure) return suggestion({ kind: 'histogram', x: measure })
  const x = date ?? category ?? columns.find((c) => c !== measure) ?? columns[0]
  const y = measure === x ? numbers.find((n) => n !== x) : measure
  const repeated = new Set(data.rows.map((row) => row[x])).size < data.rows.length
  if (!y || (numbers.length === 1 && /(^|_)id$/i.test(y) && category)) {
    return suggestion({ kind: 'bar', x, aggregate: 'count', order: date ? 'x_asc' : 'value_desc' })
  }
  return suggestion({
    kind: date ? 'line' : 'bar',
    x,
    y,
    aggregate: repeated ? 'sum' : 'none',
    order: date ? 'x_asc' : 'input',
  })
}
