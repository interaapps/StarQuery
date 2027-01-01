<script setup lang="ts">
import { useToast } from 'primevue/usetoast'
import { getErrorMessage } from '@/services/error-message'
import { computed, ref } from 'vue'
import SplitButton from 'primevue/splitbutton'
import { triggerDataExport, type DataExportFormat } from '@/services/data-export'

const props = withDefaults(
  defineProps<{
    allRows?: () => Promise<Record<string, unknown>[]>
    fileBaseName: string
    columns: string[]
    rows: Record<string, unknown>[]
    tableName?: string
    disabled?: boolean
    smaller?: boolean
    severity?: 'primary' | 'secondary' | 'success' | 'info' | 'warning' | 'help' | 'danger'
    label?: string
  }>(),
  {
    label: 'Export',
    severity: 'secondary',
    smaller: true,
  },
)

const exportFormats = [
  { label: 'CSV', format: 'csv' },
  { label: 'JSON', format: 'json' },
  { label: 'SQL Inserts', format: 'sql' },
  { label: 'XML', format: 'xml' },
  { label: 'HTML Table', format: 'html' },
] as const

const busy = ref(false)
const toast = useToast()
const canExport = computed(() => !busy.value && !props.disabled && props.columns.length > 0)

const exportItems = computed(() =>
  exportFormats.map((entry) => ({
    label: entry.label,
    command: () => exportAs(entry.format),
  })),
)

async function exportAs(format: DataExportFormat) {
  if (!canExport.value) {
    return
  }

  busy.value = true
  try {
    const { columns, fileBaseName, tableName } = props
    triggerDataExport(format, {
      fileBaseName,
      columns,
      tableName,
      rows: props.allRows ? await props.allRows() : props.rows,
    })
  } catch (e) {
    toast.add({ severity: 'error', summary: getErrorMessage(e, 'Export failed'), life: 4000 })
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <SplitButton
    :button-props="{ 'aria-label': props.label }"
    :label="busy ? 'Exporting…' : props.label"
    icon="ti ti-download"
    size="small"
    :severity="props.severity"
    outlined
    :pt="
      props.smaller
        ? {
            pcButton: {
              root: 'pl-2 pr-3 py-1 text-sm',
            },
            pcDropdown: {
              root: 'p-0',
              dropdownicon: 'size-1',
              menubuttonicon: 'size-1',
            },
          }
        : {}
    "
    :disabled="!canExport"
    :model="exportItems"
    @click="exportAs('csv')"
  />
</template>
