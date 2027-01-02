<script setup lang="ts">
import { preferences } from '@/services/preferences'
import { useMobileLayout } from '@/composables/useMobileLayout'
import { useAgentStore } from '@/stores/agent-store'
import { agentSourceKey, schemaAttachment } from '@/services/agent-context'
import { confirmProduction } from '@/services/production'

import { tableDraft } from '../table-draft'
import { browseSchema } from '../lookup-literal'
import { relationKey } from '../relation-context'
import { loadRelations, type Relation } from '../relations'
import { computed, onMounted, ref, watch, provide, onBeforeUnmount } from 'vue'
import type { SQLNamespace } from '@codemirror/lang-sql'
import Button from 'primevue/button'
import { buildSqlCompletionCatalog } from '@/datasources/shared-sql/completion'
import { supportsDataEditor } from '@/datasources/registry'
import {
  buildTableQuery,
  normalizeOrderByClause,
  normalizeWhereClause,
  quoteIdentifier,
} from '@/datasources/shared-sql/query'
import type { SQLActivityEntry } from '@/components/sql/SQLActivityPanel.vue'
import SQLEditor from '@/components/editors/SQLEditor.vue'
import GenericTableView from '@/datasources/shared/components/GenericTableView.vue'
import { createBackendClient } from '@/services/backend-api'
import { getErrorMessage } from '@/services/error-message'
import {
  dataSourceReadPermissionTargets,
  dataSourceWritePermissionTargets,
} from '@/services/permissions'
import { useAuthStore } from '@/stores/auth-store.ts'
import { useTabsStore } from '@/stores/tabs-store.ts'
import { useWorkspaceStore } from '@/stores/workspace-store.ts'
import { isSqlTableTab } from '@/types/tabs'
import type {
  DataSourceType,
  SQLExecutionResult,
  SQLTableColumn,
  SQLTableDetails,
  SQLTableRowDraft,
  SQLTableTabData,
} from '@/types/sql'

const props = defineProps<{
  tabId?: string
  data: SQLTableTabData
}>()

const authStore = useAuthStore()
const { mobile } = useMobileLayout()
const agent = useAgentStore()
provide(agentSourceKey, () => props.data)
const tabsStore = useTabsStore()
const workspaceStore = useWorkspaceStore()
const client = createBackendClient(props.data.serverUrl)

const isLoading = ref(true)
const isSaving = ref(false)
const tableDetails = ref<SQLTableDetails | null>(null)
const columns = ref<SQLTableColumn[]>([])
const rows = ref<SQLTableRowDraft[]>([])
const page = ref(1)
const pageSize = ref(preferences.value.pageSize)
const total = ref(0)
const whereInput = ref(props.data.whereClause ?? '')
const appliedWhereClause = ref(props.data.whereClause?.trim() ?? '')
const sortInput = ref(props.data.sortClause ?? '')
const appliedSortClause = ref(props.data.sortClause?.trim() ?? '')
const activityLogs = ref<SQLActivityEntry[]>([])
const completionSchema = ref<SQLNamespace>()
const completionDefaultSchema = ref<string>()

