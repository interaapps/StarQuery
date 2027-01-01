import { reactive } from 'vue'
import type { GenericQueryResultTable } from '@/datasources/shared/query-view'
import type { AgentMode, AgentOutput, WorkspaceRequest, Selection } from '../../../types/agent.mts'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useTabsStore } from '@/stores/tabs-store'
import { isSqlQueryTab, isSqlTableTab } from '@/types/tabs'
import type { SQLExecutionResult, SQLTableDetails } from '@/types/sql'
import type { DataSourceResourceListing } from '@/types/datasources'
import {
  isSqlDataSource,
  supportsTableBrowser,
  supportsResourceBrowser,
} from '@/datasources/registry'
import { savedSqlApi } from '@/datasources/shared-sql/saved-sql'
import { createBackendClient } from './backend-api'
import { confirmProduction } from './production'
import { canAccess, sourceContext } from './workspace-actions'
import { agentPrefs } from './agent-settings'
import { bindWorkflows } from './agent-workflows'
import { bindInterfaces } from './agent-interfaces'
import { schemaAttachment } from './agent-context'
import { displayRow } from './preferences'

// Mounted SQL tabs supply the currently loaded page without fetching any
// additional rows or copying entire results into the agent store.
const resultPages = new Map<string, () => GenericQueryResultTable[]>()
export function registerQueryResults(tabId: string, get: () => GenericQueryResultTable[]) {
  resultPages.set(tabId, get)
  return () => {
    if (resultPages.get(tabId) === get) resultPages.delete(tabId)
  }
}

type Approval = Extract<AgentOutput, { type: 'approval' | 'interface' | 'workflow' }>
function segment(text: string) {
  if (!text || text === '.' || text === '..') throw new Error('Invalid identifier.')
  return encodeURIComponent(text)
}
function denied(): never {
  throw new Error('Unavailable for this workspace, permission or AI setting.')
}

function rowCount(count: number) {
  return count + (count === 1 ? ' row' : ' rows')
}

function sample(title: string, rows: Record<string, unknown>[], total?: number) {
  const cells: Selection = { kind: 'selection', columns: Object.keys(rows[0] ?? {}), rows: [] }
  let bytes = 0
  for (const row of rows.slice(0, agentPrefs.value.sampleRows)) {
    const masked = displayRow(row)
    bytes += new TextEncoder().encode(JSON.stringify(masked)).length
    if (bytes > 48000) break
    cells.rows.push(masked)
  }
  return { title, total, cells, returned: cells.rows.length }
}

