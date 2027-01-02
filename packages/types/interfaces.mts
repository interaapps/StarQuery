import { rowAction, columnMap, workflowInputs } from './workflows.mts'
import { z } from 'zod'

// The editor, agent and backend use the same persisted document format.
export const key = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
const name = z.string().trim().min(1).max(120)
const text = z.string()
const widget = z.object({
  id: key,
  title: text,
  width: z.int().min(1).max(12),
  height: z.int().min(1).max(24),
  kind: z.enum([
    'table',
    'chart',
    'stat',
    'details',
    'form',
    'gallery',
    'kanban',
    'calendar',
    'json',
    'image',
    'filter',
    'text',
    'button',
    'group',
  ]),
  source: text,
  mode: z.enum(['table', 'sql', 'saved', 'resource']),
  table: text,
  sql: text,
  saved: text,
  fields: z.array(text),
  formats: z.record(text, text),
  labels: z.record(text, text),
  limit: z.int().min(1).max(1000),
  sort: text,
  desc: z.boolean(),
  link: text,
  from: text,
  to: text,
  filter: text,
  value: text,
  field: text,
  category: text,
  display: text,
  content: text,
  action: text,
  httpVariables: workflowInputs.optional(),
  workflowId: text.optional(),
  workflowColumns: columnMap.optional(),
  rowActions: z.array(rowAction).max(12).optional(),
  target: text,
  confirm: text,
  afterPage: text.optional(),
  success: text.optional(),
  create: z.boolean(),
  edit: z.boolean(),
  remove: z.boolean(),
  parent: text,
})
export const layout = z
  .object({
    name,
    pages: z
      .array(
        z.object({
          id: key,
          name,
          widgets: z.array(widget).max(100),
        }),
      )
      .min(1)
      .max(40),
  })
  .refine(({ pages }) => {
    const ids = pages.flatMap((p) => [p.id, ...p.widgets.map((w) => w.id)])
    return (
      ids.length === new Set(ids).size &&
      pages.every((p) =>
        p.widgets.every(
          (w) =>
            !w.parent ||
            p.widgets.some(
              (g) => g.kind === 'group' && g.id === w.parent && !g.parent && w.kind !== 'group',
            ),
        ),
      )
    )
  })

export type Layout = z.infer<typeof layout>
export type Page = Layout['pages'][number]
export type Widget = Page['widgets'][number]

export const displays = {
  chart: ['bar', 'line', 'pie', 'doughnut'],
  stat: ['count', 'sum', 'average', 'min', 'max', 'unique', 'first'],
  filter: ['search', 'date', 'number', 'select'],
} as const

// Patches intentionally have no publication, sharing or revision fields.
const widgetPatch = widget
  .partial()
  .extend({
    id: key,
    source: text
      .describe('sourceId from list_workspace. Omit for a widget derived from link.')
      .optional(),
    mode: widget.shape.mode
      .describe('Defaults to table. SQL and saved queries require manual execution.')
      .optional(),
    link: text
      .describe(
        'Same-page widget ID. Link a table to a filter or derive other widgets from a table. Empty string disconnects.',
      )
      .optional(),
    parent: text.describe('Container group ID on this page, or empty for top level.').optional(),
    display: z.enum(['', ...displays.chart, ...displays.stat, ...displays.filter]).optional(),
    field: text.describe('Measure for stat or chart. Omit to count rows.').optional(),
    category: text.describe('Chart X axis, kanban group or calendar date column.').optional(),
    content: text
      .describe('Markdown for text, newline-separated options for select filters.')
      .optional(),
    action: z
      .enum([
        'refresh',
        'navigate',
        'set',
        'insert',
        'update',
        'delete',
        'export',
        'sql',
        'workflow',
        'download',
        'redis',
        'http',
      ])
      .optional(),
    target: text
      .describe('Target page ID for navigate or table widget ID for a record action.')
      .optional(),
    formats: z
      .record(
        text,
        z.enum([
          '',
          'badge',
          'date',
          'boolean',
          'EUR',
          'USD',
          'cents',
          'progress',
          'image',
          'json',
        ]),
      )
      .optional(),
  })
  .strict()
const pagePatch = z.strictObject({
  id: key,
  name: name.optional(),
  widgets: z.array(widgetPatch).max(100).optional(),
  removeWidgets: z.array(key).max(100).optional(),
  widgetOrder: z.array(key).max(100).describe('All final widget IDs in grid order.').optional(),
})
export const interfaceChanges = z.strictObject({
  name: name.optional(),
  pages: z.array(pagePatch).max(40).optional(),
  removePages: z.array(key).max(40).optional(),
  pageOrder: z.array(key).max(40).describe('All final page IDs in tab order.').optional(),
})
export type InterfaceChanges = z.infer<typeof interfaceChanges>
