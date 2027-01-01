<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import InputText from 'primevue/inputtext'
import MultiSelect from 'primevue/multiselect'
import Select from 'primevue/select'
import SQLEditor from '@/components/editors/SQLEditor.vue'
import TableSchemaColumns from './TableSchemaColumns.vue'
import { getSqlTableSchemaUi, getTableSchemaSupport } from '@/datasources/shared-sql/dialect'
import {
  columnTypes,
  renameColumn,
  syncPrimaryKey,
  togglePrimaryKey,
  type SchemaIssue,
} from '@/datasources/shared-sql/schema/designer'
import { useWorkspaceStore } from '@/stores/workspace-store'
import {
  createCheckDraft,
  createColumnDraft,
  createForeignKeyDraft,
  createIndexDraft,
  createKeyDraft,
  createTriggerDraft,
  createVirtualColumnDraft,
  createVirtualForeignKeyDraft,
  parseColumns,
  type TableKeyDraft,
  type TableSchemaDraft,
  type TableSchemaMode,
  type TableSchemaSection,
} from '@/types/table-schema'
import type { SQLTableDetails } from '@/types/sql'
import type { DataSourceRecord } from '@/types/workspace'

const schema = defineModel<TableSchemaDraft>('schema', { required: true })
const props = defineProps<{
  section: TableSchemaSection
  source: DataSourceRecord
  mode: TableSchemaMode
  issue?: SchemaIssue
}>()

const workspace = useWorkspaceStore()
const sourceType = computed(() => props.source.type)
const ui = computed(() => getSqlTableSchemaUi(sourceType.value, props.mode))
const sqlite = computed(() => sourceType.value === 'sqlite')
const supportsMethod = computed(() =>
  ['mysql', 'mariadb', 'postgres', 'cockroachdb'].includes(sourceType.value),
)
const editable = computed(
  () =>
    props.section.id === 'virtualForeignKeys' ||
    getTableSchemaSupport(sourceType.value, props.mode).editableSections.includes(props.section.id),
)
const search = ref('')
const list = ref<HTMLElement>()
const entries = computed(() => schema.value[props.section.id])
const columns = computed(() =>
  [...schema.value.columns, ...schema.value.virtualColumns]
    .map((c) => c.name.trim())
    .filter(Boolean),
)
const types = computed(() => columnTypes(sourceType.value))
const defaultType = computed(() => {
  switch (sourceType.value) {
    case 'sqlite':
      return 'TEXT'
    case 'oracle':
      return 'VARCHAR2(255)'
    case 'clickhouse':
      return 'String'
    default:
      return 'VARCHAR(255)'
  }
})
const tables = ref<string[]>([])
const tableColumns = ref(new Map<string, string[]>())
const tablesUrl = computed(
  () => `/api/projects/${props.source.projectId}/sources/${props.source.id}/tables`,
)
async function suggestColumns(table: string) {
  if (!tables.value.includes(table) || tableColumns.value.has(table)) return
  tableColumns.value.set(table, [])
  try {
    const client = await workspace.getClient()
    const { data } = await client.get<SQLTableDetails>(
      tablesUrl.value + '/' + encodeURIComponent(table),
    )
    tableColumns.value.set(
      table,
      data.columns.map((column) => column.name),
    )
  } catch {
    tableColumns.value.delete(table)
  }
}

function suggestions(table: string, value: string) {
  const options =
    table === schema.value.name ? columns.value : (tableColumns.value.get(table) ?? [])
  const prefix = parseColumns(value.slice(0, value.lastIndexOf(',') + 1))
  return options
    .filter((option) => !prefix.includes(option))
    .map((option) => [...prefix, option].join(', '))
}
const labels = {
  columns: 'column',
  keys: 'key',
  foreignKeys: 'foreign key',
  checks: 'check',
  indexes: 'index',
  virtualColumns: 'virtual column',
  virtualForeignKeys: 'virtual foreign key',
  triggers: 'trigger',
}
const label = computed(() => labels[props.section.id])
const keyTypes = [
  { label: 'Primary key', value: 'primary' },
  { label: 'Unique key', value: 'unique' },
]
const actions = ['NO ACTION', 'RESTRICT', 'CASCADE', 'SET NULL', 'SET DEFAULT']
const storage = [
  { label: 'Virtual', value: 'virtual' },
  { label: 'Stored', value: 'stored' },
]
const description = computed(() => {
  if (sqlite.value && props.mode === 'edit' && props.section.id === 'columns')
    return 'SQLite allows adding, renaming and dropping columns here.'
  return props.section.description
})

