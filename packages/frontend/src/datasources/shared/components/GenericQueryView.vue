<script setup lang="ts">
import { preferences } from '@/services/preferences'
import { useMobileLayout } from '@/composables/useMobileLayout'
import ResultTools from '@/components/analysis/ResultTools.vue'
import { computed, ref, useSlots, watch } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import CollapsiblePanel from '@/components/common/CollapsiblePanel.vue'
import DataExportButton from '@/components/common/DataExportButton.vue'
import DataPaginationBar from '@/components/common/DataPaginationBar.vue'
import TabStrip from '@/components/common/TabStrip.vue'
import ResizeKnob from '@/components/ResizeKnob.vue'
import CollapsibleActivityPanel from '@/components/sql/CollapsibleActivityPanel.vue'
import type { SQLActivityEntry } from '@/components/sql/SQLActivityPanel.vue'
import ExtendedDataTable from '@/components/table/ExtendedDataTable.vue'
import type { GenericQueryResultTable } from '@/datasources/shared/query-view'
import type { SQLTableColumn, SQLTableRowDraft } from '@/types/sql'

const props = withDefaults(
  defineProps<{
    compact?: boolean
    paging?: boolean
    sourceName: string
    dialect?: string
    consoleLabel?: string
    runButtonLabel?: string
    runButtonDisabled?: boolean
    showRunButton?: boolean
    isRunning?: boolean
    warningMessage?: string | null
    editorTitle?: string
    editorInitiallyVisible?: boolean
    editorInitialHeight?: number
    resultTableHeight?: string
    resultTables?: GenericQueryResultTable[]
    hasOutput?: boolean
    emptyStateMessage?: string
    logs?: SQLActivityEntry[]
    emptyLogMessage?: string
    logsInitiallyVisible?: boolean
  }>(),
  {
    consoleLabel: 'Console',
    runButtonLabel: 'Run query',
    runButtonDisabled: false,
    showRunButton: true,
    isRunning: false,
    warningMessage: null,
    editorTitle: 'Editor',
    editorInitiallyVisible: true,
    editorInitialHeight: 320,
    resultTableHeight: '20rem',
    resultTables: () => [],
    hasOutput: false,
    emptyStateMessage:
      'Run a query from the selected datasource to inspect one or more result sets here.',
    logs: () => [],
    emptyLogMessage: 'No query logs yet.',
    logsInitiallyVisible: true,
  },
)

const emit = defineEmits<{
  page: [id: string, page: number, size: number]
  run: []
}>()

const extendedDataTable = ref<InstanceType<typeof ExtendedDataTable>>()
const slots = useSlots()
const editorVisible = ref(props.editorInitiallyVisible)
defineExpose({ editorVisible })
const { mobile } = useMobileLayout()
const logsVisible = ref(props.logsInitiallyVisible && !mobile.value)
const editorHeight = ref(props.editorInitialHeight)

const emitRun = () => emit('run')

const toColumns = (columns: string[]): SQLTableColumn[] =>
  columns.map((column) => ({
    name: column,
    field: column,
  }))

const buildRows = (rows: Record<string, unknown>[], prefix: string | number): SQLTableRowDraft[] =>
  rows.map((row, index) => ({
    id: `${String(prefix)}-${index}`,
    values: row,
    original: row,
    state: 'clean' as const,
  }))

const selectedTableTab = ref(0)
const selectedTablePage = ref(1)
const selectedTablePageSize = ref(preferences.value.pageSize)
const selectedResultTable = computed(
  () => props.resultTables[selectedTableTab.value] ?? props.resultTables[0] ?? null,
)
const resultTabItems = computed(() =>
  props.resultTables.map((resultTable, index) => ({
    id: resultTable.id ? String(resultTable.id) : `result-${index}`,
    label: resultTable.title,
    icon: null,
  })),
)
const selectedResultTableRows = computed(() => selectedResultTable.value?.rows ?? [])
const count = computed(
  () => selectedResultTable.value?.total ?? selectedResultTableRows.value.length,
)
const selectedResultTotalPages = computed(() =>
  Math.max(1, Math.ceil(count.value / selectedTablePageSize.value)),
)
const selectedResultPageRows = computed(() => {
  if (selectedResultTable.value?.pageId) return selectedResultTableRows.value
  const start = (selectedTablePage.value - 1) * selectedTablePageSize.value
  return selectedResultTableRows.value.slice(start, start + selectedTablePageSize.value)
})
const selectedResultPaginationSummary = computed(() => {
  const totalRows = count.value
  return `${totalRows} row${totalRows === 1 ? '' : 's'}`
})
const canPreviousResultPage = computed(() => selectedTablePage.value > 1)
const canNextResultPage = computed(() => selectedTablePage.value < selectedResultTotalPages.value)

