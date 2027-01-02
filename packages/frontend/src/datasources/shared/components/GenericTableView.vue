<script setup lang="ts">
import { displayRow } from '@/services/preferences'
import { useMobileLayout } from '@/composables/useMobileLayout'
import { inject } from 'vue'
import { relationKey } from '@/datasources/shared-sql/relation-context'
import ResultTools from '@/components/analysis/ResultTools.vue'
import { computed, ref, useSlots, useTemplateRef } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import DataExportButton from '@/components/common/DataExportButton.vue'
import DataPaginationBar from '@/components/common/DataPaginationBar.vue'
import LoadingContainer from '@/components/LoadingContainer.vue'
import ResizeKnob from '@/components/ResizeKnob.vue'
import CollapsibleActivityPanel from '@/components/sql/CollapsibleActivityPanel.vue'
import ExtendedDataTable from '@/components/table/ExtendedDataTable.vue'
import type { SQLActivityEntry } from '@/components/sql/SQLActivityPanel.vue'
import type { SQLTableColumn, SQLTableRowDraft } from '@/types/sql'

const props = withDefaults(
  defineProps<{
    canLoadRows?: boolean
    canEdit?: boolean
    insertOnly?: boolean
    isLoading?: boolean
    isSaving?: boolean
    fileBaseName: string
    tableName?: string
    exportColumns?: string[]
    exportRows?: Record<string, unknown>[]
    exportDisabled?: boolean
    page?: number
    pageSize?: number
    pageSizeOptions?: number[]
    totalRows?: number
    chartRows?: (signal?: AbortSignal) => Promise<Record<string, unknown>[]>
    totalPages?: number | null
    paginationSummary?: string | null
    paginationDisabled?: boolean
    canPreviousPage?: boolean
    canNextPage?: boolean
    showPagination?: boolean
    activityLogs?: SQLActivityEntry[]
    emptyLogMessage?: string
    readWarningMessage?: string | null
    statusMessage?: string | null
    logsInitiallyVisible?: boolean
    logsInitialHeight?: number
    showRefreshButton?: boolean
    showSaveButton?: boolean
    showDiscardButton?: boolean
    showAddRowButton?: boolean
    showDeleteRowsButton?: boolean
    showActivityPanel?: boolean
    showFooter?: boolean
  }>(),
  {
    canLoadRows: true,
    canEdit: true,
    isLoading: false,
    isSaving: false,
    exportColumns: undefined,
    exportRows: undefined,
    exportDisabled: false,
    page: 1,
    pageSize: 50,
    totalPages: null,
    paginationSummary: null,
    paginationDisabled: false,
    canPreviousPage: false,
    canNextPage: false,
    showPagination: true,
    activityLogs: () => [],
    emptyLogMessage: 'No table logs yet.',
    readWarningMessage: null,
    statusMessage: null,
    logsInitiallyVisible: true,
    logsInitialHeight: 120,
    showRefreshButton: true,
    showSaveButton: true,
    showDiscardButton: true,
    showAddRowButton: true,
    showDeleteRowsButton: true,
    showActivityPanel: true,
    showFooter: true,
  },
)

const emit = defineEmits<{
  refresh: []
  save: []
  discard: []
  'update:page': [value: number]
  'update:pageSize': [value: number]
  'add-row': [focusedRowIndex: number | null]
  'delete-rows': []
}>()

const sql = inject(relationKey, null)
const slots = useSlots()
const columns = defineModel<SQLTableColumn[]>('columns', { default: () => [] })
const rows = defineModel<SQLTableRowDraft[]>('rows', { default: () => [] })
const focusedRowIndex = defineModel<number | null>('focusedRowIndex', { default: null })

const extendedDataTable = useTemplateRef<typeof ExtendedDataTable>('extendedDataTable')
const { mobile } = useMobileLayout()
const moreTools = ref(false)
const logsVisible = ref(props.logsInitiallyVisible && !mobile.value)
const logsHeight = ref(props.logsInitialHeight)