onMounted(async () => {
  if (!['foreignKeys', 'virtualForeignKeys'].includes(props.section.id)) return
  try {
    const client = await workspace.getClient()
    const { data } = await client.get<{ name: string }[]>(tablesUrl.value)
    tables.value = data.map((table) => table.name)
  } catch {
    // The target table can still be entered manually.
  }
})

async function focusEntry(id: string) {
  search.value = ''
  await nextTick()
  const row = list.value?.querySelector<HTMLElement>(`[data-entry="${id}"]`)
  row?.scrollIntoView({ block: 'nearest' })
  const field = props.issue?.id === id && props.issue.field
  const target = (field && row?.querySelector(`[data-field="${field}"]`)) || row
  target
    ?.querySelector<HTMLElement>('input:enabled, [role=combobox], [contenteditable=true]')
    ?.focus()
}
defineExpose({ focusEntry })

function addEntry() {
  switch (props.section.id) {
    case 'columns':
      schema.value.columns.push(createColumnDraft({ type: defaultType.value }))
      break
    case 'keys':
      schema.value.keys.push(createKeyDraft())
      break
    case 'foreignKeys':
      schema.value.foreignKeys.push(createForeignKeyDraft())
      break
    case 'indexes':
      schema.value.indexes.push(createIndexDraft())
      break
    case 'checks':
      schema.value.checks.push(createCheckDraft())
      break
    case 'triggers':
      schema.value.triggers.push(createTriggerDraft())
      break
    case 'virtualColumns':
      schema.value.virtualColumns.push(
        createVirtualColumnDraft({
          storage: ui.value.virtualColumnStorageLocked ? 'stored' : 'virtual',
          type: defaultType.value,
        }),
      )
      break
    case 'virtualForeignKeys':
      schema.value.virtualForeignKeys.push(createVirtualForeignKeyDraft())
      break
  }
  focusEntry(entries.value[entries.value.length - 1]!.id)
}

function removeEntry(index: number) {
  if (props.section.id === 'columns') {
    const column = schema.value.columns[index]
    if (!column || schema.value.columns.length === 1) return
    if (column.primaryKey && schema.value.keys.some((key) => key.type === 'primary')) {
      togglePrimaryKey(schema.value, column, sqlite.value)
    }
  }
  entries.value.splice(index, 1)
  if (props.section.id === 'keys') syncPrimaryKey(schema.value, sqlite.value)
}

function setKeyType(key: TableKeyDraft, type: TableKeyDraft['type']) {
  key.type = type
  syncPrimaryKey(schema.value, sqlite.value)
}

function setColumns(entry: { columns: string }, selected: string[]) {
  entry.columns = selected.join(', ')
  if (props.section.id === 'keys') syncPrimaryKey(schema.value, sqlite.value)
}
</script>

