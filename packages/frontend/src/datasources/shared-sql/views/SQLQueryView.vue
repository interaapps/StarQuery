<script setup lang="ts">
import { useStorage } from '@vueuse/core'
import Dialog from 'primevue/dialog'
import { accountScope, preferences, remember, displayRow } from '@/services/preferences'
import { openTable } from '@/services/workspace-actions'
import { diagnosticRange } from '../intelligence'
import { loadRelations, type Relation } from '../relations'
import type { SQLTableDetails } from '@/types/sql'
import type { SqlTools } from '@/components/editors/sql-actions'
import QueryLibrary from './QueryLibrary.vue'
import PlanView from './PlanView.vue'
import TransactionMenu from './TransactionMenu.vue'
import QueryParameters from './QueryParameters.vue'
import { computed, ref, watch, onBeforeUnmount, provide } from 'vue'
import { agentSourceKey } from '@/services/agent-context'
import { registerQueryResults } from '@/services/agent-workspace'
import { useAgentStore } from '@/stores/agent-store'
import type { SQLNamespace } from '@codemirror/lang-sql'
import { useConfirm } from 'primevue/useconfirm'
import { useToast } from 'primevue/usetoast'
import { loadSqlCompletionCatalog } from '@/datasources/shared-sql/completion'
import { parseSql } from '../../../../../types/sql.mts'
import type { SQLActivityEntry } from '@/components/sql/SQLActivityPanel.vue'
import SQLEditor from '@/components/editors/SQLEditor.vue'
import GenericQueryView from '@/datasources/shared/components/GenericQueryView.vue'
import type { GenericQueryResultTable } from '@/datasources/shared/query-view'
import { createBackendClient } from '@/services/backend-api'
import { getErrorMessage } from '@/services/error-message'
import { dataSourceWritePermissionTargets } from '@/services/permissions'
import { useAuthStore } from '@/stores/auth-store.ts'
import { useWorkspaceStore } from '@/stores/workspace-store.ts'
import { useViewAction } from '../saved-sql'
import SaveSqlActions from './SaveSqlActions.vue'
import { useTabsStore } from '@/stores/tabs-store'
import type { SavedSql, SQLExecutionResult, SQLQueryTabData } from '@/types/sql'

import Button from 'primevue/button'
import { confirmProduction } from '@/services/production'

const props = defineProps<{
  tabId?: string
  data: SQLQueryTabData
}>()

const agent = useAgentStore()
provide(agentSourceKey, () => props.data)
const consoleView = ref<InstanceType<typeof GenericQueryView>>()
const editor = ref<InstanceType<typeof SQLEditor>>()
const cursor = ref({ line: 1, column: 1, selected: 0 })
const shortcut = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'
const toast = useToast()
const confirm = useConfirm()
const authStore = useAuthStore()
const workspaceStore = useWorkspaceStore()
const client = createBackendClient(props.data.serverUrl)