const dirtyRows = computed(() => rows.value.filter((row) => row.state !== 'clean'))
const hasPendingChanges = computed(() => dirtyRows.value.length > 0)
const dirtyCounts = computed(() => ({
  inserted: dirtyRows.value.filter((row) => row.state === 'new').length,
  updated: dirtyRows.value.filter((row) => row.state === 'modified').length,
  deleted: dirtyRows.value.filter((row) => row.state === 'deleted').length,
}))
const resolvedExportColumns = computed(
  () => props.exportColumns ?? columns.value.map((column) => column.field),
)
const resolvedExportRows = computed(() =>
  (
    props.exportRows ??
    rows.value.filter((row) => row.state !== 'deleted').map((row) => ({ ...row.values }))
  ).map(displayRow),
)
const exportDisabled = computed(() => props.exportDisabled || !props.canLoadRows)

const addRow = () => {
  extendedDataTable.value?.addRow()
  emit('add-row', extendedDataTable.value?.getFocusedRowIndex?.() ?? focusedRowIndex.value)
}

const duplicateSelectedRows = () => extendedDataTable.value?.duplicateSelectedRows()

const deleteSelectedRows = () => {
  extendedDataTable.value?.deleteSelectedRows()
  emit('delete-rows')
}

defineExpose({
  addRow,
  duplicateSelectedRows,
  deleteSelectedRows,
  focusGrid: () => extendedDataTable.value?.focusGrid?.(),
  focusRow: (rowIndex: number, columnIndex = 0) =>
    extendedDataTable.value?.focusRow?.(rowIndex, columnIndex),
  getFocusedRowIndex: () =>
    extendedDataTable.value?.getFocusedRowIndex?.() ?? focusedRowIndex.value,
  getSelectedRowIndexes: () => extendedDataTable.value?.getSelectedRowIndexes?.() ?? [],
  hasPendingChanges: () => hasPendingChanges.value,
})
</script>