<template>
  <section class="section flex-1 min-h-0 flex flex-col">
    <header class="toolbar flex items-center justify-between gap-3 px-5 py-4">
      <slot name="navigation" />
      <div class="min-w-0" :class="{ 'desktop-heading': $slots.navigation }">
        <h3 class="font-semibold">{{ section.label }}</h3>
        <p v-if="entries.length" class="description">{{ description }}</p>
      </div>
      <div class="flex items-center flex-wrap gap-2">
        <div v-if="section.id === 'columns' && (entries.length > 7 || search)" class="relative">
          <InputText
            v-model="search"
            class="w-40 pr-7"
            placeholder="Find column…"
            aria-label="Find column by name or type"
            size="small"
          />
          <button
            v-if="search"
            type="button"
            class="absolute right-2 top-1/2 -translate-y-1/2 ti ti-x text-sm"
            aria-label="Clear search"
            @click="search = ''"
          />
        </div>
        <Button
          v-if="editable && entries.length"
          icon="ti ti-plus"
          :label="'Add ' + label"
          size="small"
          outlined
          @click="addEntry"
        />
        <span v-else-if="!editable" class="text-xs opacity-70"
          ><i class="ti ti-lock" /> Read only</span
        >
      </div>
    </header>

    <div ref="list" class="entry-list overflow-auto min-h-0 flex-1 border-t app-border">
      <div
        v-if="!entries.length"
        class="flex flex-col gap-3 items-center justify-center px-6 py-8 text-center min-h-full"
      >
        <i :class="section.icon" class="text-3xl opacity-45" />
        <div>
          <div class="text-sm font-semibold">No {{ section.label.toLowerCase() }} yet</div>
          <p class="description max-w-sm">{{ description }}</p>
        </div>
        <Button
          v-if="editable"
          icon="ti ti-plus"
          :label="'Add ' + label"
          size="small"
          outlined
          @click="addEntry"
        />
      </div>

      <TableSchemaColumns
        v-else-if="section.id === 'columns'"
        v-model:schema="schema"
        :source-type="sourceType"
        :mode="mode"
        :search="search"
        :issue="issue"
        @remove="removeEntry"
      />

      <template v-else>
        <div
          v-for="(entry, index) in entries"
          :key="entry.id"
          :data-entry="entry.id"
          class="entry flex gap-2 px-5 py-4 border-b app-border"
          :class="{ invalid: issue?.id === entry.id }"
        >
          <div class="fields flex-1 min-w-0" :inert="!editable">
            <label>
              <span>Name</span>
              <InputText
                :model-value="entry.name"
                size="small"
                fluid
                :invalid="issue?.id === entry.id && !issue.field"
                :placeholder="label.replace(/ /g, '_') + '_name'"
                autocomplete="off"
                @update:model-value="
                  'storage' in entry
                    ? renameColumn(schema, entry, $event ?? '')
                    : (entry.name = $event ?? '')
                "
              />
            </label>

            <label v-if="'type' in entry && 'columns' in entry" data-field="type">
              <span>Type</span>
              <Select
                size="small"
                :model-value="entry.type"
                :options="keyTypes"
                option-label="label"
                option-value="value"
                fluid
                aria-label="Key type"
                @update:model-value="setKeyType(entry, $event)"
              />
            </label>

            <label
              v-if="'columns' in entry"
              data-field="columns"
              :class="{ wide: section.id === 'keys' }"
            >
              <span>{{ 'referencedTable' in entry ? 'Local columns' : 'Columns' }}</span>
              <MultiSelect
                :model-value="parseColumns(entry.columns)"
                :options="[...new Set([...columns, ...parseColumns(entry.columns)])]"
                fluid
                size="small"
                :filter="columns.length > 7"
                :show-toggle-all="false"
                display="chip"
                :invalid="
                  !!entry.columns && parseColumns(entry.columns).some((c) => !columns.includes(c))
                "
                aria-label="Columns"
                placeholder="Select columns in order"
                @update:model-value="setColumns(entry, $event)"
              />
            </label>

            <template v-if="'referencedTable' in entry">
              <label data-field="referencedTable">
                <span>Referenced table</span>
                <Select
                  v-model="entry.referencedTable"
                  size="small"
                  fluid
                  editable
                  :options="tables"
                  aria-label="Referenced table"
                  placeholder="users"
                />
              </label>
              <label data-field="referencedColumns">
                <span>Referenced columns</span>
                <InputText
                  v-model="entry.referencedColumns"
                  size="small"
                  fluid
                  placeholder="id, tenant_id"
                  :list="entry.id + '-references'"
                  autocomplete="off"
                  @focus="suggestColumns(entry.referencedTable)"
                />
                <datalist :id="entry.id + '-references'">
                  <option
                    v-for="name in suggestions(entry.referencedTable, entry.referencedColumns)"
                    :key="name"
                    :value="name"
                  />
                </datalist>
              </label>
              <template v-if="'onDelete' in entry">
                <label>
                  <span>On delete</span>
                  <Select
                    size="small"
                    v-model="entry.onDelete"
                    :options="actions"
                    fluid
                    aria-label="On delete"
                  />
                </label>
                <label v-if="sourceType !== 'oracle'">
                  <span>On update</span>
                  <Select
                    size="small"
                    v-model="entry.onUpdate"
                    :options="actions"
                    fluid
                    aria-label="On update"
                  />
                </label>
              </template>
              <label v-else class="wide">
                <span>Display columns <small>(optional)</small></span>
                <InputText
                  v-model="entry.displayColumns"
                  size="small"
                  fluid
                  placeholder="name, email"
                  :list="entry.id + '-display'"
                  autocomplete="off"
                  @focus="suggestColumns(entry.referencedTable)"
                />
                <datalist :id="entry.id + '-display'">
                  <option
                    v-for="name in suggestions(entry.referencedTable, entry.displayColumns)"
                    :key="name"
                    :value="name"
                  />
                </datalist>
              </label>
            </template>

            <template v-if="'method' in entry">
              <label v-if="supportsMethod">
                <span>Method <small>(optional)</small></span>
                <InputText
                  v-model="entry.method"
                  size="small"
                  fluid
                  :placeholder="ui.indexMethodPlaceholder"
                />
              </label>
              <label class="inline-field"
                ><Checkbox v-model="entry.unique" binary size="small" /> Unique index</label
              >
            </template>

            <template v-if="'storage' in entry">
              <label data-field="type">
                <span>Data type</span>
                <Select
                  v-model="entry.type"
                  editable
                  fluid
                  size="small"
                  :options="types"
                  aria-label="Data type"
                />
              </label>
              <label>
                <span>Storage</span>
                <Select
                  v-model="entry.storage"
                  :options="storage"
                  option-label="label"
                  option-value="value"
                  size="small"
                  fluid
                  :disabled="ui.virtualColumnStorageLocked"
                  aria-label="Storage"
                />
              </label>
              <label class="inline-field"
                ><Checkbox v-model="entry.nullable" binary size="small" /> Nullable</label
              >
            </template>
            <div v-if="'expression' in entry" data-field="expression" class="wide">
              <span>Expression</span>
              <div class="sql-field">
                <SQLEditor
                  v-model="entry.expression"
                  aria-label="Expression"
                  multiline
                  height="5.5rem"
                  :source-type="sourceType"
                  :placeholder="'storage' in entry ? 'price * quantity' : 'price >= 0'"
                />
              </div>
            </div>
            <div v-if="'sql' in entry" data-field="sql" class="wide">
              <span>SQL definition</span>
              <div class="sql-field">
                <SQLEditor
                  v-model="entry.sql"
                  multiline
                  height="9rem"
                  aria-label="SQL definition"
                  :source-type="sourceType"
                  placeholder="CREATE TRIGGER …"
                />
              </div>
            </div>
          </div>
          <Button
            v-if="editable"
            icon="ti ti-trash"
            class="mt-5 self-start hover:text-red-500"
            text
            severity="secondary"
            size="small"
            :aria-label="'Remove ' + label + ' ' + (entry.name || index + 1)"
            :title="'Remove ' + label"
            @click="removeEntry(index)"
          />
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.section {
  container-type: inline-size;
}
@media (max-width: 1010px) {
  .desktop-heading {
    display: none;
  }
}
.description {
  font-size: 0.78rem;
  opacity: 0.68;
  margin-top: 0.2rem;
}
.entry-list {
  scroll-padding: 2.75rem 0 0.5rem;
}
.entry.invalid {
  box-shadow: inset 3px 0 #e18b37;
}
.fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.9rem 1rem;
}
.fields > * {
  min-width: 0;
  display: flex;
  flex-direction: column;
  font-size: 0.8125rem;
  gap: 0.4rem;
}
.fields > * > span {
  font-size: 0.75rem;
  font-weight: 500;
  opacity: 0.8;
}
.fields .inline-field {
  flex-direction: row;
  align-items: center;
  align-self: end;
  min-height: 2.125rem;
}
.fields .wide {
  grid-column: 1 / -1;
}
.fields :deep(.p-multiselect-label) {
  flex-wrap: wrap;
}
.sql-field {
  border: 1px solid var(--p-inputtext-border-color);
  border-radius: 0.375rem;
  overflow: hidden;
}
.sql-field:focus-within {
  border-color: var(--p-primary-color);
}
.sql-field :deep(.cm-editor) {
  outline: none;
}
@container (max-width: 40rem) {
  .toolbar {
    flex-wrap: wrap;
    padding: 0.8rem 1rem;
  }
  .toolbar .description {
    display: none;
  }
  .fields {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
