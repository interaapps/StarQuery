<script setup lang="ts">
import { useMobileLayout } from '@/composables/useMobileLayout'
import CollectionTools from './CollectionTools.vue'
import DocumentList from '@/components/analysis/DocumentList.vue'
import ResultTools from '@/components/analysis/ResultTools.vue'
import { confirmProduction } from '@/services/production'

import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import Button from 'primevue/button'
import InputNumber from 'primevue/inputnumber'
import Message from 'primevue/message'
import { useToast } from 'primevue/usetoast'
import CollapsiblePanel from '@/components/common/CollapsiblePanel.vue'
import DataExportButton from '@/components/common/DataExportButton.vue'
import DataPaginationBar from '@/components/common/DataPaginationBar.vue'
import ResizeKnob from '@/components/ResizeKnob.vue'
import MongoDbDocumentViewer from '@/components/datasources/mongodb/MongoDbDocumentViewer.vue'
import MongoDbResultsTable from '@/components/datasources/mongodb/MongoDbResultsTable.vue'
import JsonEditor from '@/components/editors/JsonEditor.vue'
import SQLActivityPanel, { type SQLActivityEntry } from '@/components/sql/SQLActivityPanel.vue'
import {
  applyMongoDocumentToRow,
  buildMongoMutationPayload,
  DEFAULT_MONGODB_FILTER,
  DEFAULT_MONGODB_PROJECTION,
  DEFAULT_MONGODB_SORT,
  deleteMongoDbDocuments,
  buildMongoDocumentFromRow,
  getMongoDocumentIdFromRow,
  parseMongoEditorObject,
  parseMongoPath,
  replaceMongoDbDocument,
  runMongoDbQuery,
  insertMongoDbDocument,
} from '@/datasources/mongodb/browser'
import { createBackendClient } from '@/services/backend-api'
import { getErrorMessage } from '@/services/error-message'
import {
  dataSourceReadPermissionTargets,
  dataSourceWritePermissionTargets,
} from '@/services/permissions'
import { useAuthStore } from '@/stores/auth-store.ts'
import { loadDataSourceResources } from '@/datasources/shared-resource/browser'
import type {
  DataSourceBrowserTabData,
  DataSourceResourceItem,
  MongoDbQueryResult,
} from '@/types/datasources'
import type { SQLTableColumn, SQLTableRowDraft } from '@/types/sql'

const props = defineProps<{
  data: DataSourceBrowserTabData
}>()

const treeView = ref(false)
const toast = useToast()
const authStore = useAuthStore()
const client = createBackendClient(props.data.serverUrl)
const resultsTable = useTemplateRef<InstanceType<typeof MongoDbResultsTable>>('resultsTable')

const databaseName = ref('')
const collectionName = ref('')
const filterJson = ref(props.data.initialFilter ?? DEFAULT_MONGODB_FILTER)
const sortJson = ref(DEFAULT_MONGODB_SORT)
const projectionJson = ref(DEFAULT_MONGODB_PROJECTION)
const skip = ref(0)
const limit = ref(25)
const queryHeight = ref(140)
const { mobile } = useMobileLayout()
const viewerVisible = ref(!mobile.value)
const editors = { Filter: filterJson, Sort: sortJson, Projection: projectionJson }
const selectedEditor = ref<keyof typeof editors>('Filter')
const queryError = computed(() => {
  for (const [name, value] of Object.entries(editors)) {
    try {
      parseMongoEditorObject(value.value, name)
    } catch (e) {
      return getErrorMessage(e, name + ' is invalid')
    }
  }
  return ''
})
const documents = computed(
  () => result.value?.documents.map((doc) => ({ id: doc.idLabel, value: doc.document })) ?? [],
)
const viewerWidth = ref(420)
const logsHeight = ref(160)
const queryVisible = ref(true)
const resultsVisible = ref(true)
const logsVisible = ref(false)
const result = ref<MongoDbQueryResult | null>(null)
const collectionItems = ref<DataSourceResourceItem[]>([])
const isLoadingCollectionItems = ref(false)
const columns = ref<SQLTableColumn[]>([])
const rows = ref<SQLTableRowDraft[]>([])
const focusedRowIndex = ref<number | null>(null)
const isRunningQuery = ref(false)
const isSavingChanges = ref(false)
const logs = ref<SQLActivityEntry[]>([])
const documentViewerMode = ref<'new' | 'selected'>('selected')
const documentJson = ref('{\n}')
const selectedDocumentId = ref<unknown | null>(null)
const pendingFocusDocumentKey = ref<string | null>(null)
const hydratingDocumentViewer = ref(false)
const suppressNextRowViewerSync = ref(false)

