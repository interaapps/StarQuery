import { prepareLayout, describeLayout } from '../src/components/interfaces/agent-layout.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  generate,
  make,
  moveWidget,
  format,
  metric,
  matches,
  templates,
} from '../src/components/interfaces/model.ts'
const columns = [
  { name: 'id', primaryKey: true, type: 'int' },
  { name: 'name', type: 'text' },
  { name: 'amount', type: 'real' },
  { name: 'status', type: 'varchar' },
]
test('templates link widgets by id and never turn on deletion', () => {
  for (const t of templates) {
    const [page] = generate(t, 'db', 'orders', columns, false).pages
    assert.equal(new Set(page.widgets.map((w) => w.id)).size, page.widgets.length)
    for (const w of page.widgets) {
      assert.ok(!w.link || page.widgets.some((other) => other.id === w.link))
      assert.ok(!w.create && !w.edit && !w.remove)
    }
  }
  const [grid, details] = generate('Admin', 'db', 'orders', columns, true).pages[0].widgets
  assert.equal(grid.create, true)
  assert.equal(details.link, grid.id)
  const [count, distinct, filter, chart, table] = generate(
    'Dashboard',
    'db',
    'orders',
    columns,
    false,
  ).pages[0].widgets
  assert.equal(distinct.field, 'status')
  assert.equal(chart.field, 'amount')
  assert.equal(table.link, filter.id)
  assert.equal(count.link, table.id)
})
test('dragging a component reorders or reparents it without copying or nesting containers', () => {
  const a = make('stat'),
    b = make('chart'),
    group = make('group'),
    page = { widgets: [a, b, group] }
  moveWidget(page, b, a)
  assert.deepEqual(page.widgets, [b, a, group])
  moveWidget(page, a, undefined, group.id)
  assert.equal(page.widgets[2].parent, group.id)
  moveWidget(page, group, undefined, group.id)
  assert.equal(group.parent, '')
  assert.equal(page.widgets.length, 3)
})
test('metrics, typed search and formatting preserve zero and ignore missing values', () => {
  const rows = [{ a: 0 }, { a: '10' }, { a: null }, { a: 2 }]
  assert.equal(metric(rows, 'a', 'average'), 4)
  assert.equal(metric(rows, 'a', 'sum'), 12)
  assert.equal(metric(rows, 'a', 'unique'), 3)
  assert.equal(matches(rows[0], 'a', '0', true), true)
  assert.equal(matches(rows[1], '', '1'), true)
  assert.equal(format(false, 'boolean'), 'No')
  assert.equal(format(0), '0')
})

test('a proposed dashboard uses native defaults and connected widgets without inventing record actions', () => {
  const { layout, preview } = prepareLayout({
    name: 'Sales',
    pages: [
      {
        id: 'a',
        name: 'Overview',
        widgets: [
          { id: 'top', kind: 'group' },
          {
            id: 'revenue',
            title: 'Revenue',
            kind: 'stat',
            link: 'orders',
            field: 'amount',
            display: 'sum',
            parent: 'top',
          },
          { id: 'orders', kind: 'table', source: 'db', table: 'orders', link: 'filter' },
          { id: 'filter', kind: 'filter' },
        ],
      },
    ],
  })
  const [group, revenue, orders, filter] = layout.pages[0].widgets
  assert.equal(group.width, 12)
  assert.equal(revenue.link, orders.id)
  assert.equal(filter.display, 'search')
  assert.equal(orders.limit, 100)
  assert.equal(orders.edit, false)
  assert.ok(preview[0].widgets.every((w) => w.changed))
  const compact = describeLayout(layout).pages[0].widgets
  assert.equal(compact[2].limit, undefined)
  assert.equal(compact[1].parent, group.id)
})

test('dashboard edits preserve omitted config, merge labels, remove and reorder by ID without mutating the editor', () => {
  const old = generate('Admin', 'db', 'orders', columns, true)
  const [page] = old.pages
  const [table, details] = page.widgets
  table.labels = { name: 'Customer' }
  const before = structuredClone(old)
  const { layout, removed } = prepareLayout(
    {
      pages: [
        {
          id: page.id,
          name: 'Customers',
          widgets: [
            { id: table.id, labels: { amount: 'Cost' } },
            { id: 'header', kind: 'text' },
          ],
          removeWidgets: [details.id],
          widgetOrder: ['header', table.id],
        },
        { id: 'about', name: 'About' },
      ],
      pageOrder: ['about', page.id],
    },
    old,
  )
  assert.deepEqual(old, before)
  assert.equal(layout.pages[1].widgets[0].kind, 'text')
  assert.deepEqual(layout.pages[1].widgets[1], {
    ...table,
    labels: { name: 'Customer', amount: 'Cost' },
  })
  assert.equal(removed.length, 1)
  assert.deepEqual(describeLayout(layout, 'about').pages, [layout.pages[0]])
  assert.equal(prepareLayout({ removePages: ['about'] }, layout).layout.pages.length, 1)
})

test('proposals reject empty changes, colliding IDs, missing references, cycles and invalid ordering', () => {
  const old = generate('Admin', 'db', 'orders', columns, true)
  const [
    {
      id,
      widgets: [grid, detail],
    },
  ] = old.pages
  assert.throws(() => prepareLayout({}, old), /up to date/)
  for (const patch of [
    { widgets: [{ id, kind: 'text' }] },
    { removeWidgets: [grid.id] },
    { widgets: [{ id: grid.id, link: detail.id }] },
    { widgets: [{ id: grid.id, parent: detail.id }] },
    { widgets: [{ id: 'new' }] },
    { widgetOrder: [grid.id] },
    { removeWidgets: [detail.id], widgets: [{ id: detail.id }] },
  ])
    assert.throws(() => prepareLayout({ pages: [{ id, ...patch }] }, old))
  assert.throws(() => prepareLayout({ removePages: [id] }, old))
  assert.throws(() => prepareLayout({ name: 'Missing pages' }))
})
