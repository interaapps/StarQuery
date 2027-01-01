import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPlot, sourceRows, chartSpec, timeBucket, numeric } from '../../types/chart.mts'
import { suggestChart, formatter } from '../src/components/analysis/chart-options.ts'
import { transcript } from '../src/services/agent-history.ts'

const data = (rows) => ({ columns: Object.keys(rows[0]), rows })
const spec = { title: 'Sales', kind: 'bar', x: 'country', y: 'amount' }
const sales = data([
  { country: 'DE', region: 'East', amount: '7', cost: 2 },
  { country: 'DE', region: 'West', amount: 3, cost: 1 },
  { country: 'CH', region: 'West', amount: 50, cost: null },
  { country: 'DE', region: 'East', amount: null, cost: 5 },
])

test('aggregation and top N use the whole input, not a prefix', () => {
  const source = data([
    ...Array(2200).fill({ country: 'DE', amount: 1 }),
    { country: 'CH', amount: 2600 },
  ])
  const config = { ...spec, aggregate: 'sum', order: 'value_desc', limit: 1 }
  const plot = buildPlot(source, config)
  assert.equal(plot.omitted, 1)
  assert.equal(plot.points[0].label, 'CH')
  assert.deepEqual(plot.points[0].values, [2600])
  assert.deepEqual(sourceRows(source, config, plot, 0), [source.rows.at(-1)])
  const raw = buildPlot(source, spec)
  assert.equal(raw.points.length, 2000)
  assert.equal(raw.omitted, 201)
})
test('numeric fields ignore nulls for aggregates and retain gaps in raw series', () => {
  assert.equal(numeric(' 1.4e2 '), 140)
  for (const v of [false, null, Infinity, '', '12 USD', '0x10', '1e400'])
    assert.equal(numeric(v), null)
  const config = { ...spec, series: ['cost'] }
  assert.deepEqual(buildPlot(sales, config).points[3].values, [null, 5])
  for (const [aggregate, result] of Object.entries({
    sum: [10, 8],
    avg: [5, 8 / 3],
    median: [5, 2],
    min: [3, 1],
    max: [7, 5],
  })) {
    const plot = buildPlot(sales, { ...config, aggregate })
    assert.deepEqual(plot.labels, ['amount', 'cost'])
    assert.deepEqual(plot.points[0].values, result)
    assert.equal(plot.points[1].values[1], null)
  }
  assert.deepEqual(
    buildPlot(sales, { ...spec, y: 'region', aggregate: 'distinct' }).points[0].values,
    [2],
  )
  assert.deepEqual(
    buildPlot(sales, { ...spec, y: undefined, aggregate: 'count' }).points[0].values,
    [3],
  )
})
test('a point drills into the correct category and series after sorting', () => {
  const config = {
    ...spec,
    kind: 'area',
    splitBy: 'region',
    aggregate: 'sum',
    order: 'value_desc',
    stacked: true,
  }
  const plot = buildPlot(sales, config)
  assert.deepEqual(plot.labels, ['East', 'West'])
  assert.deepEqual(
    plot.points.map((p) => p.values),
    [
      [null, 50],
      [7, 3],
    ],
  )
  assert.deepEqual(sourceRows(sales, config, plot, 1, 1), [sales.rows[1]])
  assert.equal(sourceRows(sales, config, plot, 1).length, 3)
  assert.deepEqual(sourceRows(sales, config, plot, 0, 0), [])
})
test('calendar buckets use ISO dates in UTC and weeks starting Monday', () => {
  assert.equal(timeBucket('2026-01-01', 'week'), '2025-12-29')
  assert.equal(timeBucket('2026-04-02 12:45:59', 'quarter'), '2026 Q2')
  assert.equal(timeBucket('2026-01-01T00:01:00+02:00', 'year'), '2025')
  assert.equal(timeBucket('2025-02-29', 'day'), null)
  const input = data(['2025-04-20', '2025-03-05', 'invalid', '2025-04-01'].map((day) => ({ day })))
  const p = buildPlot(input, {
    title: 'Orders',
    kind: 'line',
    x: 'day',
    bucket: 'month',
    aggregate: 'count',
  })
  assert.deepEqual(
    p.points.map((row) => [row.label, row.values[0]]),
    [
      ['2025-03', 1],
      ['2025-04', 2],
    ],
  )
  assert.equal(p.skipped, 1)
})
test('histogram includes the maximum and handles constant data and non-numeric cells', () => {
  const config = { title: 'Price distribution', kind: 'histogram', x: 'n', bins: 2 }
  const p = buildPlot(data([0, 5, '10', null, 'bad'].map((n) => ({ n }))), config)
  assert.deepEqual(
    p.points.map((row) => row.rows),
    [[0], [1, 2]],
  )
  assert.equal(p.skipped, 2)
  assert.equal(buildPlot(data([{ n: 3 }, { n: 3 }]), config).points[0].values[0], 2)
  assert.throws(() => buildPlot(data([{ n: null }]), config), /numeric/)
})
test('scatter requires numeric pairs, category-only data can use counts', () => {
  const p = buildPlot(sales, { ...spec, kind: 'scatter', x: 'cost' })
  assert.deepEqual(
    p.points.map((row) => [row.x, row.values[0]]),
    [
      [2, 7],
      [1, 3],
    ],
  )
  assert.equal(p.skipped, 2)
  const countries = data([{ country: 'DE' }, { country: 'DE' }, { country: 'CH' }])
  assert.equal(suggestChart(countries).aggregate, 'count')
  assert.equal(suggestChart(data([{ n: 1 }])).kind, 'histogram')
  assert.equal(suggestChart(data([{ id: 3, day: '2025-01-01', amount: 12 }])).kind, 'line')
  assert.equal(suggestChart(sales).aggregate, 'sum')
  assert.match(formatter('percent').format(0.21), /21/)
})
test('misleading combinations and unknown columns are rejected', () => {
  for (const patch of [
    { limit: 2001 },
    { limit: 0 },
    { bins: 81 },
    { kind: 'other' },
    { rows: [] },
    { series: Array(10).fill('a') },
  ]) {
    assert.equal(chartSpec.safeParse({ ...spec, ...patch }).success, false)
  }
  for (const patch of [
    { x: 'other' },
    { y: 'region' },
    { series: ['amount'] },
    { splitBy: 'region' },
    { bucket: 'month' },
    { kind: 'pie', series: ['cost'] },
    { kind: 'scatter', aggregate: 'avg' },
  ]) {
    assert.throws(() => buildPlot(sales, { ...spec, ...patch }))
  }
  assert.throws(
    () => buildPlot(data([{ country: 'A', amount: -4 }]), { ...spec, kind: 'doughnut' }),
    /non-negative/,
  )
  assert.throws(
    () =>
      buildPlot(
        data(Array.from({ length: 11 }, (_, region) => ({ country: 'A', amount: 1, region }))),
        { ...spec, splitBy: 'region', aggregate: 'sum' },
      ),
    /at most 10/,
  )
})
test('restored chart history contains chart settings without recorded values', () => {
  const history = transcript([
    {
      status: 'completed',
      prompt: 'plot',
      blocks: [
        {
          ...spec,
          type: 'chart',
          aggregate: 'median',
          cells: { rows: [{ amount: 'private' }] },
          source: 'hidden',
        },
      ],
    },
  ])
  assert.match(history, /median/)
  assert.doesNotMatch(history, /private|hidden|cells/)
})