const canQuery = computed(() =>
  authStore.hasPermission(
    dataSourceReadPermissionTargets(props.data.projectId, props.data.sourceId),
  ),
)
const canWrite = computed(() =>
  authStore.hasPermission(
    dataSourceWritePermissionTargets(props.data.projectId, props.data.sourceId),
  ),
)
const hasSelectedDatabase = computed(() => Boolean(databaseName.value))
const hasSelectedCollection = computed(() => Boolean(databaseName.value && collectionName.value))
const currentPage = computed(() => Math.floor(skip.value / Math.max(limit.value, 1)) + 1)
const pageCount = computed(() =>
  result.value ? Math.max(1, Math.ceil(result.value.total / Math.max(limit.value, 1))) : null,
)
const canGoToPreviousPage = computed(() => skip.value > 0)
const canGoToNextPage = computed(() =>
  result.value ? skip.value + limit.value < result.value.total : false,
)
const paginationSummary = computed(() =>
  result.value ? `${result.value.total} document${result.value.total === 1 ? '' : 's'}` : null,
)
const resultSummary = computed(() => {
  if (!result.value) {
    return null
  }

  return `${result.value.returned} returned / ${result.value.total} total`
})
const exportColumns = computed(() => columns.value.map((column) => column.field))
const exportRows = computed(() =>
  rows.value
    .filter((row) => row.state !== 'deleted')
    .map((row) => buildMongoDocumentFromRow(row, columns.value) ?? {}),
)
const hasPendingChanges = computed(() => rows.value.some((row) => row.state !== 'clean'))
const hasUnsavedChanges = computed(() => hasPendingChanges.value)
const dirtyCounts = computed(() => ({
  inserted: rows.value.filter((row) => row.state === 'new').length,
  updated: rows.value.filter((row) => row.state === 'modified').length,
  deleted: rows.value.filter((row) => row.state === 'deleted').length,
}))
const canDeleteCurrentDocument = computed(() => focusedRowIndex.value !== null)
const documentEditorError = computed(() => {
  if (focusedRowIndex.value === null || hydratingDocumentViewer.value) {
    return null
  }

  try {
    parseMongoEditorObject(documentJson.value, 'Document')
    return null
  } catch (error) {
    return getErrorMessage(error, 'The document viewer JSON is invalid')
  }
})
const selectedDocumentLabel = computed(() => {
  if (documentViewerMode.value === 'new') {
    return 'New document'
  }

  if (!result.value || focusedRowIndex.value === null) {
    return null
  }

  return result.value.documents[focusedRowIndex.value]?.idLabel ?? null
})