const scope = accountScope(props.data, authStore.currentUser?.id)
const custom = useStorage<SqlTools['custom']>('starquery.snippets.' + scope, [])
const tables = ref<SQLTableDetails[]>([])
const relations = ref<Relation[]>([])
const definition = ref<{ table: SQLTableDetails; column?: string }>()
const plan = ref<Record<string, unknown>[]>()
const transactionId = ref('')
const transactionBusy = ref(false)
const paging = ref(false)
const prefix = computed(
  () =>
    (
      ({
        postgres: 'EXPLAIN (FORMAT JSON) ',
        mysql: 'EXPLAIN FORMAT=JSON ',
        mariadb: 'EXPLAIN FORMAT=JSON ',
        sqlite: 'EXPLAIN QUERY PLAN ',
        duckdb: 'EXPLAIN ',
        cockroachdb: 'EXPLAIN ',
        clickhouse: 'EXPLAIN ',
      }) as Record<string, string>
    )[sourceType.value],
)
const tools = computed<SqlTools>(() => ({
  dialect: sourceType.value,
  explain: !!prefix.value,
  tables: tables.value,
  relations: relations.value,
  custom: custom.value.slice(),
  run: (from, explain) => runQuery(false, from, explain),
  definition: (table, column) => (definition.value = { table, column }),
}))
const restoring = computed(() => query.value.trimStart().startsWith('-- Starquery table backup'))
function approveRestore() {
  return new Promise<boolean>((resolve) =>
    confirm.require({
      header: 'Restore table backup?',
      message:
        'Run the entire SQL script on ' +
        props.data.sourceName +
        '? Only restore a trusted backup. Check that the target is empty.',
      acceptLabel: 'Restore',
      rejectLabel: 'Cancel',
      acceptClass: 'p-button-danger',
      accept: () => resolve(true),
      reject: () => resolve(false),
      onHide: () => resolve(false),
    }),
  )
}
const multiple = computed(
  () =>
    !restoring.value &&
    query.value.includes(';') &&
    parseSql(query.value, sourceType.value).length > 1,
)
const isRunning = ref(false)
const query = ref(props.data.initialQuery ?? `SELECT * FROM `)
const tabs = useTabsStore()
const saveActions = ref<InstanceType<typeof SaveSqlActions>>()
const saved = computed(() => props.data.savedSql)
const isView = computed(() => (saved.value?.kind ?? props.data.draftKind) === 'view')
const baseline = ref(query.value)
const parameters = ref<InstanceType<typeof QueryParameters>>()
const runId = ref('')
const cancelling = ref(false)
const endpoint =
  '/api/projects/' + props.data.projectId + '/sources/' + props.data.sourceId + '/query'
async function cancel(silent = false) {
  if (!runId.value || cancelling.value || sourceType.value === 'cassandra') return
  cancelling.value = true
  try {
    await client.post(endpoint + '/cancel', { queryId: runId.value })
  } catch (e) {
    if (!silent && isRunning.value)
      toast.add({
        severity: 'warn',
        summary: 'Cancellation failed',
        detail: getErrorMessage(e, 'Please retry'),
        life: 3000,
      })
  } finally {
    cancelling.value = false
  }
}
let disposed = false
onBeforeUnmount(() => {
  disposed = true
  void cancel(true)
  releasePages()
})
watch(transactionId, (value) => tabs.updateTab(tabIndex.value, { transaction: !!value }))
query.value = tabs.tabs.find((t) => t.id === props.tabId)?.draftSql ?? query.value
const dirty = computed(() => query.value !== baseline.value)
const tabIndex = computed(() => tabs.tabs.findIndex((tab) => tab.id === props.tabId))
watch(query, (value) => tabs.updateTab(tabIndex.value, { draftSql: value, dirty: dirty.value }))

function updateSaved(entry?: SavedSql) {
  baseline.value = entry?.query ?? ''
  tabs.updateTab(tabIndex.value, {
    name: entry?.name ?? 'SQL • ' + props.data.sourceName,
    data: { ...props.data, savedSql: entry, initialQuery: baseline.value, draftKind: entry?.kind },
    dirty: dirty.value,
  })
}

function onKeydown(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    if (dirty.value || !saved.value) saveActions.value?.save()
  }
}

const executedSql = ref('')
const results = ref<SQLExecutionResult[]>([])
const logs = ref<SQLActivityEntry[]>([])
const completionSchema = ref<SQLNamespace>()
const completionDefaultSchema = ref<string>()

const isSelectResult = (
  result: SQLExecutionResult,
): result is Extract<SQLExecutionResult, { type: 'SELECT' }> => result.type === 'SELECT'