watch(
  () => props.resultTables.length,
  (nextLength) => {
    if (selectedTableTab.value >= nextLength) {
      selectedTableTab.value = Math.max(0, nextLength - 1)
    }
  },
)

watch(
  () => props.logs,
  (entries) => {
    if (entries.length && (entries.some((e) => e.level === 'error') || !props.resultTables.length))
      logsVisible.value = true
  },
)
watch(selectedResultTable, (result) => {
  selectedTablePage.value = result?.page ?? 1
  if (result?.pageSize) selectedTablePageSize.value = result.pageSize
})

watch(selectedResultTotalPages, (nextTotalPages) => {
  if (selectedTablePage.value > nextTotalPages) {
    selectedTablePage.value = nextTotalPages
  }
})

function changeSelectedResultPage(value: number) {
  if (selectedResultTable.value?.pageId)
    return emit('page', selectedResultTable.value.pageId, value, selectedTablePageSize.value)
  selectedTablePage.value = Math.min(Math.max(1, value), selectedResultTotalPages.value)
}

function changeSelectedResultPageSize(value: number) {
  if (selectedResultTable.value?.pageId)
    return emit('page', selectedResultTable.value.pageId, 1, value)
  selectedTablePageSize.value = value
  selectedTablePage.value = 1
}
</script>