function pushLog(entry: Omit<SQLActivityEntry, 'id'>) {
  logs.value = [
    {
      id: `${entry.level}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      ...entry,
    },
    ...logs.value,
  ].slice(0, 30)
}

function loadDocumentIntoViewer(row: SQLTableRowDraft | null | undefined) {
  const document = buildMongoDocumentFromRow(row, columns.value)
  const documentId =
    document && '_id' in document ? (document._id ?? null) : getMongoDocumentIdFromRow(row)

  if (!document) {
    documentViewerMode.value = 'selected'
    selectedDocumentId.value = null
    hydratingDocumentViewer.value = true
    documentJson.value = '{\n}'
    nextTick(() => {
      hydratingDocumentViewer.value = false
    })
    return
  }

  documentViewerMode.value = row?.original ? 'selected' : 'new'
  selectedDocumentId.value = documentId
  const serialized = JSON.stringify(document, null, 2)
  hydratingDocumentViewer.value = true
  documentJson.value = serialized
  nextTick(() => {
    hydratingDocumentViewer.value = false
  })
}

function loadFocusedDocumentIntoViewer() {
  const row =
    typeof focusedRowIndex.value === 'number' ? (rows.value[focusedRowIndex.value] ?? null) : null
  loadDocumentIntoViewer(row)
}

function startNewDocument() {
  const nextIndex = resultsTable.value?.addRow?.()
  if (typeof nextIndex === 'number') {
    focusedRowIndex.value = nextIndex
    nextTick(() => {
      loadDocumentIntoViewer(rows.value[nextIndex] ?? null)
    })
  }
}

function duplicateSelectedDocuments() {
  if (!hasSelectedCollection.value || !canWrite.value) {
    return
  }

  if (!resultsTable.value?.getSelectedRows().length && focusedRowIndex.value !== null)
    resultsTable.value?.focusRow(focusedRowIndex.value)
  const nextIndex = resultsTable.value?.duplicateSelectedRows?.()
  if (typeof nextIndex === 'number') {
    focusedRowIndex.value = nextIndex
    nextTick(() => {
      loadDocumentIntoViewer(rows.value[nextIndex] ?? null)
    })
  }
}

function resetDocumentViewer() {
  loadFocusedDocumentIntoViewer()
}

function restoreFocusedDocument() {
  if (!result.value) return
  if (!pendingFocusDocumentKey.value) {
    focusedRowIndex.value = result.value.documents.length ? 0 : null
    return
  }

  const nextIndex = result.value.documents.findIndex(
    (document) => JSON.stringify(document.idValue) === pendingFocusDocumentKey.value,
  )
  pendingFocusDocumentKey.value = null

  if (nextIndex === -1) {
    if (result.value.documents.length) {
      resultsTable.value?.focusRow(0)
    } else {
      focusedRowIndex.value = null
    }
    return
  }

  resultsTable.value?.focusRow(nextIndex)
}

async function runQuery(options?: { keepPage?: boolean; replaceDrafts?: boolean }) {
  if (isRunningQuery.value) return
  if (!options?.replaceDrafts && (hasPendingChanges.value || documentEditorError.value)) {
    toast.add({
      severity: 'warn',
      summary: 'Save or discard your changes before running a query.',
      life: 3000,
    })
    return
  }
  if (!hasSelectedCollection.value) {
    result.value = null
    columns.value = []
    rows.value = []
    return
  }

  if (!canQuery.value) {
    pushLog({
      level: 'error',
      title: 'Permission required',
      message: 'This server account is not allowed to query this MongoDB datasource.',
    })
    return
  }

  let filter: Record<string, unknown>
  let sort: Record<string, unknown>
  let projection: Record<string, unknown>

  try {
    filter = parseMongoEditorObject(filterJson.value, 'Filter')
    sort = parseMongoEditorObject(sortJson.value, 'Sort')
    projection = parseMongoEditorObject(projectionJson.value, 'Projection')
    filterJson.value = JSON.stringify(filter, null, 2)
    sortJson.value = JSON.stringify(sort, null, 2)
    projectionJson.value = JSON.stringify(projection, null, 2)
  } catch (error) {
    const detail = getErrorMessage(error, 'The MongoDB query JSON is invalid')
    pushLog({
      level: 'error',
      title: 'Invalid query JSON',
      message: detail,
    })
    logsVisible.value = true
    return
  }

  isRunningQuery.value = true

  try {
    if (!options?.keepPage) {
      skip.value = 0
    }

    const response = await runMongoDbQuery({
      client,
      projectId: props.data.projectId,
      sourceId: props.data.sourceId,
      database: databaseName.value,
      collection: collectionName.value,
      filter,
      sort,
      projection,
      skip: skip.value,
      limit: limit.value,
    })
    result.value = response
    pushLog({
      level: 'success',
      title: `Loaded ${response.collection}`,
      message: `${response.returned} document(s) returned out of ${response.total}.`,
    })
    requestAnimationFrame(() => {
      restoreFocusedDocument()
      if (
        documentViewerMode.value !== 'new' &&
        !pendingFocusDocumentKey.value &&
        response.documents.length
      ) {
        loadFocusedDocumentIntoViewer()
      }
    })
  } catch (error) {
    const detail = getErrorMessage(error, 'The MongoDB documents could not be loaded')
    result.value = null
    columns.value = []
    rows.value = []
    pushLog({
      level: 'error',
      title: `Query failed on ${collectionName.value}`,
      message: detail,
    })
    logsVisible.value = true
  } finally {
    isRunningQuery.value = false
  }
}

async function loadCollectionItems() {
  if (!hasSelectedDatabase.value) {
    collectionItems.value = []
    return
  }

  isLoadingCollectionItems.value = true

  try {
    const listing = await loadDataSourceResources({
      client,
      projectId: props.data.projectId,
      sourceId: props.data.sourceId,
      path: databaseName.value,
    })
    collectionItems.value = listing.items
  } catch (error) {
    const detail = getErrorMessage(error, 'The MongoDB collections could not be loaded')
    pushLog({
      level: 'error',
      title: `Collection list failed on ${databaseName.value}`,
      message: detail,
    })
    logsVisible.value = true
  } finally {
    isLoadingCollectionItems.value = false
  }
}

function formatEditors() {
  try {
    filterJson.value = JSON.stringify(parseMongoEditorObject(filterJson.value, 'Filter'), null, 2)
    sortJson.value = JSON.stringify(parseMongoEditorObject(sortJson.value, 'Sort'), null, 2)
    projectionJson.value = JSON.stringify(
      parseMongoEditorObject(projectionJson.value, 'Projection'),
      null,
      2,
    )
  } catch (error) {
    toast.add({
      severity: 'error',
      summary: 'Format failed',
      detail: getErrorMessage(error, 'The MongoDB query JSON is invalid'),
      life: 2600,
    })
  }
}

function resetEditors() {
  filterJson.value = DEFAULT_MONGODB_FILTER
  sortJson.value = DEFAULT_MONGODB_SORT
  projectionJson.value = DEFAULT_MONGODB_PROJECTION
  skip.value = 0
  limit.value = 25
}

async function openCollection(path: string) {
  const parsed = parseMongoPath(path)
  if (!parsed.collection) {
    return
  }

  collectionName.value = parsed.collection
  pendingFocusDocumentKey.value = parsed.documentToken || null
  await runQuery()
}

async function changePage(nextPage: number) {
  if (hasPendingChanges.value) {
    pushLog({
      level: 'info',
      title: 'Unsaved table changes',
      message: 'Save or discard your current MongoDB changes before changing pages.',
    })
    return
  }

  const boundedPage =
    pageCount.value !== null
      ? Math.min(Math.max(nextPage, 1), pageCount.value)
      : Math.max(nextPage, 1)
  skip.value = (boundedPage - 1) * limit.value
  await runQuery({ keepPage: true })
}

async function changePageSize(nextPageSize: number) {
  if (hasPendingChanges.value) {
    pushLog({
      level: 'info',
      title: 'Unsaved table changes',
      message: 'Save or discard your current MongoDB changes before changing page size.',
    })
    return
  }

  limit.value = nextPageSize
  skip.value = 0
  await runQuery({ keepPage: true })
}

async function saveChanges() {
  if (!hasSelectedCollection.value || !canWrite.value) {
    return
  }

  if (documentEditorError.value) {
    pushLog({
      level: 'error',
      title: 'Invalid document JSON',
      message: documentEditorError.value,
    })
    logsVisible.value = true
    return
  }

  const mutations = buildMongoMutationPayload(columns.value, rows.value)
  if (!mutations.inserted.length && !mutations.updated.length && !mutations.deleted.length) {
    return
  }

  if (
    isSavingChanges.value ||
    !(await confirmProduction(
      props.data,
      'Save changes to ' + collectionName.value + '?',
      mutations.inserted.length +
        ' inserts · ' +
        mutations.updated.length +
        ' updates · ' +
        mutations.deleted.length +
        ' deletes',
    ))
  )
    return
  isSavingChanges.value = true

  try {
    for (const document of mutations.inserted) {
      await insertMongoDbDocument({
        client,
        projectId: props.data.projectId,
        sourceId: props.data.sourceId,
        database: databaseName.value,
        collection: collectionName.value,
        document,
      })
    }

    for (const entry of mutations.updated) {
      await replaceMongoDbDocument({
        client,
        projectId: props.data.projectId,
        sourceId: props.data.sourceId,
        database: databaseName.value,
        collection: collectionName.value,
        id: entry.id,
        document: entry.document,
      })
    }

    if (mutations.deleted.length) {
      await deleteMongoDbDocuments({
        client,
        projectId: props.data.projectId,
        sourceId: props.data.sourceId,
        database: databaseName.value,
        collection: collectionName.value,
        ids: mutations.deleted,
      })
    }

    pushLog({
      level: 'success',
      title: `Changes saved in ${collectionName.value}`,
      message: `${mutations.inserted.length} inserted, ${mutations.updated.length} updated, ${mutations.deleted.length} deleted.`,
    })
    pendingFocusDocumentKey.value =
      selectedDocumentId.value !== null ? JSON.stringify(selectedDocumentId.value) : null
    await runQuery({ keepPage: true, replaceDrafts: true })
  } catch (error) {
    const detail = getErrorMessage(error, 'The MongoDB changes could not be saved')
    pushLog({
      level: 'error',
      title: 'Save failed',
      message: detail,
    })
    logsVisible.value = true
  } finally {
    isSavingChanges.value = false
  }
}

async function discardChanges() {
  if (!hasPendingChanges.value) {
    resetDocumentViewer()
    return
  }

  await runQuery({ keepPage: true, replaceDrafts: true })
  pushLog({
    level: 'info',
    title: 'Changes discarded',
    message: `Reloaded ${collectionName.value}`,
  })
}

function markRowsDeleted(indexes: number[]) {
  const sortedIndexes = [...indexes].sort((left, right) => right - left)
  for (const index of sortedIndexes) {
    const row = rows.value[index]
    if (!row) {
      continue
    }

    if (!row.original) {
      rows.value.splice(index, 1)
      continue
    }

    row.state = row.state === 'deleted' ? 'clean' : 'deleted'
  }

  if (!rows.value.length) {
    focusedRowIndex.value = null
    hydratingDocumentViewer.value = true
    documentJson.value = '{\n}'
    nextTick(() => {
      hydratingDocumentViewer.value = false
    })
    selectedDocumentId.value = null
    return
  }

  const nextIndex = Math.min(sortedIndexes[sortedIndexes.length - 1] ?? 0, rows.value.length - 1)
  focusedRowIndex.value = nextIndex
  nextTick(() => {
    loadDocumentIntoViewer(rows.value[nextIndex] ?? null)
  })
  resultsTable.value?.focusRow(nextIndex)
}

function deleteSelectedDocuments() {
  if (!hasSelectedCollection.value || !canWrite.value) {
    return
  }

  const indexes =
    resultsTable.value
      ?.getSelectedRows?.()
      .map((row: SQLTableRowDraft) => rows.value.findIndex((entry) => entry.id === row.id))
      .filter((index: number): index is number => index >= 0) ?? []

  if (!indexes.length && focusedRowIndex.value !== null) {
    markRowsDeleted([focusedRowIndex.value])
    return
  }

  markRowsDeleted(indexes)
}

function deleteCurrentViewerDocument() {
  if (focusedRowIndex.value === null) {
    return
  }

  markRowsDeleted([focusedRowIndex.value])
}

watch(
  () => props.data.path,
  async (nextPath) => {
    if (hasPendingChanges.value) {
      pushLog({
        level: 'info',
        title: 'Unsaved table changes',
        message: 'Save or discard your current MongoDB changes before opening a different path.',
      })
      return
    }

    const parsed = parseMongoPath(nextPath)
    databaseName.value = parsed.database
    collectionName.value = parsed.collection
    pendingFocusDocumentKey.value = parsed.documentToken || null

    if (parsed.collection) {
      await runQuery()
      return
    }

    result.value = null
    await loadCollectionItems()
    columns.value = []
    rows.value = []
    focusedRowIndex.value = null
  },
  { immediate: true },
)

watch(
  focusedRowIndex,
  () => {
    loadFocusedDocumentIntoViewer()
  },
  { flush: 'post' },
)

watch(documentJson, (nextDocumentJson) => {
  if (!canWrite.value || hydratingDocumentViewer.value || focusedRowIndex.value === null) {
    return
  }

  let document: Record<string, unknown>
  try {
    document = parseMongoEditorObject(nextDocumentJson, 'Document')
  } catch {
    return
  }

  const row = rows.value[focusedRowIndex.value]
  if (!row) {
    return
  }

  suppressNextRowViewerSync.value = true
  applyMongoDocumentToRow(row, columns.value, document)
  documentViewerMode.value = row.original ? 'selected' : 'new'
  selectedDocumentId.value = getMongoDocumentIdFromRow(row)
})

watch(
  rows,
  () => {
    if (suppressNextRowViewerSync.value) {
      suppressNextRowViewerSync.value = false
      return
    }

    if (focusedRowIndex.value !== null) {
      const row = rows.value[focusedRowIndex.value]
      if (row) {
        loadDocumentIntoViewer(row)
      }
    }
  },
  { deep: true },
)
const emit = defineEmits<{ dirty: [value: boolean] }>()
watch(
  () => hasPendingChanges.value || !!documentEditorError.value,
  (value) => emit('dirty', value),
)
</script>

<template>
  <div class="flex h-full flex-col">
    <Message v-if="!canQuery" severity="warn" class="m-3 mb-0">
      This server account can open the datasource but cannot query MongoDB collections on it.
    </Message>

    <div class="border-b app-border px-3 py-2 flex items-center justify-between gap-3">
      <div class="min-w-0 space-y-0.5">
        <div class="text-xs uppercase tracking-[0.16em] opacity-55 mono">MongoDB</div>
        <div class="truncate text-sm">
          <template v-if="hasSelectedCollection">
            {{ databaseName }} / {{ collectionName }}
          </template>
          <template v-else-if="hasSelectedDatabase">
            {{ databaseName }}
          </template>
          <template v-else> No database selected </template>
        </div>
      </div>

      <div class="flex items-center gap-2">
        <CollectionTools
          v-if="hasSelectedCollection && canQuery"
          :key="databaseName + '/' + collectionName"
          :data="data"
          :database="databaseName"
          :collection="collectionName"
          :documents="documents"
        />
        <Button
          icon="ti ti-player-play"
          label="Run"
          size="small"
          :loading="isRunningQuery"
          :disabled="!hasSelectedCollection || !canQuery || isSavingChanges"
          @click="runQuery()"
        />
      </div>
    </div>

    <Message v-if="!hasSelectedDatabase" severity="secondary" :closable="false" class="m-3 mb-0">
      Select a MongoDB database from the sidebar to manage its collections and documents.
    </Message>

    <div
      v-else-if="!hasSelectedCollection"
      class="collection-list m-3 mb-0 rounded-2xl border app-border overflow-hidden"
    >
      <div class="border-b app-border px-3 py-2 flex items-center justify-between gap-3">
        <div>
          <div class="text-xs uppercase tracking-[0.16em] opacity-55 mono">Collections</div>
          <div class="text-sm">{{ databaseName }}</div>
        </div>
        <div class="flex items-center gap-2">
          <Button
            icon="ti ti-refresh"
            text
            severity="secondary"
            size="small"
            :disabled="isLoadingCollectionItems"
            @click="loadCollectionItems"
          />
        </div>
      </div>

      <div v-if="isLoadingCollectionItems" class="px-3 py-4 text-sm opacity-60">
        Loading collections...
      </div>
      <div v-else-if="collectionItems.length" class="p-3 grid gap-2">
        <Button
          v-for="item of collectionItems"
          :key="item.id"
          :label="item.name"
          icon="ti ti-database"
          outlined
          class="justify-start"
          size="small"
          @click="openCollection(item.path)"
        />
      </div>
      <div v-else class="px-3 py-4 text-sm opacity-60">
        No collections in {{ databaseName }} yet. Use the sidebar context menu to create one.
      </div>
    </div>

    <template v-else>
      <div class="document-browser min-h-0 flex flex-1 flex-col overflow-hidden">
        <CollapsiblePanel
          v-model:expanded="queryVisible"
          title="Query"
          root-class="border-b app-border"
          body-class="border-t app-border"
        >
          <template #title>
            <span class="text-xs uppercase tracking-[0.16em] opacity-60 mono">Query</span>
          </template>

          <template #actions>
            <Button
              icon="ti ti-braces"
              label="Format"
              text
              severity="secondary"
              size="small"
              @click="formatEditors"
            />
            <Button
              icon="ti ti-restore"
              label="Reset"
              text
              severity="secondary"
              size="small"
              @click="resetEditors"
            />
          </template>

          <div class="flex flex-wrap items-center gap-2 px-3 py-1.5">
            <button
              v-for="(_, name) in editors"
              :key="name"
              class="rounded-md text-xs px-2 py-1.5"
              :class="
                selectedEditor === name
                  ? 'bg-primary-500/10 text-primary-700 dark:text-primary-300'
                  : 'opacity-65 hover:opacity-100'
              "
              @click="selectedEditor = name"
            >
              {{ name }}
            </button>
            <label class="ml-auto flex items-center gap-2 text-xs"
              >Skip<InputNumber
                v-model="skip"
                input-class="w-20"
                :min="0"
                :use-grouping="false"
                size="small"
            /></label>
            <label class="flex items-center gap-2 text-xs"
              >Limit<InputNumber
                v-model="limit"
                input-class="w-20"
                :min="1"
                :max="500"
                :use-grouping="false"
                size="small"
            /></label>
          </div>
          <JsonEditor
            v-for="(_, name) in editors"
            :key="name"
            v-show="selectedEditor === name"
            v-model="editors[name].value"
            :height="mobile ? 'clamp(7rem, 19dvh, 12rem)' : queryHeight + 'px'"
            class="w-full"
            @submit="runQuery()"
          />
          <p v-if="queryError" class="px-3 py-1 text-xs text-red-500">{{ queryError }}</p>
        </CollapsiblePanel>

        <ResizeKnob
          v-if="queryVisible && !mobile"
          v-model:height="queryHeight"
          direction="vertical"
          :min-height="110"
          :max-height="560"
          class="border-b app-border"
        />

        <CollapsiblePanel
          v-model:expanded="resultsVisible"
          keep-mounted
          :root-class="
            resultsVisible
              ? 'document-results border-b app-border min-h-0 flex flex-1 flex-col'
              : 'border-b app-border shrink-0'
          "
          body-class="border-t app-border min-h-0 h-full flex-1 overflow-hidden"
        >
          <template #title>
            <span class="text-xs uppercase tracking-[0.16em] opacity-60 mono">Documents</span>
          </template>

          <template #meta>
            <span v-if="resultSummary" class="text-xs opacity-55 mono truncate">{{
              resultSummary
            }}</span>
          </template>

          <template #actions>
            <Button
              size="small"
              text
              severity="secondary"
              :disabled="hasPendingChanges || !!documentEditorError"
              :icon="treeView ? 'ti ti-table' : 'ti ti-braces'"
              :aria-label="treeView ? 'Show table' : 'Show documents'"
              v-tooltip.bottom="treeView ? 'Show table' : 'Show documents'"
              @click="treeView = !treeView"
            />
            <Button
              v-if="!treeView"
              size="small"
              text
              :severity="viewerVisible ? 'primary' : 'secondary'"
              icon="ti ti-layout-sidebar-right"
              aria-label="Toggle document viewer"
              v-tooltip.bottom="'Toggle document viewer'"
              @click="viewerVisible = !viewerVisible"
            />
            <template v-if="!treeView">
              <Button
                icon="ti ti-refresh"
                text
                severity="secondary"
                size="small"
                :disabled="isRunningQuery || isSavingChanges"
                @click="runQuery({ keepPage: true })"
              />
              <Button
                icon="ti ti-device-floppy"
                text
                :severity="hasUnsavedChanges ? 'primary' : 'secondary'"
                size="small"
                :loading="isSavingChanges"
                :disabled="!canWrite || !hasUnsavedChanges || isRunningQuery"
                @click="saveChanges"
              />
              <Button
                icon="ti ti-reload"
                text
                severity="contrast"
                size="small"
                :disabled="!hasUnsavedChanges || isRunningQuery || isSavingChanges"
                @click="discardChanges"
              />
              <Button
                icon="ti ti-plus"
                aria-label="Add document"
                severity="contrast"
                rounded
                text
                size="small"
                :disabled="!canWrite || isRunningQuery || isSavingChanges"
                @click="startNewDocument"
              />
              <Button
                icon="ti ti-copy-plus"
                aria-label="Duplicate document"
                v-tooltip.bottom="'Duplicate document'"
                size="small"
                text
                severity="secondary"
                :disabled="
                  !canWrite || isRunningQuery || isSavingChanges || focusedRowIndex === null
                "
                @click="duplicateSelectedDocuments"
              />
              <Button
                icon="ti ti-trash"
                aria-label="Delete"
                text
                rounded
                severity="contrast"
                size="small"
                :disabled="!canWrite || isRunningQuery || isSavingChanges"
                @click="deleteSelectedDocuments"
              />
            </template>
            <ResultTools
              :name="collectionName + ' · page ' + currentPage"
              :rows="exportRows"
              :columns="exportColumns"
            />
            <DataExportButton
              :file-base-name="`${props.data.sourceName}-${databaseName}-${collectionName}`"
              :table-name="collectionName"
              :columns="exportColumns"
              :rows="exportRows"
              :disabled="!rows.length || isRunningQuery || isSavingChanges"
            />
          </template>

          <div class="document-grid relative min-h-0 h-full">
            <DocumentList v-if="treeView" :documents="documents" />
            <div v-show="!treeView" class="document-panes min-h-0 flex h-full overflow-hidden">
              <div class="min-h-0 min-w-0 flex-1">
                <MongoDbResultsTable
                  ref="resultsTable"
                  v-model:columns="columns"
                  v-model:rows="rows"
                  v-model:focused-row-index="focusedRowIndex"
                  :can-edit="canWrite"
                  :result="result"
                  :loading="isRunningQuery"
                  class="h-full"
                />
              </div>

              <ResizeKnob
                v-if="viewerVisible && !mobile"
                v-model:width="viewerWidth"
                :min-width="280"
                :max-width="760"
                invert
                class="border-r app-border"
              />

              <div
                v-if="viewerVisible"
                :style="{ width: mobile ? '100%' : `min(${viewerWidth}px, 55%)` }"
                class="min-h-0 min-w-0 shrink-0"
              >
                <MongoDbDocumentViewer
                  v-model="documentJson"
                  :mode="documentViewerMode"
                  :selected-label="selectedDocumentLabel"
                  :can-write="canWrite"
                  :can-delete="canDeleteCurrentDocument"
                  :error-message="documentEditorError"
                  :loading="isSavingChanges"
                  class="h-full"
                  @reset="resetDocumentViewer"
                  @delete-document="deleteCurrentViewerDocument"
                />
              </div>
            </div>

            <div
              v-if="result"
              :class="mobile ? 'page-controls' : 'pointer-events-none absolute bottom-6 left-[50%] translate-x-[-50%]'"
            >
              <div class="pointer-events-auto">
                <DataPaginationBar
                  :page="currentPage"
                  :page-size="limit"
                  :total-pages="pageCount"
                  :summary="paginationSummary"
                  :disabled="isRunningQuery || isSavingChanges"
                  :can-previous="canGoToPreviousPage"
                  :can-next="canGoToNextPage"
                  @update:page="changePage"
                  @update:page-size="changePageSize"
                />
              </div>
            </div>
          </div>
        </CollapsiblePanel>

        <ResizeKnob
          v-if="!mobile && logsVisible && logs.length"
          v-model:height="logsHeight"
          direction="vertical"
          :min-height="120"
          :max-height="320"
          class="border-t app-border"
        />

        <CollapsiblePanel
          v-if="logs.length"
          v-model:expanded="logsVisible"
          root-class="border-t app-border shrink-0"
          body-class="border-t app-border"
        >
          <template #title>
            <span class="text-xs uppercase tracking-[0.16em] opacity-60 mono">Logs</span>
          </template>

          <template #meta>
            <span class="text-xs opacity-50 mono"
              >{{ logs.length }} entr{{ logs.length === 1 ? 'y' : 'ies' }}</span
            >
          </template>

          <div :style="{ height: `${logsHeight}px` }">
            <SQLActivityPanel
              :entries="logs"
              empty-message="No MongoDB logs yet."
              flat
              hide-header
              class="h-full"
            />
          </div>
        </CollapsiblePanel>

        <div
          class="border-t app-border px-3 py-2 flex items-center justify-between text-xs mono opacity-60"
        >
          <span>
            {{ dirtyCounts.inserted }} inserted / {{ dirtyCounts.updated }} updated /
            {{ dirtyCounts.deleted }} deleted
          </span>
          <span v-if="hasUnsavedChanges">Unsaved changes in current collection</span>
          <span v-else-if="resultSummary">{{ resultSummary }}</span>
          <span v-else>Everything saved</span>
        </div>
      </div>
    </template>
  </div>
</template>
