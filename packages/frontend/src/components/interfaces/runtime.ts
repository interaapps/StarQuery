import { checkEndpoint, type HttpConfig, type HttpResponse } from '../../../../types/http.mts'
import { computed, inject, ref, shallowReactive, type InjectionKey, type Ref } from 'vue'
import { useToast } from 'primevue/usetoast'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { createBackendClient } from '@/services/backend-api'
import { getErrorMessage } from '@/services/error-message'
import { canAccess, sourceContext } from '@/services/workspace-actions'
import { lookupFilter } from '@/datasources/shared-sql/relations'
import { supportsDataEditor } from '@/datasources/registry'
import { confirmProduction } from '@/services/production'
import type { InterfaceTab } from '@/types/tabs'
import type { SQLTableColumn } from '@/types/sql'
import type {
  DataSourceResourceListing,
  ElasticsearchSearchResult,
  MongoDbQueryResult,
} from '@/types/datasources'
import type { Row } from '../analysis/result-data'
import { matches, type Widget, type Rows, type Page, type Entry } from './model'

export const runtimeKey: InjectionKey<ReturnType<typeof createRuntime>> = Symbol('interface')
export const useRuntime = () => inject(runtimeKey)!
export const empty = (): Rows => ({ rows: [], columns: [] })
export function tablePath(name: string) {
  if (!name || name === '.' || name === '..') throw new Error('Choose a table.')
  return '/tables/' + encodeURIComponent(name)
}