const resultSets = computed(() => results.value.filter(isSelectResult))
function releasePages() {
  for (const result of resultSets.value)
    if (result.pageId)
      void client
        .post(endpoint + '/page', { pageId: result.pageId, release: true })
        .catch(() => undefined)
}
async function loadPage(pageId: string, page: number, pageSize: number) {
  const result = resultSets.value.find((r) => r.pageId === pageId)
  if (!result || paging.value) return
  paging.value = true
  try {
    const { data } = await client.post(endpoint + '/page', { pageId, page, pageSize })
    Object.assign(result, data)
  } catch (e) {
    toast.add({ severity: 'error', summary: getErrorMessage(e, 'Could not load page'), life: 4000 })
  } finally {
    paging.value = false
  }
}
const hasOutput = computed(() => results.value.length > 0)
async function exportRows(pageId: string, total: number, signal?: AbortSignal) {
  const rows: Record<string, unknown>[] = []
  for (let page = 1; rows.length < total; page++) {
    const { data } = await client.post(
      endpoint + '/page',
      { pageId, page, pageSize: 1000 },
      { signal },
    )
    if (!data.rows.length) throw new Error('Empty export page')
    rows.push(...data.rows)
  }
  return rows.map(displayRow)
}
watch(
  () => props.tabId,
  (id, _, cleanup) => {
    if (id && agent.available) cleanup(registerQueryResults(id, () => resultTables.value))
  },
  { immediate: true },
)
const resultTables = computed<GenericQueryResultTable[]>(() =>
  resultSets.value.map((result, index) => ({
    id: `result-${index + 1}`,
    title:
      saved.value?.kind === 'view' && executedSql.value === saved.value.query
        ? saved.value.name
        : `Result ${index + 1}`,
    kind: result.type,
    columns: result.columns,
    exportRows: result.pageId
      ? (signal?: AbortSignal) => exportRows(result.pageId!, result.total!, signal)
      : undefined,
    rows: result.rows.map(displayRow),
    page: result.page,
    pageSize: result.pageSize,
    total: result.total,
    pageId: result.pageId,
    exportFileBaseName: `${props.data.sourceName}-result-${index + 1}`,
    exportTableName: `result_${index + 1}`,
  })),
)
const sourceRecord = computed(() =>
  workspaceStore.dataSources.find((source) => source.id === props.data.sourceId),
)
const sourceType = computed(() => props.data.sourceType ?? sourceRecord.value?.type ?? 'mysql')
const canRunQuery = computed(() =>
  authStore.hasPermission(
    dataSourceWritePermissionTargets(props.data.projectId, props.data.sourceId),
  ),
)

const loadCompletion = async (signal: AbortSignal) => {
  if (!sourceRecord.value) return

  try {
    const catalog = await loadSqlCompletionCatalog({
      signal,
      client,
      projectId: props.data.projectId,
      sourceId: props.data.sourceId,
      source: sourceRecord.value,
    })
    if (signal.aborted) return
    tables.value = catalog.tables
    completionSchema.value = catalog.schema
    completionDefaultSchema.value = catalog.defaultSchema
  } catch {
    if (signal.aborted) return
    completionSchema.value = undefined
    completionDefaultSchema.value = undefined
  }
}