<template>
  <div class="query-view flex flex-col h-full">
    <div
      v-if="!compact"
      class="query-toolbar border-b app-border flex flex-wrap items-center justify-between px-3 py-2"
    >
      <slot name="header-title">
        <div v-if="!mobile" class="flex items-center gap-3">
          <span class="text-xs uppercase tracking-[0.16em] opacity-55 mono">{{ sourceName }}</span>
          <span class="text-xs uppercase tracking-[0.16em] opacity-40 mono">{{
            consoleLabel
          }}</span>
        </div>
      </slot>

      <div class="flex items-center flex-wrap gap-1">
        <div class="query-tools contents"><slot name="before-run" /></div>
        <slot name="header-actions" :run="emitRun">
          <Button
            v-if="showRunButton"
            :icon="`ti ti-player-play ${isRunning ? 'animate-pulse' : ''}`"
            :label="runButtonLabel"
            :loading="isRunning"
            :disabled="runButtonDisabled"
            size="small"
            @click="emitRun"
          />
        </slot>
      </div>
    </div>

    <Message v-if="warningMessage" severity="warn" class="m-3 mb-0">
      {{ warningMessage }}
    </Message>

    <CollapsiblePanel
      v-model:expanded="editorVisible"
      keep-mounted
      :title="editorTitle"
      root-class="query-editor border-b app-border"
      body-class="overflow-hidden relative"
    >
      <template #title>
        <span v-if="compact" class="text-xs mono truncate"
          >{{ sourceName }} · {{ consoleLabel }}</span
        >
        <slot v-else name="editor-title">
          <span class="text-xs uppercase tracking-[0.16em] opacity-60 mono">{{ editorTitle }}</span>
        </slot>
      </template>

      <template #meta>
        <slot v-if="!mobile" name="editor-meta" />
      </template>

      <template #actions>
        <slot name="editor-actions" />
        <Button
          v-if="compact && showRunButton"
          icon="ti ti-player-play"
          :label="runButtonLabel"
          :loading="isRunning"
          :disabled="runButtonDisabled"
          size="small"
          @click="emitRun"
        />
      </template>

      <template #default>
        <slot name="editor" :height="mobile ? 'clamp(7rem, 24dvh, 18rem)' : `${editorHeight}px`" />
      </template>
    </CollapsiblePanel>

    <ResizeKnob
      v-if="editorVisible && !mobile"
      v-model:height="editorHeight"
      direction="vertical"
      :min-height="compact ? 64 : 180"
      :max-height="680"
      class="border-b app-border"
    />

    <div class="query-output min-h-0 flex-1 overflow-hidden">
      <div v-if="!hasOutput" class="h-full flex flex-col">
        <CollapsibleActivityPanel
          v-if="logs.length"
          v-model:expanded="logsVisible"
          :entries="logs"
          :empty-message="emptyLogMessage"
          expanded-class="min-h-0 flex-1"
          panel-class="h-full"
        />
        <slot v-else name="empty">
          <div class="h-full flex flex-col items-center justify-center gap-3 opacity-50">
            <p class="opacity-60">
              {{ emptyStateMessage }}
            </p>
          </div>
        </slot>
      </div>

      <div v-else class="h-full min-h-0 flex flex-col">
        <div
          v-if="slots.output || resultTables.length"
          class="query-results min-h-0 flex-1 overflow-hidden"
        >
          <div class="min-h-0 h-full flex flex-col">
            <div v-if="slots.output" class="px-3 py-3 pr-4">
              <slot name="output" :result-tables="resultTables" />
            </div>

            <template v-else-if="selectedResultTable">
              <div class="shrink-0 border-b app-border">
                <TabStrip
                  v-if="resultTabItems.length > 1"
                  v-model:current-tab="selectedTableTab"
                  :tabs="resultTabItems"
                  :show-close-buttons="false"
                  :context-menu-enabled="false"
                  :close-on-middle-click="false"
                  :draggable="false"
                />
              </div>

              <section
                :key="selectedResultTable.id ?? selectedTableTab"
                class="min-h-0 flex-1 overflow-hidden flex flex-col"
              >
                <div
                  class="result-toolbar px-3 py-1 border-b app-border flex flex-wrap items-center justify-between"
                >
                  <span class="text-xs uppercase tracking-[0.16em] opacity-60 mono">
                    {{ selectedResultTable.title }}
                  </span>
                  <div class="flex items-center gap-2">
                    <span
                      v-if="!mobile && selectedResultTable.kind"
                      class="text-xs opacity-50 mono"
                    >
                      {{ selectedResultTable.kind }}
                    </span>
                    <span
                      v-if="!mobile && selectedResultTable.pageId"
                      class="text-xs opacity-60"
                      v-tooltip.bottom="
                        'Charts start on this page and can load all pages. Comparisons use this page. Export includes all pages.'
                      "
                      >Page tools</span
                    >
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
                      :total="selectedResultTable.total"
                      :all-rows="selectedResultTable.exportRows"
                      :name="sourceName + ' · ' + selectedResultTable.title"
                      :rows="selectedResultTable.rows"
                      :columns="selectedResultTable.columns"
                    />
                    <DataExportButton
                      :all-rows="selectedResultTable.exportRows"
                      :label="selectedResultTable.pageId ? 'Export all' : 'Export'"
                      :file-base-name="selectedResultTable.exportFileBaseName"
                      :table-name="selectedResultTable.exportTableName"
                      :columns="selectedResultTable.columns"
                      :rows="selectedResultTable.rows"
                    />
                  </div>
                </div>

                <div class="data-grid min-h-0 flex-1 overflow-hidden relative">
                  <ExtendedDataTable
                    ref="extendedDataTable"
                    :dialect="dialect"
                    :class="mobile ? 'h-full' : 'h-full pb-20'"
                    :columns="toColumns(selectedResultTable.columns)"
                    :rows="
                      buildRows(selectedResultPageRows, selectedResultTable.id ?? selectedTableTab)
                    "
                    :can-edit="false"
                  />

                  <div
                    :class="
                      mobile ? 'page-controls' : 'absolute bottom-6 left-[50%] translate-x-[-50%]'
                    "
                  >
                    <DataPaginationBar
                      :disabled="paging"
                      :page-size-options="[10, 25, 50, 100, 200, 500, 1000]"
                      :page="selectedTablePage"
                      :page-size="selectedTablePageSize"
                      :total-pages="selectedResultTotalPages"
                      :summary="selectedResultPaginationSummary"
                      :can-previous="canPreviousResultPage"
                      :can-next="canNextResultPage"
                      @update:page="changeSelectedResultPage"
                      @update:page-size="changeSelectedResultPageSize"
                    />
                  </div>
                </div>
              </section>
            </template>
          </div>
        </div>

        <CollapsibleActivityPanel
          v-if="logs.length"
          v-model:expanded="logsVisible"
          :entries="logs"
          :empty-message="emptyLogMessage"
          expanded-class="border-t app-border shrink-0"
          collapsed-class="border-t app-border px-3 py-0 flex items-center justify-between shrink-0"
          panel-class="h-[8rem]"
        />
      </div>
    </div>
  </div>
</template>
