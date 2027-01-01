import type { Layout, Page, Widget } from '../../../../types/interfaces.mts'
import type { Row } from '../analysis/result-data'
import type { SQLTableColumn } from '@/types/sql'

export const library = {
  table: ['Table', 'table', 12, 7],
  stat: ['Statistic', 'number-123', 4, 3],
  chart: ['Chart', 'chart-bar', 6, 6],
  details: ['Details', 'list-details', 5, 7],
  form: ['Form', 'forms', 6, 8],
  filter: ['Filter', 'filter', 4, 3],
  button: ['Button', 'click', 3, 2],
  kanban: ['Kanban', 'layout-kanban', 12, 8],
  gallery: ['Gallery', 'layout-grid', 12, 7],
  calendar: ['Calendar', 'calendar', 12, 10],
  image: ['Image', 'photo', 4, 5],
  json: ['JSON', 'braces', 6, 6],
  text: ['Markdown', 'markdown', 6, 4],
  group: ['Container', 'box-margin', 12, 8],
} as const
export type Kind = keyof typeof library
export type { Layout, Page, Widget }
export type Grant = 'viewer' | 'editor' | 'operator'
export type Summary = {
  id: string
  name: string
  role: Grant | 'owner'
  revision: string
  published: boolean
  editing: boolean
}
export type Entry = Summary & {
  layout: Layout
  history?: { at: string; layout: Layout }[]
  access?: Record<string, Grant>
}
export type Rows = {
  rows: Row[]
  columns: string[]
  meta?: SQLTableColumn[]
  total?: number
  error?: string
  busy?: boolean
  manual?: boolean
}
export const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? Date.now() + '-' + Math.random().toString(36).slice(2)
export function make(kind: Kind, patch: Partial<Widget> = {}): Widget {
  const [title, , width, height] = library[kind]
  return {
    id: uid(),
    kind,
    title,
    width,
    height,
    parent: '',
    source: '',
    mode: 'table',
    table: '',
    sql: '',
    saved: '',
    fields: [],
    formats: {},
    labels: {},
    limit: 100,
    sort: '',
    desc: false,
    link: '',
    from: '',
    to: '',
    filter: '',
    value: '',
    field: '',
    category: '',
    display:
      kind === 'chart' ? 'bar' : kind === 'stat' ? 'count' : kind === 'filter' ? 'search' : '',
    content: '',
    action: 'refresh',
    target: '',
    confirm: '',
    create: false,
    edit: false,
    remove: false,
    ...patch,
  }
}
export const templates = [
  'Blank',
  'Admin',
  'Table',
  'Dashboard',
  'Kanban',
  'Gallery',
  'Form',
  'Calendar',
] as const
export type Template = (typeof templates)[number]
export function generate(
  template: Template,
  source: string,
  table: string,
  columns: SQLTableColumn[],
  canWrite: boolean,
): Layout {
  const widgets: Widget[] = []
  const base = { source, table }
  const label =
    columns.find((c) => /^(name|title|email|label|customer|username|product)$/i.test(c.name))
      ?.name ||
    columns[0]?.name ||
    ''
  const category = columns.find((c) => /status|state|category|type/i.test(c.name))?.name || label
  const amount =
    columns.find(
      (c) => /int|float|real|numeric|decimal|double/i.test(c.type || '') && !c.primaryKey,
    )?.name || ''
  const date = columns.find((c) => /date|time/i.test(c.type || c.name))?.name || label
  const title = table || 'Untitled interface'
  const formats = Object.fromEntries(
    columns.flatMap((c) =>
      /status|state/i.test(c.name)
        ? [[c.name, 'badge']]
        : /date|time/i.test(c.type || '')
          ? [[c.name, 'date']]
          : [],
    ),
  )
  const grid = make('table', { ...base, title, formats, create: canWrite, edit: canWrite })
  if (template === 'Admin') {
    grid.width = 7
    grid.height = 8
    widgets.push(
      grid,
      make('details', {
        link: grid.id,
        title: 'Record details',
        formats: { ...formats },
        height: 8,
      }),
    )
  } else if (template === 'Dashboard') {
    grid.create = grid.edit = false
    widgets.push(
      make('stat', { title: 'Rows', link: grid.id }),
      make('stat', {
        title: 'Distinct ' + category,
        link: grid.id,
        field: category,
        display: 'unique',
      }),
      make('filter', { title: 'Search', width: 4 }),
      make('chart', {
        title: amount ? amount + ' by ' + label : 'Rows by ' + category,
        link: grid.id,
        field: amount,
        category: amount ? label : category,
        width: 12,
      }),
      grid,
    )
    grid.link = widgets[2].id
  } else if (template === 'Table') widgets.push(grid)
  else if (template !== 'Blank')
    widgets.push(
      make(template.toLowerCase() as Kind, {
        ...base,
        title,
        field: label,
        category: template === 'Calendar' ? date : category,
        create: canWrite,
        edit: canWrite,
      }),
    )
  return { name: title, pages: [{ id: uid(), name: 'Overview', widgets }] }
}
export function metric(rows: Row[], field: string, method: string) {
  const values = rows.map((r) => r[field]).filter((v) => v != null && v !== '')
  const numbers = values.map(Number).filter(Number.isFinite)
  if (method === 'unique') return new Set(values).size
  if (method === 'first') return values[0] ?? '—'
  if (method === 'count') return rows.length
  if (!numbers.length) return '—'
  const sum = numbers.reduce((a, b) => a + b, 0)
  return method === 'average'
    ? sum / numbers.length
    : method === 'min'
      ? Math.min(...numbers)
      : method === 'max'
        ? Math.max(...numbers)
        : sum
}
export function format(value: unknown, style?: string) {
  if (value == null) return '—'
  if (style === 'boolean') return value && value !== '0' && value !== 'false' ? 'Yes' : 'No'
  if (style === 'date' && !isNaN(Date.parse(String(value))))
    return new Date(String(value)).toLocaleDateString()
  if ((style === 'EUR' || style === 'USD' || style === 'cents') && Number.isFinite(Number(value)))
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: style === 'cents' ? 'EUR' : style,
    }).format(Number(value) / (style === 'cents' ? 100 : 1))
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}
export function matches(row: Row, field: string, term: string, exact = false) {
  if (!term) return true
  const values = field ? [row[field]] : Object.values(row)
  return values.some(
    (v) =>
      v != null &&
      (exact ? String(v) === term : format(v).toLowerCase().includes(term.toLowerCase())),
  )
}
export function moveWidget(page: Page, item: Widget, before?: Widget, parent = '') {
  if (item.id === before?.id || item.id === parent || (parent && item.kind === 'group')) return
  const widgets = page.widgets.filter((w) => w.id !== item.id)
  widgets.splice(before ? widgets.indexOf(before) : widgets.length, 0, { ...item, parent })
  page.widgets = widgets
}
