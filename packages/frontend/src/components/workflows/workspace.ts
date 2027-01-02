import {
  blocks,
  kinds,
  isLocal,
  sourceMatches,
  writes,
  jsonBody,
  textBody,
} from '../../../../types/flow-blocks.mts'
import { isRead, requiredInputs, type HttpConfig } from '../../../../types/http.mts'
import { computed, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useAuthStore } from '@/stores/auth-store'
import { createBackendClient } from '@/services/backend-api'
import { canAccess } from '@/services/workspace-actions'
import { projectPermissionTargets } from '@/services/permissions'
import {
  isSqlDataSource,
  supportsTableBrowser,
  supportsResourceBrowser,
} from '@/datasources/registry'
import { getErrorMessage } from '@/services/error-message'
import type { DataSourceRecord } from '@/types/workspace'
import {
  checkHttpStep,
  compileFlow,
  blockParameters,
  type Step,
  type Plan,
  type Summary,
  type Entry,
  type Workflow,
} from '../../../../types/workflows.mts'
import { uid } from '../interfaces/model'

type Edit = { id?: string; seed?: Workflow; picked?: (entry: Entry) => void }
export type Run = {
  id?: string
  definition?: Workflow
  row?: Record<string, unknown>
  columns?: Record<string, string>
  confirm?: string
  valid?: () => boolean
  done?: () => void
}
export const kindNames = Object.fromEntries(kinds.map((k) => [k, blocks[k][0]])) as Record<
  Step['kind'],
  string
>
export const icons = Object.fromEntries(kinds.map((k) => [k, blocks[k][1]])) as Record<
  Step['kind'],
  string
>
export function makeStep(kind: Step['kind'], source = '', query = ''): Step {
  return {
    kind,
    id: uid(),
    name: kindNames[kind],
    query: query || (kind === 'limit' ? '10' : ''),
    ...(kind === 'sort' ? { op: 'asc' } : kind === 'aggregate' ? { op: 'count' } : {}),
    ...(jsonBody(kind) ? { payload: '{}' } : textBody(kind) ? { payload: '{{value}}' } : {}),
    source,
    bindings: {},
    from: { step: 'start', port: 'next' },
    ...(kind === 'filter' ? { predicate: { test: 'equals', field: '', value: '' } } : {}),
    ...(kind === 'branch' ? { predicate: { test: 'rows', field: '', value: '' } } : {}),
  }
}
export function makeHttpStep(
  source: DataSourceRecord | undefined,
  id?: string,
  values: Record<string, unknown> = {},
  columns?: Record<string, string>,
) {
  const config = source?.type === 'http' ? (source.config as HttpConfig) : undefined
  const ep = config?.endpoints.find((e) => e.id === id)
  if (!config || !ep || !source) throw new Error('Choose an HTTP endpoint.')
  const step = makeStep(isRead(ep.method) ? 'httpRead' : 'httpWrite', source.id, ep.id)
  step.name = (ep.method + ' ' + ep.name).slice(0, 120)
  const inputs = { ...values }
  for (const name of requiredInputs(config, ep)) inputs[name] ??= '{{' + name + '}}'
  // Explicit row bindings and prompts take precedence over widget and endpoint defaults.
  for (const name of Object.keys(columns ?? {})) inputs[name] = '{{' + name + '}}'
  step.payload = JSON.stringify(inputs, null, 2)
  return step
}

export const useWorkflows = defineStore('workflows', () => {
  const ws = useWorkspaceStore(),
    auth = useAuthStore()
  const scope = computed(() =>
    JSON.stringify([
      ws.currentServerId,
      ws.currentServer?.url,
      ws.currentProjectId,
      auth.currentUser?.id,
    ]),
  )
  const canEdit = computed(
    () =>
      !!ws.currentProjectId &&
      auth.hasPermission(projectPermissionTargets(ws.currentProjectId, 'manage', 'write')),
  )
  const sources = computed(() =>
    ws.dataSources.filter((s) => s.projectId === ws.currentProjectId && canAccess(s)),
  )
  function accepts(kind: Step['kind'], s: DataSourceRecord) {
    if (isLocal(kind) || !sourceMatches(kind, s.type) || (writes(kind) && !canAccess(s, true)))
      return false
    if (kind === 'sql') return isSqlDataSource(s.type, ws.serverInfo) && canAccess(s, true)
    return kind === 'table'
      ? supportsTableBrowser(s.type, ws.serverInfo)
      : supportsResourceBrowser(s.type, ws.serverInfo)
  }
  function source(s: Step) {
    const record = sources.value.find((source) => source.id === s.source)
    if (!record || !accepts(s.kind, record))
      throw new Error('Choose an accessible datasource for “' + s.name + '”.')
    if (record.type === 'http') checkHttpStep(s, record.config)
    return record
  }
  function prepare(workflow: Workflow) {
    // Drop orphaned bindings after text edits, keep missing step references for validation.
    const copy = JSON.parse(JSON.stringify(workflow)) as Workflow
    for (const step of copy.steps) {
      const fields = blockParameters(step, isLocal(step.kind) ? '' : source(step).type)
      for (const key of Object.keys(step.bindings))
        if (!fields.includes(key)) delete step.bindings[key]
    }
    return compileFlow(copy, (s) => source(s).type)
  }
  const edit = shallowRef<Edit>()
  const run = shallowRef<Run>()
  const list = ref<Summary[]>([])
  const error = ref('')
  const version = ref(0)
  const refresh = () => version.value++
  const api = computed(() => {
    if (!ws.currentServer || !ws.currentProjectId) return
    const serverScope = scope.value
    const client = createBackendClient(ws.currentServer.url)
    const url = '/api/projects/' + ws.currentProjectId + '/workflows'
    return {
      async list(signal: AbortSignal) {
        return (await client.get<Summary[]>(url, { signal })).data
      },
      async get(id: string, signal: AbortSignal) {
        if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('Choose a workflow.')
        return (await client.get<Entry>(url + '/' + id, { signal })).data
      },
      async save({ workflow: definition, inputs }: Plan, entry?: Entry, signal?: AbortSignal) {
        const result = entry
          ? await client.put<Entry>(
              url + '/' + entry.id,
              { definition, revision: entry.revision },
              { signal },
            )
          : await client.post<Entry>(url, { definition }, { signal })
        if (scope.value === serverScope) {
          const { id, revision } = result.data
          const { name, description, steps } = definition
          list.value = [
            ...list.value.filter((s) => s.id !== id),
            { id, revision, name, description, count: steps.length, inputs },
          ]
          refresh()
        }
        return result.data
      },
      async remove(entry: Entry) {
        await client.delete(url + '/' + entry.id, { data: { revision: entry.revision } })
        if (scope.value === serverScope)
          list.value = list.value.filter((item) => item.id !== entry.id)
        refresh()
      },
    }
  })
  watch(
    scope,
    () => {
      list.value = []
      edit.value = undefined
      run.value = undefined
    },
    { flush: 'sync' },
  )
  watch(
    [scope, version],
    async (_, __, cleanup) => {
      error.value = ''
      const ctrl = new AbortController()
      cleanup(() => ctrl.abort())
      if (!api.value) return
      try {
        const data = await api.value.list(ctrl.signal)
        if (!ctrl.signal.aborted) list.value = data
      } catch (e) {
        if (!ctrl.signal.aborted) error.value = getErrorMessage(e, 'Could not load workflows.')
      }
    },
    { immediate: true },
  )
  return { scope, list, error, api, refresh, edit, run, sources, canEdit, source, accepts, prepare }
})
