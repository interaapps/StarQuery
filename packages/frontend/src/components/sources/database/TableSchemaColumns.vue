<script setup lang="ts">
import { computed, ref } from 'vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import SQLEditor from '@/components/editors/SQLEditor.vue'
import { getTableSchemaSupport } from '@/datasources/shared-sql/dialect'
import {
  columnTypes,
  renameColumn,
  togglePrimaryKey,
  type SchemaIssue,
} from '@/datasources/shared-sql/schema/designer'
import type { TableColumnDraft, TableSchemaDraft, TableSchemaMode } from '@/types/table-schema'
import type { DataSourceType } from '@/types/sql'

const schema = defineModel<TableSchemaDraft>('schema', { required: true })
const props = defineProps<{
  sourceType: DataSourceType
  mode: TableSchemaMode
  issue?: SchemaIssue
  search: string
}>()
const emit = defineEmits<{ remove: [index: number] }>()

const types = computed(() => columnTypes(props.sourceType))
const sqlite = computed(() => props.sourceType === 'sqlite')
const supportsIdentity = computed(() => !['duckdb', 'clickhouse'].includes(props.sourceType))
const keysEditable = computed(() =>
  getTableSchemaSupport(props.sourceType, props.mode).editableSections.includes('keys'),
)
const singlePrimary = computed(() => schema.value.columns.filter((c) => c.primaryKey).length === 1)
const focused = ref<string>()
const rows = computed(() => {
  const query = props.search.trim().toLowerCase()
  return schema.value.columns
    .map((column, index) => ({ column, index }))
    .filter(
      ({ column }) =>
        !query ||
        focused.value === column.id ||
        column.name.toLowerCase().includes(query) ||
        column.type.toLowerCase().includes(query),
    )
})

function renameOnly(column: TableColumnDraft) {
  return sqlite.value && !!column.originalName
}
function canIncrement(column: TableColumnDraft) {
  if (sqlite.value) return props.mode === 'create' && column.primaryKey && singlePrimary.value
  return !column.originalName || ['mysql', 'mariadb'].includes(props.sourceType)
}
function setIncrement(column: TableColumnDraft, enabled: boolean) {
  column.autoIncrement = enabled
  if (enabled) {
    column.nullable = false
    if (sqlite.value) column.type = 'INTEGER'
  }
}
function defaultLocked(column: TableColumnDraft) {
  return (
    renameOnly(column) ||
    (!column.originalName &&
      column.autoIncrement &&
      ['sqlite', 'postgres', 'cockroachdb'].includes(props.sourceType))
  )
}
</script>

<template>
  <div class="column-grid" :class="{ simple: !supportsIdentity }">
    <div class="column-row headings" aria-hidden="true">
      <span class="text-center">#</span>
      <span>Column name</span>
      <span>Data type</span>
      <span>Default value</span>
      <span v-if="supportsIdentity" class="text-center">Primary key</span>
      <span class="text-center">Nullable</span>
      <span v-if="supportsIdentity" class="text-center" title="Auto increment">Auto inc.</span>
      <span />
    </div>
    <div
      v-for="{ column, index } in rows"
      :key="column.id"
      :data-entry="column.id"
      @focusin="focused = column.id"
      @focusout="focused = undefined"
      class="column-row field-row"
      :class="{ invalid: issue?.id === column.id }"
    >
      <span class="number text-center text-xs tabular-nums">
        <i
          v-if="column.primaryKey"
          class="ti ti-key text-base text-amber-600 dark:text-amber-400"
          title="Primary key"
        />
        <span v-else class="opacity-55">{{ index + 1 }}</span>
      </span>
      <label class="col-name">
        <span>Column name</span>
        <InputText
          size="small"
          :model-value="column.name"
          fluid
          placeholder="column_name"
          :aria-label="'Column name ' + (index + 1)"
          autocomplete="off"
          spellcheck="false"
          :invalid="!column.name.trim() || column.referenceName !== undefined"
          @update:model-value="renameColumn(schema, column, $event ?? '')"
        />
      </label>
      <label class="col-type" data-field="type">
        <span>Data type</span>
        <Select
          v-model="column.type"
          :options="types"
          editable
          fluid
          size="small"
          :aria-label="'Data type for ' + (column.name || 'column ' + (index + 1))"
          placeholder="Type"
          :disabled="renameOnly(column) || (sqlite && column.autoIncrement)"
          :invalid="!column.type.trim()"
        />
      </label>
      <div class="col-default">
        <span>Default value</span>
        <div
          v-if="defaultLocked(column)"
          class="locked mono truncate text-xs"
          :title="column.defaultValue"
        >
          {{ column.defaultValue || '—' }}
        </div>
        <div v-else class="default-sql" @keydown.tab.capture.stop>
          <SQLEditor
            v-model="column.defaultValue"
            :source-type="sourceType"
            height="28px"
            placeholder="None"
            :aria-label="'Default value for ' + (column.name || 'column ' + (index + 1))"
          />
        </div>
      </div>
      <label v-if="supportsIdentity" class="flag" title="Primary key">
        <Checkbox
          :model-value="column.primaryKey"
          binary
          size="small"
          :aria-label="'Primary key for ' + column.name"
          :disabled="!keysEditable || !column.name.trim() || column.referenceName !== undefined"
          @update:model-value="togglePrimaryKey(schema, column, sqlite)"
        />
        <span>Primary key</span>
      </label>
      <label class="flag" title="Allow NULL values">
        <Checkbox
          v-model="column.nullable"
          binary
          size="small"
          :aria-label="'Nullable for ' + column.name"
          :disabled="renameOnly(column) || column.primaryKey || column.autoIncrement"
        />
        <span>Nullable</span>
      </label>
      <label v-if="supportsIdentity" class="flag" data-field="autoIncrement" title="Auto increment">
        <Checkbox
          :model-value="column.autoIncrement"
          binary
          size="small"
          :aria-label="'Auto increment for ' + column.name"
          :disabled="!canIncrement(column)"
          @update:model-value="setIncrement(column, $event)"
        />
        <span>Auto inc.</span>
      </label>
      <Button
        icon="ti ti-trash"
        class="remove"
        text
        severity="secondary"
        size="small"
        :disabled="schema.columns.length === 1"
        :aria-label="'Remove column ' + (column.name || index + 1)"
        :title="schema.columns.length === 1 ? 'Keep at least one column' : 'Remove column'"
        @click="emit('remove', index)"
      />
    </div>
    <p v-if="!rows.length" class="text-sm opacity-65 text-center py-8">No matching columns</p>
  </div>