export function createRuntime(
  scope: InterfaceTab,
  page: Ref<Page>,
  entry: Ref<Entry | undefined>,
  design: Ref<boolean>,
) {
  const ws = useWorkspaceStore(),
    toast = useToast()
  const client = createBackendClient(scope.serverUrl)
  const root = '/api/projects/' + scope.projectId
  const path = root + '/interfaces'
  const active = computed(
    () =>
      ws.currentServer?.id === scope.serverId &&
      ws.currentServer?.url === scope.serverUrl &&
      ws.currentProjectId === scope.projectId,
  )
  const sources = computed(() =>
    active.value
      ? ws.dataSources.filter((s) => s.projectId === scope.projectId && canAccess(s))
      : [],
  )
  const source = (w: Widget) => sources.value.find((s) => s.id === w.source)
  const base = (w: Widget) => {
    const s = source(w)
    if (!s) throw new Error('Select an available datasource.')
    return root + '/sources/' + s.id
  }
  const widget = (id: string) => page.value.widgets.find((w) => w.id === id)
  const sets = shallowReactive<Record<string, Rows>>(Object.create(null))
  const selected = shallowReactive<Record<string, Row | undefined>>(Object.create(null))
  const terms = ref<Record<string, string>>(Object.create(null))
  const pages = ref<Record<string, number>>(Object.create(null))
  const refresh = ref(0)
  const busy = ref(false)
  const canOperate = computed(
    () => !entry.value || entry.value.role === 'owner' || entry.value.role === 'operator',
  )
  function writable(w: Widget) {
    const s = source(w)
    return (
      !!s &&
      canOperate.value &&
      w.mode === 'table' &&
      canAccess(s, true) &&
      supportsDataEditor(s.type, ws.serverInfo)
    )
  }
  function notify(error: unknown) {
    toast.add({
      severity: 'error',
      summary: getErrorMessage(error, 'Operation failed'),
      life: 4500,
    })
  }
  function success(summary: string) {
    toast.add({ severity: 'success', summary, life: 2200 })
  }
  function reload() {
    refresh.value++
  }
  // The table browser permits WHERE expressions for writers only. Use its
  // dialect-aware lookup for simple scalar keys. All other matches stay local.
  function relationship(w: Widget) {
    const parent = widget(w.link),
      s = source(w)
    if (
      w.mode !== 'table' ||
      !parent ||
      parent.kind === 'filter' ||
      !s ||
      !canAccess(s, true) ||
      !/^\w+$/.test(w.to)
    )
      return
    const value = parameter(w)
    if (
      typeof value === 'number' ||
      (typeof value === 'string' &&
        /^[a-zA-Z0-9_ .@-]{1,256}$/.test(value) &&
        !value.includes('--'))
    )
      return lookupFilter(s.type, [w.to], [value])
  }
  function resolve(w: Widget, seen = new Set<string>()): Rows {
    if (seen.has(w.id)) return { ...empty(), error: 'Circular connection.' }
    seen.add(w.id)
    const parent = widget(w.link)
    const derived = !w.source && !!parent
    const upstream = parent && parent.kind !== 'filter' ? resolve(parent, seen) : undefined
    const data = (derived ? upstream : sets[w.id]) ?? empty()
    if (data.error || data.busy || data.manual) return data
    let rows = data.rows
    if (derived && parent && ['details', 'json', 'image', 'form'].includes(w.kind)) {
      const row = selected[parent.id]
      rows = row && rows.includes(row) ? [row] : []
    }
    if (
      !derived &&
      parent &&
      (w.mode === 'table' || (w.mode === 'resource' && (source(w)?.type !== 'http' || !w.to)))
    ) {
      if (parent.kind === 'filter')
        rows = rows.filter((r) =>
          matches(
            r,
            w.to,
            terms.value[parent.id] || '',
            ['select', 'number'].includes(parent.display),
          ),
        )
      else {
        const row = selected[parent.id]
        const v = row && upstream?.rows.includes(row) ? row[w.from] : undefined
        rows = rows.filter((r) => v != null && r[w.to] != null && String(r[w.to]) === String(v))
      }
    }
    if (w.filter) rows = rows.filter((r) => matches(r, w.filter, w.value, true))
    const search = terms.value[w.id]
    if (search) rows = rows.filter((r) => matches(r, '', search))
    return { ...data, rows }
  }
  function current(w: Widget) {
    const row = selected[w.id]
    return row && resolve(w).rows.includes(row) ? row : undefined
  }
  function parameter(w: Widget) {
    const parent = widget(w.link)
    return parent?.kind === 'filter'
      ? (terms.value[parent.id] ?? '')
      : parent
        ? current(parent)?.[w.from]
        : undefined
  }
  async function load(w: Widget, signal: AbortSignal): Promise<Rows> {
    if (!w.source || ['button', 'filter', 'text', 'group'].includes(w.kind)) return empty()
    const url = base(w)
    if (w.mode === 'sql' || w.mode === 'saved') return { ...empty(), manual: true }
    if (w.mode === 'table') {
      if (!w.table) return empty()
      const params = {
        where: relationship(w),
        page: pages.value[w.id] || 1,
        pageSize: w.limit,
        sortBy: w.sort || undefined,
        sortDirection: w.desc ? 'desc' : 'asc',
      }
      const { data } = await client.get<{ rows: Row[]; columns: SQLTableColumn[]; total: number }>(
        url + tablePath(w.table) + '/rows',
        { params, signal },
      )
      return {
        rows: data.rows,
        meta: data.columns,
        columns: data.columns.map((c) => c.name),
        total: data.total,
      }
    }
    const type = source(w)?.type
    if (w.kind === 'image' && (type === 's3' || type === 'minio')) return empty()
    let rows: Row[], total: number | undefined
    if (type === 'http') {
      if (!w.table) return empty()
      const inputs: Record<string, unknown> = { ...w.httpVariables }
      if (w.link && w.to) {
        const value = parameter(w)
        if (value == null || value === '') return empty()
        inputs[w.to] = value
      }
      checkEndpoint(source(w)!.config as HttpConfig, w.table, false, inputs)
      const { data } = await client.post<HttpResponse>(
        url + '/http/request',
        {
          endpointId: w.table,
          variables: inputs,
          limit: w.limit,
        },
        { signal },
      )
      rows = data.rows
      total = data.total
    } else if (type === 'elasticsearch' && w.table) {
      const { data } = await client.post<ElasticsearchSearchResult>(
        url + '/elasticsearch/search',
        { index: w.table, body: {}, size: w.limit },
        { signal },
      )
      rows = data.hits.map((h) => ({ ...h.source, _id: h.id }))
      total = data.total ?? undefined
    } else if (type === 'mongodb' && w.table.includes('/')) {
      const [database, collection] = w.table.split('/')
      const { data } = await client.post<MongoDbQueryResult>(
        url + '/mongodb/query',
        { database, collection, limit: w.limit },
        { signal },
      )
      rows = data.documents.map((d) => d.document)
      total = data.total
    } else {
      const { data } = await client.get<DataSourceResourceListing>(url + '/resources', {
        params: { path: w.table, limit: w.limit },
        signal,
      })
      rows =
        data.preview?.type === 'table'
          ? data.preview.rows
          : data.preview && data.items.length === 0
            ? [
                {
                  path: data.path,
                  value: data.preview.type === 'json' ? data.preview.value : data.preview.text,
                },
              ]
            : data.items.map((i) => ({ ...i.metadata, name: i.name, path: i.path, kind: i.kind }))
    }
    return {
      rows: rows.slice(0, w.limit),
      columns: [...new Set(rows.flatMap((r) => Object.keys(r)))],
      total,
    }
  }
  async function write(
    w: Widget,
    operation: 'insert' | 'update' | 'delete',
    row: Row,
    values: Row,
    button?: Widget,
  ) {
    if (busy.value || design.value) return false
    const s = source(w),
      ctx = s && sourceContext(s)
    if (!ctx || (!writable(w) && !(button && entry.value?.role === 'operator'))) return false
    const keys = (sets[w.id]?.meta ?? []).filter((c) => c.primaryKey).map((c) => c.name)
    if (operation !== 'insert' && (!keys.length || keys.some((k) => row[k] == null)))
      throw new Error('A primary key is required.')
    const original = Object.fromEntries(keys.map((k) => [k, row[k]]))
    const action = operation + ' · ' + s.name + ' / ' + w.table
    const preview = JSON.stringify(
      {
        ...(operation === 'insert' ? {} : { key: original }),
        ...(operation === 'delete' ? {} : { values }),
      },
      null,
      2,
    )
    const url = base(w) + tablePath(w.table) + '/save'
    const snapshot = entry.value
    busy.value = true
    try {
      if (!(await confirmProduction(ctx, action, preview)) || !active.value) return false
      if (button && snapshot?.role === 'operator') {
        await client.post(path + '/' + snapshot.id + '/actions', {
          revision: snapshot.revision,
          button: button.id,
          original,
        })
      } else {
        await client.post(url, {
          primaryKeys: keys,
          insertedRows: operation === 'insert' ? [values] : [],
          updatedRows: operation === 'update' ? [{ original, changes: values }] : [],
          deletedRows: operation === 'delete' ? [original] : [],
        })
      }
      success(operation === 'delete' ? 'Record deleted' : 'Changes saved')
      reload()
      return true
    } finally {
      busy.value = false
    }
  }
  return {
    path,
    base,
    client,
    active,
    sources,
    source,
    widget,
    page,
    entry,
    design,
    sets,
    selected,
    terms,
    pages,
    refresh,
    busy,
    canOperate,
    writable,
    notify,
    success,
    reload,
    resolve,
    current,
    parameter,
    relationship,
    load,
    write,
  }
}