async function formatQuery() {
  const original = query.value
  const selected = editor.value?.selection()
  try {
    const { format } = await import('sql-formatter')
    const languages = {
      mysql: 'mysql',
      mariadb: 'mariadb',
      postgres: 'postgresql',
      cockroachdb: 'postgresql',
      sqlite: 'sqlite',
      duckdb: 'duckdb',
      clickhouse: 'clickhouse',
      oracle: 'plsql',
      mssql: 'transactsql',
    } as const
    const type = sourceType.value
    const language = type in languages ? languages[type as keyof typeof languages] : 'sql'
    const formatted = format(selected || original, { language, tabWidth: 2, keywordCase: 'upper' })
    if (query.value === original && selected === editor.value?.selection())
      editor.value?.replaceSelectionOrAll(formatted)
  } catch (e) {
    toast.add({
      severity: 'warn',
      summary: 'Could not format SQL',
      detail: getErrorMessage(e, 'Check the SQL syntax.'),
      life: 4000,
    })
  }
}
function openDefinition() {
  if (!definition.value) return
  openTable(props.data, definition.value.table.name)
  definition.value = undefined
}
const pending = ref(false)
const runQuery = async (all = false, at?: number, explain = false) => {
  const snapshot = query.value
  const restore = restoring.value
  const target =
    restore || all || !consoleView.value?.editorVisible
      ? { original: snapshot, from: 0 }
      : editor.value?.target(at)
  if (!target || transactionBusy.value || isRunning.value || !target.original.trim()) return
  const statements = parseSql(target.original, sourceType.value)
  if (!statements.length) return
  if (
    explain &&
    (statements.length !== 1 ||
      !prefix.value ||
      !/^\s*(?:--[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)*(?:select|with|values|update|delete|insert)\b/i.test(
        target.original,
      ))
  ) {
    toast.add({ severity: 'warn', summary: 'Select one query to explain.', life: 2800 })
    return
  }
  const sql = (explain ? prefix.value : '') + target.original
  if (!canRunQuery.value) {
    logs.value = [
      {
        id: `log-permission-${Date.now()}`,
        level: 'error',
        title: 'Permission required',
        message: 'This server account is not allowed to run SQL against this datasource.',
      },
    ]
    return
  }

  if (pending.value) return
  pending.value = true
  if (restore && (transactionId.value || !(await approveRestore()))) {
    if (transactionId.value)
      toast.add({ severity: 'warn', summary: 'End the transaction before restoring.', life: 3200 })
    pending.value = false
    return
  }
  const bindings = await parameters.value?.ask(sql, sourceType.value)
  const confirmed =
    bindings &&
    (await confirmProduction(props.data, explain ? 'Explain SQL?' : 'Run this SQL?', sql))
  pending.value = false
  if (!confirmed || disposed) return
  if (snapshot !== query.value) {
    toast.add({
      severity: 'warn',
      summary: 'SQL changed. Review the query and run again.',
      life: 3000,
    })
    return
  }
  if (isRunning.value) return
  runId.value = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
  isRunning.value = true
  const startedAt = performance.now()

  try {
    editor.value?.markError()
    const response = (
      await client.post(
        `/api/projects/${props.data.projectId}/sources/${props.data.sourceId}/query`,
        {
          query: sql,
          parameters: bindings,
          queryId: runId.value,
          transactionId: transactionId.value || undefined,
          pageSize: explain ? undefined : preferences.value.pageSize,
        },
      )
    ).data as { results: SQLExecutionResult[]; durations?: number[] }

    const durationMs = Math.round(performance.now() - startedAt)
    remember({ scope, sql, time: Date.now(), ms: durationMs, status: 'Success' })
    const first = response.results[0]
    if (explain && first?.type === 'SELECT') {
      plan.value = first.rows
      return
    }
    releasePages()
    executedSql.value = sql
    results.value = response.results
    if (disposed) {
      releasePages()
      return
    }
    if (query.value === snapshot)
      editor.value?.showStats(
        response.results.slice(0, 200).map((r, i) => {
          const count =
            r.type === 'SELECT' ? (r.total ?? r.rows.length) : (r.result?.affectedRows ?? 0)
          return {
            from: target.from + (statements[i]?.from ?? 0),
            label:
              (response.durations?.[i] ?? durationMs) +
              ' ms · ' +
              count +
              (count === 1 ? ' row' : ' rows'),
          }
        }),
      )
    logs.value = response.results.slice(0, 500).map((result, index) => {
      const runtime = response.durations?.[index] ?? durationMs
      const statementSql = statements[index]?.original ?? sql.trim()
      if (result.type === 'SELECT') {
        return {
          id: `log-${index}`,
          statement: index + 1,
          level: 'info',
          title: 'Result set returned',
          message: `${result.total ?? result.rows.length} row(s) returned`,
          sql: statementSql,
          durationMs: runtime,
        } satisfies SQLActivityEntry
      }

      if (result.type === 'error' || result.type === 'close') {
        return {
          id: `log-${index}`,
          statement: index + 1,
          level: 'error',
          title: 'Statement failed',
          message: getErrorMessage(result.error, 'No result returned'),
          sql: statementSql,
          durationMs: runtime,
        } satisfies SQLActivityEntry
      }
      return {
        id: `log-${index}`,
        statement: index + 1,
        level: 'success',
        title: 'Statement executed',
        message: `${result.result?.affectedRows ?? 0} row(s) affected`,
        sql: statementSql,
        durationMs: runtime,
      } satisfies SQLActivityEntry
    })
  } catch (error) {
    const cancelled = (error as { response?: { data?: { cancelled?: boolean } } }).response?.data
      ?.cancelled
    const detail = getErrorMessage(error, 'The SQL query could not be executed')
    const durationMs = Math.round(performance.now() - startedAt)
    const info = (
      error as {
        response?: {
          data?: {
            transactionClosed?: boolean
            statement?: number
            position?: number
            line?: number
          }
        }
      }
    ).response?.data
    remember({
      scope,
      sql,
      time: Date.now(),
      ms: durationMs,
      status: cancelled ? 'Cancelled' : 'Error',
    })
    const failed = statements[info?.statement ?? 0]
    if (!cancelled && failed && query.value === snapshot) {
      const position =
        info?.position && explain
          ? Math.max(1, info.position - prefix.value.length)
          : info?.position
      editor.value?.markError({
        ...diagnosticRange(
          snapshot,
          target.from + failed.from,
          failed.original,
          { ...info, position },
          detail,
        ),
        message: detail,
      })
    }
    if (info?.transactionClosed) {
      transactionId.value = ''
      toast.add({
        severity: 'warn',
        summary: 'Transaction closed',
        detail: 'The next run will use auto-commit.',
        life: 5000,
      })
    }
    releasePages()
    results.value = []
    logs.value = [
      {
        id: `log-error-${Date.now()}`,
        level: 'error',
        title: cancelled ? 'Query cancelled' : 'Query failed',
        message: detail,
        sql: sql.trim() || undefined,
        durationMs,
      },
    ]

    toast.add({
      severity: cancelled ? 'info' : 'error',
      summary: cancelled ? 'Query cancelled' : 'Query failed',
      detail,
      life: 2600,
    })
  } finally {
    runId.value = ''
    isRunning.value = false
  }
}

// Only an explicit sidebar action can start a saved view. Never auto-run
// a restored tab, an edited draft, a selection or a script.
useViewAction().on(({ tabId, run }) => {
  if (props.tabId !== tabId || !consoleView.value || saved.value?.kind !== 'view') return
  const preview = run && !dirty.value
  consoleView.value.editorVisible = !preview
  if (preview) void runQuery(true)
})

watch(
  sourceRecord,
  async (source, _, cleanup) => {
    if (!source) return
    const controller = new AbortController()
    cleanup(() => controller.abort())
    void loadRelations(client, source, canRunQuery.value, controller.signal).then((result) => {
      if (!controller.signal.aborted) relations.value = result.links
    })
    await loadCompletion(controller.signal)
  },
  { immediate: true },
)
</script>

<template>
  <GenericQueryView
    :dialect="sourceType"
    :source-name="props.data.sourceName"
    :console-label="isView ? 'Virtual view' : saved ? 'Script' : 'SQL Console'"
    ref="consoleView"
    @keydown.capture="onKeydown"
    :run-button-label="
      restoring
        ? 'Review restore'
        : cursor.selected && consoleView?.editorVisible
          ? 'Run selection'
          : isView && saved && !dirty
            ? 'Refresh view'
            : multiple
              ? 'Run current'
              : 'Run query'
    "
    :logs-initially-visible="false"
    :editor-initial-height="240"
    :paging="paging"
    @page="loadPage"
    :run-button-disabled="transactionBusy || pending || !canRunQuery || !query.trim()"
    :is-running="isRunning"
    :warning-message="
      restoring
        ? 'Restore script · Review the SQL before applying it to an empty target. The entire script will run.'
        : !canRunQuery
          ? 'Running SQL requires write access to this datasource.'
          : null
    "
    editor-title="Editor"
    :result-tables="resultTables"
    :has-output="hasOutput"
    empty-state-message="Run a query from the selected datasource to inspect one or more result sets here."
    :logs="logs"
    empty-log-message="No query logs yet."
    @run="runQuery"
  >
    <template #before-run>
      <Button
        v-if="agent.available"
        text
        size="small"
        severity="secondary"
        icon="ti ti-sparkles"
        :aria-label="cursor.selected ? 'Attach selected SQL to chat' : 'Attach SQL to chat'"
        v-tooltip.bottom="cursor.selected ? 'Attach selected SQL to chat' : 'Attach SQL to chat'"
        :disabled="!query.trim()"
        @click="agent.add(data, { kind: 'sql', text: editor?.selection() || query })"
      />
      <QueryLibrary
        v-model="custom"
        :scope="scope"
        :data="data"
        @insert="editor?.insertSnippet($event)"
      />
      <Button
        v-if="prefix && !preferences.inline && !restoring"
        text
        size="small"
        severity="secondary"
        label="Explain"
        @click="runQuery(false, undefined, true)"
      />
      <TransactionMenu
        v-if="
          canRunQuery &&
          ['postgres', 'mysql', 'mariadb', 'sqlite', 'duckdb', 'cockroachdb'].includes(sourceType)
        "
        :data="data"
        :endpoint="endpoint"
        :disabled="isRunning || pending || (restoring && !transactionId)"
        v-model="transactionId"
        v-model:busy="transactionBusy"
      />
    </template>
    <template v-if="isRunning && sourceType !== 'cassandra'" #header-actions>
      <Button
        label="Cancel"
        severity="danger"
        outlined
        size="small"
        icon="ti ti-player-stop"
        :loading="cancelling"
        @click="cancel()"
      />
    </template>
    <template #editor-meta>
      <span class="text-xs opacity-50 mono whitespace-nowrap"
        >Ln {{ cursor.line }}, Col {{ cursor.column }}</span
      >
      <span v-if="logs[0]?.durationMs != null" class="text-xs opacity-60 mono"
        >{{ logs[0].durationMs }} ms</span
      >
    </template>
    <template #editor-actions>
      <QueryParameters ref="parameters" />
      <SaveSqlActions
        v-if="canRunQuery"
        ref="saveActions"
        :data="data"
        :query="query"
        :dirty="dirty"
        @saved="updateSaved"
        @removed="updateSaved()"
      />
      <Button
        v-if="!restoring && (cursor.selected || multiple) && consoleView?.editorVisible"
        text
        size="small"
        severity="secondary"
        :disabled="!canRunQuery || isRunning || transactionBusy || pending"
        label="Run all"
        v-tooltip.bottom="shortcut + ' Shift Enter'"
        @click="runQuery(true)"
      />
      <Button
        v-if="consoleView?.editorVisible"
        icon="ti ti-braces"
        text
        size="small"
        severity="secondary"
        label="Format"
        v-tooltip.bottom="'Shift Alt F'"
        @click="formatQuery"
      />
    </template>
    <template #empty>
      <div class="sql-shortcut flex items-center justify-center h-full text-xs gap-3 opacity-60">
        <kbd class="mono border rounded app-border px-2 py-1">{{ shortcut }} Enter</kbd> Run
        selection or current statement
      </div>
    </template>
    <template #editor="{ height }">
      <SQLEditor
        ref="editor"
        :tools="restoring ? undefined : tools"
        @format="formatQuery"
        @submit-all="runQuery(true)"
        @cursor="cursor = $event"
        v-model="query"
        multiline
        :height="height"
        :source-type="sourceType"
        :schema="completionSchema"
        :default-schema="completionDefaultSchema"
        class="w-full"
        @submit="runQuery"
      />
    </template>
  </GenericQueryView>
  <Dialog
    :visible="!!plan"
    @update:visible="plan = undefined"
    modal
    header="Execution plan"
    class="w-[58rem] max-w-[95vw]"
  >
    <PlanView v-if="plan" :rows="plan" />
  </Dialog>
  <Dialog
    :visible="!!definition"
    @update:visible="definition = undefined"
    modal
    :header="definition?.table.name"
    class="w-[32rem] max-w-[95vw]"
  >
    <template v-if="definition">
      <div
        v-for="col in definition.table.columns"
        :key="col.name"
        :class="[
          'flex justify-between mono text-xs p-2 border-b app-border',
          col.name === definition.column ? 'bg-primary/10 text-primary' : '',
        ]"
      >
        <span>{{ col.name }} {{ col.primaryKey ? '· PK' : '' }}</span
        ><span class="opacity-60">{{ col.type }} {{ col.nullable ? '' : 'NOT NULL' }}</span>
      </div>
      <Button label="Open table" class="mt-4" size="small" @click="openDefinition" />
    </template>
  </Dialog>
</template>