</template>

<style scoped>
.column-grid {
  container-type: inline-size;
}
.column-row {
  display: grid;
  grid-template-columns:
    1.65rem minmax(0, 1fr) minmax(0, 1.08fr) minmax(0, 1fr)
    4.9rem 3.9rem 4rem 2rem;
  gap: 0.6rem;
  align-items: center;
  padding: 0.6rem 0.8rem;
  border-bottom: 1px solid var(--app-border-color);
}
.simple .column-row {
  grid-template-columns: 1.65rem repeat(3, minmax(0, 1fr)) 4rem 2rem;
}
.headings {
  position: sticky;
  top: 0;
  z-index: 2;
  background: color-mix(in srgb, var(--app-bg), #888 6%);
  font-weight: 600;
  font-size: 0.75rem;
  color: color-mix(in srgb, currentColor 78%, transparent);
}
.headings > span:nth-child(n + 2):nth-child(-n + 4) {
  padding-left: 0.5rem;
}
.field-row:hover,
.field-row:focus-within {
  background: rgb(128 128 128 / 4%);
}
.field-row.invalid {
  box-shadow: inset 3px 0 #e18b37;
}
.field-row > * {
  min-width: 0;
}
.field-row label > span,
.col-default > span {
  display: none;
}
.flag {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  font-size: 0.75rem;
  min-height: 2rem;
}
.field-row :deep(.p-inputtext),
.field-row :deep(.p-select),
.default-sql,
.locked {
  border-radius: 0.375rem;
  font-size: 0.8125rem;
  min-height: 2rem;
}
.field-row :deep(.p-inputtext:not(:focus, .p-invalid)),
.field-row :deep(.p-select:not(.p-focus, .p-invalid)),
.default-sql,
.locked {
  border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
  background: transparent;
}
.field-row :deep(.p-inputtext),
.field-row :deep(.p-select-label) {
  padding: 0.375rem 0.5rem;
}
.field-row :deep(.p-select-label) {
  font-family: 'JetBrains Mono Variable', monospace;
  min-width: 0;
  font-size: 0.75rem;
}
.field-row :deep(.p-select-dropdown) {
  width: 1.7rem;
}
.field-row :deep(.p-select-dropdown svg) {
  width: 0.7rem;
}
.default-sql {
  padding: 1px 0.35rem;
}
.default-sql:focus-within {
  border-color: var(--p-primary-color);
}
.default-sql :deep(.cm-editor) {
  outline: none;
  font-size: 0.75rem;
}
.default-sql :deep(.cm-content) {
  padding: 0;
  line-height: 28px;
}
.default-sql :deep(.cm-placeholder) {
  opacity: 0.65;
}
.default-sql :deep(.cm-scroller) {
  scrollbar-width: none;
}
.locked {
  padding: 0.4rem 0.5rem;
  opacity: 0.55;
}
.remove:hover {
  color: var(--p-red-500);
  background: rgb(239 68 68 / 8%);
}

@container (max-width: 45rem) {
  .column-row.field-row,
  .simple .column-row.field-row {
    grid-template-columns: repeat(6, minmax(0, 1fr)) 2rem;
    padding: 0.8rem 1rem;
    gap: 0.5rem 0.75rem;
    align-items: end;
  }
  .column-row.headings,
  .number {
    display: none;
  }
  .field-row label > span,
  .col-default > span {
    display: block;
    font-size: 0.75rem;
  }
  .col-name > span,
  .col-type > span,
  .col-default > span {
    margin-bottom: 0.25rem;
  }
  .col-name,
  .col-type,
  .col-default,
  .flag {
    grid-column: span 2;
  }
  .flag {
    justify-content: start;
  }
  .remove {
    grid-column: -2;
    grid-row: 1;
  }
}
@container (max-width: 33rem) {
  .column-row.field-row,
  .simple .column-row.field-row {
    gap: 0.5rem;
  }
  .col-name,
  .col-type {
    grid-column: span 3;
  }
  .col-default {
    grid-column: 1 / -1;
  }
  .flag {
    grid-column: span 2;
    white-space: nowrap;
    gap: 0.25rem;
  }
  .flag:last-of-type {
    grid-column: span 3;
    justify-self: center;
  }
}
@container (max-width: 22rem) {
  .flag {
    grid-column: span 3;
  }
  .flag:last-of-type {
    grid-column: span 3;
    justify-self: start;
  }
}
</style>