// Only the renderer has the signed-in workspace. Resolve opaque IDs against
// the turn's original sources AND the current permissions, never a caller URL.
export function bindWorkspace(
  signal: AbortSignal,
  mode: AgentMode,
  approve: (a: Approval) => Promise<boolean>,
  options?: { completion: boolean },
) {
  const ws = useWorkspaceStore(),
    tabs = useTabsStore()
  const server = ws.currentServer,
    project = ws.currentProjectId
  if (!server || !project) return async () => denied()
  const root = '/api/projects/' + segment(project)
  const client = createBackendClient(server.url)
  const allowed = new Map(
    ws.dataSources.filter((s) => s.projectId === project && canAccess(s)).map((s) => [s.id, s]),
  )
  const prefs = { ...agentPrefs.value }
  const index = () =>
    ws.dataSources.filter(
      (s) => s.projectId === project && allowed.get(s.id)?.type === s.type && canAccess(s),
    )
  const visibleTabs = () =>
    tabs.tabs.filter(
      (t) =>
        t.data.projectId === project &&
        t.data.serverId === server.id &&
        t.data.serverUrl === server.url &&
        index().some((s) => s.id === t.data.sourceId),
    )
  const valid = () => {
    signal.throwIfAborted()
    if (
      ws.currentProjectId !== project ||
      ws.currentServer?.url !== server.url ||
      ws.currentServer?.id !== server.id
    )
      denied()
  }
  const opts = { signal, timeout: 25000 }
  const hasSource = (id: string) => index().some((s) => s.id === id)
  const workflows = bindWorkflows({ signal, valid, hasSource, mode, approve, sample })
  const interfaces = bindInterfaces({
    serverId: server.id,
    serverUrl: server.url,
    project,
    path: root + '/interfaces',
    client,
    signal,
    valid,
    hasSource,
    workflow: workflows.link,
    approve,
  })
  return async (request: WorkspaceRequest) => {
    valid()
    const { args: a, name, callId } = request
    if (['read_workflow', 'create_workflow', 'update_workflow', 'run_workflow'].includes(name))
      return workflows.call(request)
    if (['read_interface', 'create_interface', 'update_interface', 'link_workflow'].includes(name))
      return interfaces.call(request)
    if (name === 'list_workspace') {
      const [dashboards, automations] = await Promise.all([interfaces.list(), workflows.list()])
      valid()
      return {
        project: ws.currentProject?.name,
        mode,
        sources: index().map((s) => ({
          sourceId: s.id,
          name: s.name,
          type: s.type,
          tables: supportsTableBrowser(s.type),
          resources: supportsResourceBrowser(s.type),
          savedSql: canAccess(s, true) && isSqlDataSource(s.type),
          canRequestSql:
            canAccess(s, true) &&
            isSqlDataSource(s.type) &&
            prefs.allowSql &&
            agentPrefs.value.allowSql,
        })),
        tabs: visibleTabs().map((t) => ({
          tabId: t.id,
          name: t.name,
          type: t.type,
          sourceId: t.data.sourceId,
          table: isSqlTableTab(t) ? t.data.tableName : undefined,
          active: t === tabs.tabs[tabs.currentTab],
          results:
            t.id && isSqlQueryTab(t) && prefs.readRows && agentPrefs.value.readRows
              ? resultPages
                  .get(t.id)?.()
                  .map((r, i) => ({
                    result: String(i + 1),
                    title: r.title,
                    columns: r.columns,
                    loaded: r.rows.length,
                  }))
              : undefined,
        })),
        ...dashboards,
        ...automations,
        samples: prefs.readRows && agentPrefs.value.readRows,
        editors: prefs.readEditors,
      }
    }
    if (name === 'read_result') {
      if (!prefs.readRows || !agentPrefs.value.readRows || !/^\d+$/.test(a.result)) denied()
      const tab = visibleTabs().find((t) => t.id === a.tabId)
      if (!tab || !isSqlQueryTab(tab)) denied()
      const page = resultPages.get(a.tabId)?.()[Number(a.result) - 1]
      if (!page) denied()
      return sample(tab.name + ' · ' + page.title, page.rows, page.total ?? page.rows.length)
    }
    if (name === 'read_editor') {
      const tab = visibleTabs().find((t) => t.id === a.tabId)
      if (!tab || !isSqlQueryTab(tab) || !prefs.readEditors || !agentPrefs.value.readEditors)
        denied()
      return {
        name: tab.name,
        sourceId: tab.data.sourceId,
        sql: tab.draftSql ?? tab.data.initialQuery ?? '',
      }
    }
    const source = index().find((s) => s.id === a.sourceId)
    if (!source) denied()
    const base = root + '/sources/' + segment(source.id)
    if (name === 'list_resources' && supportsResourceBrowser(source.type)) {
      const { data } = await client.get<DataSourceResourceListing>(base + '/resources', {
        ...opts,
        params: { path: a.path, limit: 100 },
      })
      return {
        path: data.path,
        items: data.items.slice(0, 100).map(({ name, kind, path }) => ({ name, kind, path })),
        hasMore: data.page?.hasMore,
      }
    }
    if (!isSqlDataSource(source.type)) denied()
    if (supportsTableBrowser(source.type)) {
      if (name === 'list_tables') {
        const { data } = await client.get<{ name: string }[]>(base + '/tables', opts)
        const matches = data
          .map((t) => t.name)
          .filter((t) => t.toLowerCase().includes(a.search.toLowerCase()))
        return {
          total: matches.length,
          tables: options?.completion ? matches : matches.slice(0, 250),
        }
      }
      if (name === 'get_table_schema') {
        const { data } = await client.get<SQLTableDetails>(
          base + '/tables/' + segment(a.table),
          opts,
        )
        return schemaAttachment(data)
      }
      if (name === 'sample_rows' && prefs.readRows && agentPrefs.value.readRows) {
        const { data } = await client.get<{ rows: Record<string, unknown>[]; total: number }>(
          base + '/tables/' + segment(a.table) + '/rows',
          {
            ...opts,
            params: {
              page: 1,
              pageSize: Math.min(100, prefs.sampleRows, agentPrefs.value.sampleRows),
            },
          },
        )
        return sample(source.name + ' · ' + a.table, data.rows, data.total)
      }
    }
    const ctx = sourceContext(source)
    if (!ctx || !canAccess(source, true)) denied()
    if (name === 'list_saved_sql')
      return (await savedSqlApi(ctx).list(signal)).map(({ id, name, kind }) => ({ id, name, kind }))
    if (name === 'read_saved_sql') {
      const item = await savedSqlApi(ctx).get(segment(a.entryId), signal)
      return { name: item.name, kind: item.kind, sql: item.query }
    }
    if (name !== 'request_sql' || !prefs.allowSql || !agentPrefs.value.allowSql) denied()
    const approval = reactive<Extract<Approval, { type: 'approval' }>>({
      type: 'approval',
      callId,
      sourceId: source.id,
      sourceName: source.name,
      sql: a.sql,
      state: 'pending',
    })
    if (!(await approve(approval))) throw new Error('User declined. Do not retry.')
    valid()
    if (
      mode === 'suggest' &&
      !(await confirmProduction(ctx, 'Run this agent request and share its result?', a.sql))
    ) {
      approval.state = 'declined'
      throw new Error('Production request declined. Do not retry.')
    }
    valid()
    if (!agentPrefs.value.allowSql || !canAccess(source, true) || !index().includes(source)) {
      approval.state = 'expired'
      denied()
    }
    const queryId = crypto.randomUUID()
    const cancel = () => {
      void client.post(base + '/query/cancel', { queryId }).catch(() => {})
    }
    signal.addEventListener('abort', cancel, { once: true })
    approval.state = 'running'
    try {
      const { data } = await client.post<{ results: SQLExecutionResult[] }>(
        base + '/query',
        { query: a.sql, queryId, pageSize: Math.min(100, Math.max(25, prefs.sampleRows)) },
        { signal, timeout: 90000 },
      )
      approval.state = 'executed'
      approval.outcome = data.results
        .map((r) =>
          r.type === 'SELECT'
            ? rowCount(r.total ?? r.rows.length) + ' returned'
            : r.result?.affectedRows !== undefined
              ? rowCount(r.result.affectedRows) + ' affected'
              : r.type,
        )
        .join(' · ')
      for (const r of data.results)
        if (r.type === 'SELECT' && r.pageId)
          void client
            .post(base + '/query/page', { pageId: r.pageId, release: true })
            .catch(() => {})
      const first = data.results.find((r) => r.type === 'SELECT')
      return {
        executed: true,
        statements: data.results.map((r) =>
          r.type === 'SELECT'
            ? { rows: r.total ?? r.rows.length }
            : { affectedRows: r.result?.affectedRows },
        ),
        ...(first && prefs.readRows && agentPrefs.value.readRows
          ? sample(source.name + ' · Query result', first.rows, first.total ?? first.rows.length)
          : {}),
      }
    } catch {
      approval.state = 'unknown'
      throw new Error('Execution failed or stopped. Outcome may be unknown. Do not retry.')
    } finally {
      signal.removeEventListener('abort', cancel)
    }
  }
}
