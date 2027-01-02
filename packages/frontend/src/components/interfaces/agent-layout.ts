import { checkEndpoint, isRead, httpInputs, type HttpConfig } from '../../../../types/http.mts'
import { displays, layout as schema, type InterfaceChanges } from '../../../../types/interfaces.mts'
import { make, uid, type Layout, type Widget } from './model.ts'

function mergeItems<T extends { id: string }, P extends { id: string }>(
  items: T[],
  edits: P[] = [],
  remove: string[] = [],
  order: string[] | undefined,
  apply: (edit: P, item?: T) => T,
) {
  const result = new Map(items.map((item) => [item.id, item]))
  const ids = [...remove, ...edits.map((item) => item.id)]
  if (new Set(ids).size !== ids.length) throw new Error('Change each ID only once.')
  for (const id of remove) if (!result.delete(id)) throw new Error('Cannot remove unknown ID ' + id)
  for (const edit of edits) result.set(edit.id, apply(edit, result.get(edit.id)))
  if (!order) return [...result.values()]
  if (
    order.length !== result.size ||
    new Set(order).size !== order.length ||
    order.some((id) => !result.has(id))
  )
    throw new Error('Order must contain every final ID exactly once.')
  return order.map((id) => result.get(id)!)
}

function checkLinks(doc: Layout) {
  const pages = new Set(doc.pages.map((p) => p.id))
  for (const page of doc.pages) {
    const widgets = new Map(page.widgets.map((w) => [w.id, w]))
    for (const w of page.widgets) {
      if (w.kind === 'chart' || w.kind === 'stat' || w.kind === 'filter') {
        const options: readonly string[] = displays[w.kind]
        if (!options.includes(w.display))
          throw new Error('Choose a display for ' + w.id + ' from ' + options.join(', '))
      }
      const seen = new Set([w.id])
      let link = w.link
      while (link) {
        const next = widgets.get(link)
        if (!next || seen.has(link))
          throw new Error('Missing or circular link from ' + w.id + ' to ' + link)
        seen.add(link)
        link = next.link
      }
      if (
        w.kind === 'button' &&
        w.target &&
        (w.action === 'navigate' ? !pages.has(w.target) : widgets.get(w.target)?.kind !== 'table')
      )
        throw new Error('Invalid button target for ' + w.id)
      if (w.afterPage && !pages.has(w.afterPage))
        throw new Error('Missing destination page for ' + w.id)
    }
  }
}

export function prepareLayout(changes: InterfaceChanges, original?: Layout) {
  const removed: string[] = []
  const changed = new Set<string>()
  const pages = mergeItems(
    original?.pages ?? [],
    changes.pages,
    changes.removePages,
    changes.pageOrder,
    (patch, page) => {
      if (!patch.name && !page) throw new Error('Name required for new page ' + patch.id)
      for (const w of page?.widgets ?? [])
        if (patch.removeWidgets?.includes(w.id))
          removed.push((page?.name ?? '') + ' / ' + (w.title || w.kind))
      const widgets = mergeItems(
        page?.widgets ?? [],
        patch.widgets,
        patch.removeWidgets,
        patch.widgetOrder,
        (edit, previous) => {
          const kind = edit.kind ?? previous?.kind
          if (!kind) throw new Error('Kind required for new widget ' + edit.id)
          changed.add(edit.id)
          const base = previous ?? make(kind)
          return {
            ...base,
            kind,
            display: base.kind === kind ? base.display : make(kind).display,
            ...edit,
            formats: { ...base.formats, ...edit.formats },
            labels: { ...base.labels, ...edit.labels },
          }
        },
      )
      return { id: patch.id, name: patch.name ?? page?.name ?? '', widgets }
    },
  )
  for (const page of original?.pages ?? [])
    if (changes.removePages?.includes(page.id)) removed.push(page.name + ' (entire page)')
  const result = schema.safeParse({ name: changes.name ?? original?.name, pages })
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new Error(
      issue.path.length
        ? 'Invalid ' + issue.path.join('.') + ' — ' + issue.message
        : 'Use unique IDs across all pages and widgets. A parent must be a top-level group on the same page.',
    )
  }
  const doc = result.data
  checkLinks(doc)
  const json = JSON.stringify(doc)
  if (new TextEncoder().encode(json).length > 1024 * 1024) throw new Error('Layout exceeds 1 MiB.')
  const before = schema.safeParse(original)
  if (before.success && JSON.stringify(before.data) === json)
    throw new Error('The draft is already up to date.')
  const preview = doc.pages.map(({ id, name, widgets }) => ({
    id,
    name,
    widgets: widgets.map(({ id, kind, title, width, height, parent }) => ({
      id,
      kind,
      title,
      width,
      height,
      parent,
      changed:
        changed.has(id) ||
        (kind === 'group' && widgets.some((w) => w.parent === id && changed.has(w.id))),
    })),
  }))
  return { layout: doc, preview, removed }
}

function compact(w: Widget) {
  const defaults = make(w.kind)
  return Object.fromEntries(
    Object.entries(w).filter(
      ([k, v]) =>
        k === 'id' ||
        k === 'kind' ||
        k === 'title' ||
        JSON.stringify(defaults[k as keyof Widget]) !== JSON.stringify(v),
    ),
  )
}