<template>
  <div class="table-view flex flex-col w-full h-full">
    <div
      class="table-toolbar border-b app-border flex min-h-[2.5rem] flex-wrap items-center px-1 justify-between gap-3"
    >
      <div class="flex items-center flex-wrap gap-0.5">
        <div class="primary-tools contents">
          <slot name="toolbar-actions-prefix" />

          <Button
            v-if="showRefreshButton"
            size="small"
            :icon="`ti ti-refresh ${isLoading ? 'animate-spin' : ''}`"
            aria-label="Refresh table"
            class="size-[1.8rem]"
            rounded
            text
            severity="contrast"
            :disabled="!canLoadRows"
            @click="emit('refresh')"
          />
          <Button
            v-if="showSaveButton"
            size="small"
            icon="ti ti-device-floppy"
            class="size-[1.8rem]"
            rounded
            text
            :severity="hasPendingChanges ? 'primary' : 'contrast'"
            :disabled="!canEdit || !hasPendingChanges || isSaving"
            aria-label="Save changes"
            @click="emit('save')"
          />
          <Button
            v-if="showDiscardButton"
            size="small"
            icon="ti ti-reload"
            class="size-[1.8rem]"
            rounded
            text
            severity="contrast"
            :disabled="!canLoadRows || !hasPendingChanges"
            aria-label="Discard"
            @click="emit('discard')"
          />
          <Button
            v-if="showAddRowButton"
            size="small"
            icon="ti ti-plus"
            aria-label="Add row"
            class="size-[1.8rem]"
            rounded
            text
            severity="contrast"
            :disabled="!canEdit"
            @click="addRow"
          />
          <Button
            v-if="showDeleteRowsButton"
            size="small"
            icon="ti ti-trash"
            aria-label="Delete selected rows"
            class="size-[1.8rem]"
            rounded
            text
            severity="contrast"
            :disabled="!canEdit || (insertOnly && !rows.some((row) => !row.original))"
            @click="deleteSelectedRows"
          />

          <Button
            v-if="mobile"
            size="small"
            text
            :severity="moreTools ? 'primary' : 'secondary'"
            icon="ti ti-dots"
            aria-label="More table tools"
            :aria-expanded="moreTools"
            @click="moreTools = !moreTools"
          />
        </div>
        <div v-show="!mobile || moreTools" class="table-tools contents">
          <Button
            v-if="canEdit && sql"
            size="small"
            text
            severity="secondary"
            icon="ti ti-dice"
            aria-label="Generate fake rows"
            v-tooltip.bottom="'Generate fake rows'"
            @click="extendedDataTable?.generateFake()"
          />
          <Button
            v-if="canEdit && sql"
            size="small"
            text
            severity="secondary"
            icon="ti ti-file-import"
            aria-label="Import CSV or JSON"
            v-tooltip.bottom="'Import CSV or JSON'"
            @click="extendedDataTable?.importFile()"
          />
          <Button
            size="small"
            text
            severity="secondary"
            icon="ti ti-columns-3"
            aria-label="Manage columns"
            v-tooltip.bottom="'Manage columns'"
            @click="extendedDataTable?.manage()"
          />
          <ResultTools
            :metadata="columns"
            :total="totalRows"
            :all-rows="chartRows"
            :name="fileBaseName + ' · page ' + page"
            :rows="resolvedExportRows"
            :columns="resolvedExportColumns"
          />
          <slot name="toolbar-actions-suffix" />
        </div>
      </div>

      <div v-show="!mobile || moreTools" class="flex items-center gap-4">
        <slot name="toolbar-end">
          <DataExportButton
            :file-base-name="fileBaseName"
            :table-name="tableName"
            :columns="resolvedExportColumns"
            :rows="resolvedExportRows"
            :disabled="exportDisabled"
          />
        </slot>
      </div>
    </div>

    <div
      v-if="slots.filters"
      class="table-filters border-b app-border flex flex-wrap px-3 py-0 items-center gap-x-3"
    >
      <slot name="filters" />
    </div>

    <Message v-if="readWarningMessage" severity="warn" class="m-3 mb-0">
      {{ readWarningMessage }}
    </Message>

    <div v-if="isLoading" class="border-b h-full app-border">
      <LoadingContainer />
    </div>

    <div v-else class="table-body border-b app-border overflow-hidden h-full min-h-0">
      <div class="h-full min-h-0 flex flex-col">
        <div class="data-grid min-h-0 flex-1 overflow-hidden relative">
          <slot name="table-before" />

          <ExtendedDataTable
            ref="extendedDataTable"
            v-model:columns="columns"
            v-model:rows="rows"
            v-model:focused-row-index="focusedRowIndex"
            :can-edit="canEdit"
            :insert-only="insertOnly"
            :class="showPagination && !mobile ? 'pb-20' : undefined"
          />

          <div
            v-if="showPagination"
            :class="mobile ? 'page-controls' : 'absolute bottom-6 left-[50%] translate-x-[-50%]'"
          >
            <DataPaginationBar
              :page="page"
              :page-size="pageSize"
              :page-size-options="pageSizeOptions"
              :total-pages="totalPages"
              :summary="paginationSummary"
              :disabled="paginationDisabled"
              :can-previous="canPreviousPage"
              :can-next="canNextPage"
              @update:page="emit('update:page', $event)"
              @update:page-size="emit('update:pageSize', $event)"
            />
          </div>
        </div>

        <ResizeKnob
          v-if="!mobile && showActivityPanel && activityLogs.length && logsVisible"
          v-model:height="logsHeight"
          direction="vertical"
          :min-height="96"
          :max-height="280"
          class="border-t app-border"
        />

        <CollapsibleActivityPanel
          v-if="showActivityPanel"
          v-model:expanded="logsVisible"
          :entries="activityLogs"
          :empty-message="emptyLogMessage"
          expanded-class="border-t app-border"
          panel-class="h-full"
          :expanded-style="{ height: `${logsHeight}px` }"
        />
      </div>
    </div>

    <div
      v-if="showFooter"
      class="table-status border-t app-border px-3 py-2 flex items-center justify-between text-xs mono opacity-60"
    >
      <span v-if="!mobile || hasPendingChanges">
        {{ dirtyCounts.inserted }} inserted / {{ dirtyCounts.updated }} updated /
        {{ dirtyCounts.deleted }} deleted
      </span>
      <span v-if="hasPendingChanges">Unsaved changes on current page</span>
      <span v-else-if="statusMessage">{{ statusMessage }}</span>
      <span v-else>Everything saved</span>
    </div>
  </div>
</template>