const pushLog = (entry: Omit<SQLActivityEntry, 'id'>) => {
  activityLogs.value = [
    {
      id: `${entry.level}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      ...entry,
    },
    ...activityLogs.value,
  ].slice(0, 20)
}

const createRowId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `row-${Date.now()}-${Math.random().toString(36).slice(2)}`

const pad = (value: number) => String(value).padStart(2, '0')

const getTemporalKind = (column: SQLTableColumn) => {
  const type = (column.type || '').toLowerCase()

  if (/\b(timestamp|datetime)\b/.test(type)) return 'datetime'
  if (/\btime\b/.test(type) && !/\b(timestamp|datetime)\b/.test(type)) return 'time'
  if (/\bdate\b/.test(type)) return 'date'

  return null
}

const formatDateValue = (value: Date, kind: 'date' | 'datetime' | 'time') => {
  if (kind === 'date') {
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
  }

  if (kind === 'time') {
    return `${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
  }

  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
}

const normalizeTemporalString = (value: string, kind: 'date' | 'datetime' | 'time') => {
  const trimmed = value.trim()
  if (!trimmed) {
    return trimmed
  }

  if (kind === 'date') {
    const dateMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/)
    return dateMatch ? `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}` : trimmed
  }

  if (kind === 'time') {
    const timeMatch = trimmed.match(/(\d{2}):(\d{2})(?::(\d{2}))?/)
    return timeMatch ? `${timeMatch[1]}:${timeMatch[2]}:${timeMatch[3] ?? '00'}` : trimmed
  }

  const isoMatch = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?$/,
  )
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]} ${isoMatch[4]}:${isoMatch[5]}:${isoMatch[6] ?? '00'}`
  }

  return trimmed
}

const normalizeCellValue = (column: SQLTableColumn, value: unknown) => {
  const kind = getTemporalKind(column)
  if (!kind) {
    return value
  }

  if (value instanceof Date) {
    return formatDateValue(value, kind)
  }

  if (typeof value === 'string') {
    return normalizeTemporalString(value, kind)
  }

  return value
}

const serializeRowForSave = (rowValues: Record<string, unknown>) =>
  Object.fromEntries(
    columns.value.map((column) => [
      column.field,
      normalizeCellValue(column, rowValues[column.field]),
    ]),
  )

const buildDraftRows = (resultRows: Record<string, unknown>[]) =>
  resultRows.map((row) =>
    tableDraft(
      createRowId(),
      row,
      columns.value,
      tableDetails.value!.primaryKeys,
      normalizeCellValue,
    ),
  )

const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))
const paginationSummary = computed(() => `${total.value} row${total.value === 1 ? '' : 's'}`)
const defaultSortColumn = computed(
  () => tableDetails.value?.primaryKeys[0] ?? tableDetails.value?.columns[0]?.name ?? null,
)
const defaultSortClause = computed(() =>
  defaultSortColumn.value
    ? `${quoteIdentifier(defaultSortColumn.value, sourceType.value)} ASC`
    : '',
)

const isGeneratedDefaultValue = (value: unknown) => {
  if (typeof value !== 'string') {
    return false
  }

  const normalized = value.trim().toLowerCase()
  return [
    'current_timestamp',
    'current_timestamp()',
    'current_date',
    'current_date()',
    'current_time',
    'current_time()',
    'localtimestamp',
    'localtimestamp()',
    'now()',
    'uuid()',
    'gen_random_uuid()',
  ].includes(normalized)
}

const shouldOmitInsertedValue = (column: SQLTableColumn, value: unknown) =>
  value == null && (column.autoIncrement === true || isGeneratedDefaultValue(column.defaultValue))
const hasPendingChanges = computed(() => rows.value.some((row) => row.state !== 'clean'))
const sourceRecord = computed(() =>
  workspaceStore.dataSources.find((source) => source.id === props.data.sourceId),
)
const configuredSchema = sourceRecord.value?.config.schema
const sourceType = computed<DataSourceType>(
  () => props.data.sourceType ?? sourceRecord.value?.type ?? 'mysql',
)
const canQueryTable = computed(() =>
  authStore.hasPermission(
    dataSourceReadPermissionTargets(props.data.projectId, props.data.sourceId),
  ),
)
const canRunSql = computed(() =>
  authStore.hasPermission(
    dataSourceWritePermissionTargets(props.data.projectId, props.data.sourceId),
  ),
)
const canEditTable = computed(
  () => canRunSql.value && supportsDataEditor(sourceType.value, workspaceStore.serverInfo),
)
const insertOnly = computed(() => tableDetails.value?.primaryKeys.length === 0)
const statusMessage = computed(() => {
  if (canEditTable.value && insertOnly.value)
    return 'No primary key. You can add rows, but existing rows are read-only.'
  if (!canRunSql.value) return null
  if (appliedWhereClause.value) {
    return `Filtered by: ${appliedWhereClause.value}`
  }

  if (appliedSortClause.value) {
    return `Sorted by: ${appliedSortClause.value}`
  }

  return null
})

const tabIndex = computed(() =>
  tabsStore.tabs.findIndex((tab) =>
    props.tabId
      ? tab.id === props.tabId
      : isSqlTableTab(tab) &&
        tab.data.sourceId === props.data.sourceId &&
        tab.data.tableName === props.data.tableName,
  ),
)

const updateTabData = (patch: Partial<SQLTableTabData>) => {
  if (tabIndex.value === -1) return

  tabsStore.updateTab(tabIndex.value, {
    data: {
      ...props.data,
      ...patch,
    },
  })
}

watch(
  hasPendingChanges,
  (dirty) => {
    if (tabIndex.value !== -1) {
      tabsStore.updateTab(tabIndex.value, { dirty })
    }
  },
  { immediate: true },
)

const links = ref<Relation[]>([])
provide(
  relationKey,
  computed(() => ({
    links: links.value.filter((l) => l.table === props.data.tableName),
    related: links.value,
    keys: tableDetails.value?.primaryKeys ?? [],
    data: props.data,
    canRun: canRunSql.value,
    schema: browseSchema(sourceType.value, sourceRecord.value?.config.schema),
    filter: (sql: string, append: boolean) => {
      whereInput.value =
        append && appliedWhereClause.value ? '(' + appliedWhereClause.value + ') AND ' + sql : sql
      void applyWhereClause()
    },
    sort: (field: string, append: boolean) => {
      const name = quoteIdentifier(field, sourceType.value)
      const current = appliedSortClause.value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const direction = current.includes(name + ' ASC') ? ' DESC' : ' ASC'
      sortInput.value = [
        ...(append ? current.filter((s) => !s.startsWith(name + ' ')) : []),
        name + direction,
      ].join(', ')
      void applySortClause()
    },
  })),
)
let controller: AbortController | undefined
onBeforeUnmount(() => controller?.abort())
async function refreshLinks() {
  const source = sourceRecord.value
  if (!source || !canRunSql.value) return
  controller?.abort()
  const request = (controller = new AbortController())
  const result = await loadRelations(client, source, true, request.signal)
  if (!request.signal.aborted)
    links.value = result.links.filter(
      (l) => l.table === props.data.tableName || l.referencedTable === props.data.tableName,
    )
}
const fetchTableDetails = async () => {
  void refreshLinks()
  const details = (
    await client.get(
      `/api/projects/${props.data.projectId}/sources/${props.data.sourceId}/tables/${encodeURIComponent(props.data.tableName)}`,
    )
  ).data as SQLTableDetails
  tableDetails.value = details
  if (sourceRecord.value) {
    const catalog = buildSqlCompletionCatalog({
      source: sourceRecord.value,
      tables: [details],
      defaultTable: details.name,
    })
    completionSchema.value = catalog.schema
    completionDefaultSchema.value = catalog.defaultSchema
  }

  if (!appliedSortClause.value && defaultSortClause.value) {
    sortInput.value = props.data.sortClause?.trim() || defaultSortClause.value
    appliedSortClause.value = props.data.sortClause?.trim() || defaultSortClause.value
  }
}

// Keep charts and the grid on the same dialect, filters and permissions.
function tableQuery(
  page: number,
  pageSize: number,
  orderByClause: string,
  whereClause: string,
  fallbackOrderByClause: string,
) {
  return buildTableQuery({
    schema: browseSchema(sourceType.value, configuredSchema),
    sourceType: sourceType.value,
    tableName: props.data.tableName,
    orderByClause,
    fallbackOrderByClause,
    page,
    pageSize,
    whereClause,
  })
}
async function readSqlPage(query: string, signal?: AbortSignal) {
  const response = (
    await client.post(
      `/api/projects/${props.data.projectId}/sources/${props.data.sourceId}/query`,
      {
        query,
      },
      { signal },
    )
  ).data as {
    results: SQLExecutionResult[]
  }

  const [countResult, rowsResult] = response.results
  if (countResult?.type !== 'SELECT' || rowsResult?.type !== 'SELECT') {
    throw new Error('The table query did not return the expected result set')
  }

  const countColumn = countResult.columns[0]
  const nextTotal = Number(countResult.rows[0]?.[countColumn] ?? 0)

  return { rowsResult, nextTotal }
}

const chartRowLimit = 50000
const chartRows = computed(() => {
  if (
    !canQueryTable.value ||
    hasPendingChanges.value ||
    isLoading.value ||
    isSaving.value ||
    total.value > chartRowLimit ||
    !defaultSortClause.value
  )
    return
  const expected = total.value
  const order = appliedSortClause.value || defaultSortClause.value
  const fallback = defaultSortClause.value
  const where = appliedWhereClause.value
  const asSql = canRunSql.value
  const path = `/api/projects/${props.data.projectId}/sources/${props.data.sourceId}/tables/${encodeURIComponent(props.data.tableName)}/rows`
  return async (signal?: AbortSignal) => {
    const rows: Record<string, unknown>[] = []
    if (asSql) {
      const { rowsResult, nextTotal } = await readSqlPage(
        tableQuery(1, expected, order, where, fallback),
        signal,
      )
      if (nextTotal !== expected || rowsResult.rows.length !== expected)
        throw new Error('Refresh the table before loading all pages.')
      return rowsResult.rows.map(serializeRowForSave)
    }
    for (let page = 1; rows.length < expected; page++) {
      const { data } = await client.get<{ rows: Record<string, unknown>[]; total: number }>(path, {
        params: { page, pageSize: 1000 },
        signal,
      })
      if (Number(data.total) !== expected || !data.rows.length)
        throw new Error('Refresh the table before loading all pages.')
      rows.push(...data.rows.map(serializeRowForSave))
    }
    return rows
  }
})

const loadRows = async (options?: {
  page?: number
  pageSize?: number
  sortClause?: string
  whereClause?: string
}) => {
  isLoading.value = true
  const startedAt = performance.now()

  const requestedPage = options?.page ?? page.value
  const requestedPageSize = options?.pageSize ?? pageSize.value
  const requestedSortClause =
    options?.sortClause ?? appliedSortClause.value ?? defaultSortClause.value
  const requestedWhereClause = options?.whereClause ?? appliedWhereClause.value
  let executedQuery: string | undefined

  try {
    if (!tableDetails.value) {
      await fetchTableDetails()
    }

    if (!tableDetails.value) {
      throw new Error('The table definition could not be loaded')
    }

    if (!canRunSql.value) {
      const table = encodeURIComponent(props.data.tableName)
      const { data } = await client.get<{ rows: Record<string, unknown>[]; total: number }>(
        `/api/projects/${props.data.projectId}/sources/${props.data.sourceId}/tables/${table}/rows`,
        { params: { page: requestedPage, pageSize: requestedPageSize } },
      )
      columns.value = tableDetails.value.columns.map((column) => ({
        ...column,
        field: column.field || column.name,
      }))
      rows.value = buildDraftRows(data.rows)
      total.value = Number(data.total)
      page.value = requestedPage
      pageSize.value = requestedPageSize
      return { ok: true, durationMs: Math.round(performance.now() - startedAt), query: undefined }
    }

    const fallbackOrderByClause = defaultSortClause.value
    if (!fallbackOrderByClause) {
      throw new Error('The table does not expose any sortable columns')
    }

    const query = tableQuery(
      requestedPage,
      requestedPageSize,
      requestedSortClause,
      requestedWhereClause,
      fallbackOrderByClause,
    )
    executedQuery = query
    const { rowsResult, nextTotal } = await readSqlPage(query)
    const visibleColumns = rowsResult.columns.length
      ? rowsResult.columns
      : tableDetails.value.columns.map((column) => column.name)

    columns.value = visibleColumns.map((columnName) => {
      const column = tableDetails.value!.columns.find((entry) => entry.name === columnName)
      return column
        ? {
            ...column,
            field: column.field || column.name,
          }
        : {
            name: columnName,
            field: columnName,
          }
    })
    rows.value = buildDraftRows(rowsResult.rows)
    total.value = Number.isFinite(nextTotal) ? nextTotal : 0
    page.value = requestedPage
    pageSize.value = Math.max(requestedPageSize, 1)
    appliedSortClause.value = normalizeOrderByClause(requestedSortClause) ?? fallbackOrderByClause
    return {
      ok: true,
      durationMs: Math.round(performance.now() - startedAt),
      query,
    }
  } catch (error) {
    const detail = getErrorMessage(error, 'The table rows could not be loaded')

    pushLog({
      level: 'error',
      title: 'Load failed',
      message: detail,
      sql: executedQuery,
      durationMs: Math.round(performance.now() - startedAt),
    })

    return {
      ok: false,
      durationMs: Math.round(performance.now() - startedAt),
      query: executedQuery,
    }
  } finally {
    isLoading.value = false
  }
}

const refreshTable = async () => {
  if (!canQueryTable.value || isLoading.value || isSaving.value || guardPendingChanges()) return
  tableDetails.value = null
  await loadRows()
}

const guardPendingChanges = () => {
  if (!hasPendingChanges.value) return false

  pushLog({
    level: 'info',
    title: 'Unsaved changes',
    message: 'Save or discard your current page before changing pagination or sorting.',
  })
  return true
}

const saveChanges = async () => {
  if (!canEditTable.value || !tableDetails.value) return
  if (
    isSaving.value ||
    !(await confirmProduction(
      props.data,
      'Save ' +
        rows.value.filter((r) => r.state !== 'clean').length +
        ' row changes to ' +
        props.data.tableName +
        '?',
    ))
  )
    return
  isSaving.value = true
  const startedAt = performance.now()

  try {
    const insertedRows = rows.value
      .filter((row) => row.state === 'new')
      .map((row) =>
        Object.fromEntries(
          columns.value.flatMap((column) =>
            !Object.prototype.hasOwnProperty.call(row.values, column.field) ||
            shouldOmitInsertedValue(column, row.values[column.field])
              ? []
              : [[column.field, normalizeCellValue(column, row.values[column.field])]],
          ),
        ),
      )

    const updatedRows = rows.value
      .filter((row) => row.state === 'modified' && row.original)
      .map((row) => {
        const changes = Object.fromEntries(
          columns.value
            .filter((column) => row.values[column.field] !== row.original?.[column.field])
            .map((column) => [column.field, normalizeCellValue(column, row.values[column.field])]),
        )

        return {
          original: row.original!,
          changes,
        }
      })

    const deletedRows = rows.value
      .filter((row) => row.state === 'deleted' && row.original)
      .map((row) => row.original!)

    const { data: saved } = await client.post<{
      inserted: number
      updated: number
      deleted: number
    }>(
      `/api/projects/${props.data.projectId}/sources/${props.data.sourceId}/tables/${encodeURIComponent(props.data.tableName)}/save`,
      {
        primaryKeys: tableDetails.value.primaryKeys,
        insertedRows,
        updatedRows,
        deletedRows,
      },
    )

    pushLog({
      level: 'success',
      title: 'Changes saved',
      message: `${saved.inserted + saved.updated + saved.deleted} row(s) saved`,
      durationMs: Math.round(performance.now() - startedAt),
    })

    await loadRows()
  } catch (error) {
    const detail = getErrorMessage(error, 'The table changes could not be saved')
    pushLog({
      level: 'error',
      title: 'Save failed',
      message: detail,
      durationMs: Math.round(performance.now() - startedAt),
    })
  } finally {
    isSaving.value = false
  }
}

const discardChanges = async () => {
  if (!canQueryTable.value) return
  await loadRows()
  pushLog({
    level: 'info',
    title: 'Changes discarded',
    message: `Reloaded ${props.data.tableName}`,
  })
}

const changePage = async (nextPage: number) => {
  if (!canQueryTable.value) return
  if (guardPendingChanges()) return
  await loadRows({
    page: Math.min(Math.max(nextPage, 1), pageCount.value),
  })
}

const changePageSize = async (nextPageSize: number) => {
  if (!canQueryTable.value) return
  if (guardPendingChanges()) return
  await loadRows({
    pageSize: nextPageSize,
    page: 1,
  })
}

const applyWhereClause = async () => {
  if (!canQueryTable.value) return
  if (guardPendingChanges()) return

  const nextWhereClause = whereInput.value.trim()
  let normalizedWhereClause = ''

  try {
    normalizedWhereClause = normalizeWhereClause(nextWhereClause) ?? ''
  } catch (error) {
    pushLog({
      level: 'error',
      title: 'Invalid WHERE filter',
      message: error instanceof Error ? error.message : 'The WHERE filter is invalid',
    })
    return
  }

  if (
    normalizedWhereClause &&
    !(await confirmProduction(props.data, 'Apply SQL filter?', normalizedWhereClause))
  )
    return
  whereInput.value = nextWhereClause
  const result = await loadRows({
    whereClause: normalizedWhereClause,
    page: 1,
  })
  if (!result.ok) return

  whereInput.value = normalizedWhereClause
  appliedWhereClause.value = normalizedWhereClause
  updateTabData({ whereClause: normalizedWhereClause || undefined })
  pushLog({
    level: 'success',
    title: 'Filter applied',
    message: normalizedWhereClause ? `WHERE ${normalizedWhereClause}` : 'Filter cleared',
    sql: result.query,
    durationMs: result.durationMs,
  })
}

const applySortClause = async () => {
  if (
    sortInput.value &&
    !(await confirmProduction(props.data, 'Apply SQL sort expression?', sortInput.value))
  )
    return
  if (!canQueryTable.value) return
  if (guardPendingChanges()) return

  let normalizedSortClause = ''

  try {
    normalizedSortClause = normalizeOrderByClause(sortInput.value) ?? defaultSortClause.value
  } catch (error) {
    pushLog({
      level: 'error',
      title: 'Invalid ORDER BY',
      message: error instanceof Error ? error.message : 'The ORDER BY clause is invalid',
    })
    return
  }

  if (!normalizedSortClause) {
    return
  }

  sortInput.value = normalizedSortClause
  const result = await loadRows({
    sortClause: normalizedSortClause,
    page: 1,
  })
  if (!result.ok) return

  appliedSortClause.value = normalizedSortClause
  updateTabData({ sortClause: normalizedSortClause || undefined })
  pushLog({
    level: 'success',
    title: 'Sort applied',
    message: `ORDER BY ${normalizedSortClause}`,
    sql: result.query,
    durationMs: result.durationMs,
  })
}

const resetSortClause = async () => {
  if (!canQueryTable.value) return
  if (guardPendingChanges()) return
  if (!defaultSortClause.value) return

  sortInput.value = defaultSortClause.value
  const result = await loadRows({
    sortClause: defaultSortClause.value,
    page: 1,
  })
  if (!result.ok) return

  appliedSortClause.value = defaultSortClause.value
  updateTabData({ sortClause: defaultSortClause.value || undefined })
  pushLog({
    level: 'info',
    title: 'Sort reset',
    message: `ORDER BY ${defaultSortClause.value}`,
    sql: result.query,
    durationMs: result.durationMs,
  })
}

const clearWhereClause = async () => {
  if (!canQueryTable.value) return
  if (guardPendingChanges()) return
  if (!whereInput.value && !appliedWhereClause.value) return

  const previousWhereInput = whereInput.value
  whereInput.value = ''
  const result = await loadRows({
    whereClause: '',
    page: 1,
  })
  if (!result.ok) {
    whereInput.value = previousWhereInput
    return
  }

  appliedWhereClause.value = ''
  updateTabData({ whereClause: undefined })
  pushLog({
    level: 'info',
    title: 'Filter cleared',
    message: 'The table filter has been removed.',
    sql: result.query,
    durationMs: result.durationMs,
  })
}

onMounted(async () => {
  if (canQueryTable.value) {
    await loadRows()
    return
  }

  isLoading.value = false
  pushLog({
    level: 'info',
    title: 'Read-only metadata access',
    message: 'This server account can inspect the table definition but cannot load rows from it.',
  })
})
</script>

<template>
  <GenericTableView
    v-model:columns="columns"
    v-model:rows="rows"
    :can-load-rows="canQueryTable"
    :can-edit="canEditTable"
    :insert-only="insertOnly"
    :is-loading="isLoading"
    :is-saving="isSaving"
    :file-base-name="`${props.data.sourceName}-${props.data.tableName}`"
    :table-name="props.data.tableName"
    :page="page"
    :page-size="pageSize"
    :page-size-options="canRunSql ? undefined : [5, 10, 15, 25, 50, 100, 200, 500, 1000]"
    :total-pages="pageCount"
    :total-rows="hasPendingChanges ? undefined : total"
    :chart-rows="chartRows"
    :pagination-summary="paginationSummary"
    :pagination-disabled="!canQueryTable"
    :can-previous-page="page > 1"
    :can-next-page="page < pageCount"
    :activity-logs="activityLogs"
    empty-log-message="No table logs yet."
    :read-warning-message="
      !canQueryTable
        ? 'This server account can inspect the schema but cannot load table rows from this datasource.'
        : null
    "
    :status-message="statusMessage"
    @refresh="refreshTable"
    @save="saveChanges"
    @discard="discardChanges"
    @update:page="changePage"
    @update:page-size="changePageSize"
  >
    <template #toolbar-actions-suffix>
      <Button
        v-if="agent.available && tableDetails"
        text
        severity="secondary"
        size="small"
        icon="ti ti-sparkles"
        aria-label="Attach table schema to chat"
        v-tooltip.bottom="'Attach table schema to chat'"
        @click="agent.add(data, schemaAttachment(tableDetails))"
      />
    </template>
    <template v-if="canRunSql" #filters>
      <div class="flex items-center gap-2 min-w-0 flex-[1.4_1_18rem]">
        <span class="text-xs uppercase tracking-[0.16em] opacity-55 mono">Where</span>
        <div
          class="flex-1 min-w-0 overflow-hidden rounded-md border app-border bg-white dark:bg-neutral-950 px-2"
        >
          <SQLEditor
            v-model="whereInput"
            class="w-full"
            placeholder="status = 'paid' AND total > 100"
            :source-type="sourceType"
            :schema="completionSchema"
            :default-schema="completionDefaultSchema"
            :default-table="props.data.tableName"
            @enter="applyWhereClause"
            @submit="applyWhereClause"
          />
        </div>
        <Button
          v-if="mobile"
          icon="ti ti-check"
          aria-label="Apply filter"
          size="small"
          text
          severity="secondary"
          :disabled="!canQueryTable"
          @click="applyWhereClause"
        />
        <Button
          icon="ti ti-x"
          aria-label="Clear filter"
          size="small"
          text
          severity="secondary"
          :disabled="!canQueryTable || (!whereInput && !appliedWhereClause)"
          @click="clearWhereClause"
        />
      </div>

      <div class="flex items-center gap-2 min-w-0 flex-[1.2_1_17rem]">
        <span class="text-xs uppercase tracking-[0.16em] opacity-55 mono">Sort</span>
        <div
          class="flex-1 min-w-0 overflow-hidden rounded-md border app-border bg-white dark:bg-neutral-950 px-2"
        >
          <SQLEditor
            v-model="sortInput"
            class="w-full"
            placeholder="created_at DESC, id ASC"
            :source-type="sourceType"
            :schema="completionSchema"
            :default-schema="completionDefaultSchema"
            :default-table="props.data.tableName"
            @enter="applySortClause"
            @submit="applySortClause"
          />
        </div>
        <Button
          icon="ti ti-check"
          aria-label="Apply sort"
          size="small"
          text
          severity="secondary"
          :disabled="!canQueryTable"
          @click="applySortClause"
        />
        <Button
          icon="ti ti-rotate-2"
          aria-label="Reset sort"
          size="small"
          text
          severity="secondary"
          :disabled="!canQueryTable || !defaultSortClause"
          @click="resetSortClause"
        />
      </div>
    </template>
  </GenericTableView>
</template>