// Send only layout data. Large interfaces can be read one page at a time.
export function describeLayout(doc: Layout, pageId?: string) {
  const pages = pageId ? doc.pages.filter((p) => p.id === pageId) : doc.pages
  if (!pages.length) throw new Error('Unknown page ID.')
  const result = pages.map((p) => ({ ...p, widgets: p.widgets.map(compact) }))
  if (new TextEncoder().encode(JSON.stringify(result)).length < 60000) return { pages: result }
  return {
    summaryOnly: true,
    pages: pages.map(({ id, name, widgets }) => ({
      id,
      name,
      widgets: pageId
        ? widgets.map(({ id, kind, title }) => ({ id, kind, title }))
        : widgets.length,
    })),
  }
}

export function workflowButton(
  layout: Layout,
  args: Record<string, string>,
  name: string,
  columns?: Record<string, string>,
): InterfaceChanges {
  const { pageId, widgetId, actionId, workflowId, label, link } = args
  const page = layout.pages.find((p) => p.id === pageId)
  const item = page?.widgets.find((w) => w.id === widgetId)
  if (!page || (widgetId && !item)) throw new Error('Choose a page and widget from read_interface.')
  if (!item || item.kind === 'button') {
    if (actionId) throw new Error('Only row and card actions have an actionId.')
    const same = item?.action === 'workflow' && item.workflowId === workflowId
    const context = link ?? (item?.action === 'workflow' ? item.link : '')
    const mapping =
      columns ?? (same && item?.link === context ? item?.workflowColumns : undefined) ?? {}
    return {
      pages: [
        {
          id: pageId,
          widgets: [
            {
              id: item?.id ?? uid(),
              kind: 'button',
              title: label ?? (item?.title || name),
              action: 'workflow',
              workflowId,
              workflowColumns: mapping,
              link: context,
              target: '',
              mode: 'table',
              source: '',
              sql: '',
              saved: '',
            },
          ],
        },
      ],
    }
  }
  if (link || !['table', 'gallery'].includes(item.kind))
    throw new Error(
      'Use a standalone button, table or gallery. Only standalone buttons need a link.',
    )
  const actions = [...(item.rowActions ?? [])]
  const old = actions.find((a) => a.id === actionId)
  if (actionId && !old) throw new Error('Choose an existing actionId or omit it to add a button.')
  const action = {
    id: old?.id ?? uid(),
    kind: 'workflow' as const,
    label: label ?? old?.label ?? name,
    style: old?.style ?? 'default',
    workflowId,
    columns: columns ?? (old?.workflowId === workflowId ? old?.columns : undefined),
    confirm: old?.confirm,
  }
  if (old) actions[actions.indexOf(old)] = action
  else actions.push(action)
  return { pages: [{ id: pageId, widgets: [{ id: item.id, rowActions: actions }] }] }
}

// Validate the merged widget, including partial edits that keep the original datasource.
export function checkHttpWidget(
  widget: Widget,
  resolve: (id: string) => { config: HttpConfig; writable: boolean } | undefined,
) {
  function action(sourceId?: string, endpointId?: string, values = {}, columns = {}) {
    const source = sourceId && resolve(sourceId)
    const endpoint = source && source.config.endpoints.find((e) => e.id === endpointId)
    if (!source || !endpoint || (!isRead(endpoint.method) && !source.writable))
      throw new Error('Choose an accessible HTTP endpoint for ' + widget.id)
    const names = new Set(httpInputs(source.config, endpoint).map((v) => v.name))
    for (const key of [...Object.keys(values), ...Object.keys(columns)])
      if (!names.has(key)) throw new Error('Unknown or protected HTTP variable: ' + key)
  }
  for (const a of widget.rowActions ?? [])
    if (a.kind === 'http') action(a.source, a.endpointId, {}, a.columns)
  if (widget.kind === 'button' && widget.action === 'http') {
    action(widget.source, widget.table, widget.httpVariables, widget.workflowColumns)
    return
  }
  const source = widget.source && resolve(widget.source)
  if (!source) return
  if (widget.mode !== 'resource') throw new Error('Use resource mode for HTTP widget ' + widget.id)
  const values = { ...widget.httpVariables }
  if (widget.link && widget.to) values[widget.to] = 'linked'
  checkEndpoint(source.config, widget.table, false, values)
}

// Validate only modified links so unrelated changes can still repair old dashboards.
export function workflowLinks(doc: Layout, changes: InterfaceChanges) {
  const links: { id: string; columns?: Record<string, string> }[] = []
  for (const patch of changes.pages ?? []) {
    const page = doc.pages.find((p) => p.id === patch.id)!
    for (const edit of patch.widgets ?? []) {
      const w = page.widgets.find((w) => w.id === edit.id)!
      if (edit.rowActions?.length) {
        if (!['gallery', 'table'].includes(w.kind))
          throw new Error('Row actions require a gallery or table.')
        if (new Set(edit.rowActions.map((a) => a.id)).size !== edit.rowActions.length)
          throw new Error('Use unique row button IDs.')
        for (const a of edit.rowActions)
          if (a.kind === 'workflow') {
            if (!a.workflowId) throw new Error('Choose a workflow for ' + a.label)
            links.push({ id: a.workflowId, columns: a.columns })
          }
      }
      if (
        w.action === 'workflow' &&
        [edit.action, edit.link, edit.workflowId, edit.workflowColumns, edit.kind].some(
          (v) => v !== undefined,
        )
      ) {
        if (w.kind !== 'button' || !w.workflowId) throw new Error('Choose a workflow for a button.')
        if (
          w.link &&
          !page.widgets.some((t) => t.id === w.link && ['table', 'gallery'].includes(t.kind))
        )
          throw new Error('Use a table or gallery as row context.')
        if (!w.link && Object.values(w.workflowColumns ?? {}).some(Boolean))
          throw new Error('Select a row context for column mappings.')
        links.push({ id: w.workflowId, columns: w.workflowColumns })
      }
    }
  }
  return links
}
