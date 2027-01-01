<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, useId, watch } from 'vue'
import { useClipboard, useRefHistory } from '@vueuse/core'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import { useConfirm } from 'primevue/useconfirm'
import { useToast } from 'primevue/usetoast'
import HighlightedCode from '@/components/agent/HighlightedCode.vue'
import TableSchemaSectionEditor from './TableSchemaSectionEditor.vue'
import { getRegisteredDataSourceDefinition } from '@/datasources/registry'
import {
  createDefaultSqlTableSchema,
  getTableSchemaSupport,
} from '@/datasources/shared-sql/dialect'
import { schemaIssue } from '@/datasources/shared-sql/schema/designer'
import {
  loadTableSchemaState,
  serializeVirtualForeignKeys,
} from '@/datasources/shared-sql/schema/metadata'
import {
  buildCreateTableStatements,
  buildEditTableStatements,
} from '@/datasources/shared-sql/schema/sql'
import { getErrorMessage } from '@/services/error-message'
import { confirmProduction } from '@/services/production'
import { sourceContext } from '@/services/workspace-actions'
import { useWorkspaceStore } from '@/stores/workspace-store'
import {
  TABLE_SCHEMA_SECTIONS,
  createDefaultTableSchema,
  type TableSchemaDraft,
  type TableSchemaMode,
  type TableSchemaSectionId,
} from '@/types/table-schema'
import type { DataSourceRecord } from '@/types/workspace'

const props = defineProps<{
  source: DataSourceRecord
  mode: TableSchemaMode
  tableName?: string | null
}>()
const visible = defineModel<boolean>('visible', { required: true })
const emit = defineEmits<{ applied: [payload: { tableName: string }] }>()

const workspace = useWorkspaceStore()
const toast = useToast()
const confirm = useConfirm()
const { copy, copied } = useClipboard({ legacy: true })
const id = useId()
const editor = ref<InstanceType<typeof TableSchemaSectionEditor>>()
const isLoading = ref(false)
const loadError = ref('')
const retry = ref(0)
const isSaving = ref(false)
const previewOpen = ref(true)
const schema = ref(createDefaultTableSchema())
const original = shallowRef<TableSchemaDraft | null>(null)
const initial = ref('')
const history = useRefHistory(schema, { deep: true, capacity: 40 })
const selectedSection = ref<TableSchemaSectionId>('columns')
const isEdit = computed(() => props.mode === 'edit')
const sourceLabel = computed(
  () => getRegisteredDataSourceDefinition(props.source.type, workspace.serverInfo).label,
)
const support = computed(() => getTableSchemaSupport(props.source.type, props.mode))
const sections = computed(() =>
  TABLE_SCHEMA_SECTIONS.filter(
    ({ id }) =>
      support.value.sections.includes(id) &&
      (support.value.editableSections.includes(id) ||
        id === 'virtualForeignKeys' ||
        schema.value[id].length),
  ),
)
const selected = computed(
  () => sections.value.find(({ id }) => id === selectedSection.value) ?? TABLE_SCHEMA_SECTIONS[0]!,
)
const ready = computed(
  () => !isLoading.value && !loadError.value && (!isEdit.value || !!original.value),
)
const issue = computed(() => schemaIssue(schema.value, props.source.type))
const name = computed(() => schema.value.name.trim())

const preview = computed(() => {
  if (!ready.value || issue.value || !name.value) return { sql: '', count: 0 }
  try {
    const statements = original.value
      ? buildEditTableStatements({
          sourceType: props.source.type,
          tableName: original.value.name,
          original: original.value,
          next: schema.value,
        })
      : buildCreateTableStatements(props.source.type, schema.value)
    return { sql: statements.join(';\n'), count: statements.length }
  } catch (error) {
    return { sql: '', count: 0, error: getErrorMessage(error, 'SQL preview unavailable') }
  }
})

const metadataChanged = computed(
  () =>
    JSON.stringify(schema.value.virtualForeignKeys) !==
    JSON.stringify(original.value?.virtualForeignKeys ?? []),
)
const canSubmit = computed(
  () =>
    ready.value &&
    !!name.value &&
    !issue.value &&
    !preview.value.error &&
    (preview.value.count > 0 || metadataChanged.value) &&
    !isSaving.value,
)
const droppedColumns = computed(
  () => preview.value.sql.match(/^ALTER TABLE .+? DROP COLUMN /gim)?.length ?? 0,
)
const emptyPreview = computed(() => {
  if (issue.value || preview.value.error) return 'Resolve the issue below to preview SQL.'
  if (!name.value) return 'Enter a table name to preview the CREATE TABLE statement.'
  return metadataChanged.value
    ? 'Only datasource metadata will change.'
    : 'No SQL changes to preview.'
})

watch(
  [visible, () => props.tableName, () => props.source.id, () => props.mode, retry],
  async ([open, tableName], _, cleanup) => {
    if (!open) return
    let stale = false
    cleanup(() => {
      stale = true
    })
    selectedSection.value = 'columns'
    previewOpen.value = window.innerHeight > 640 && window.innerWidth > 650
    loadError.value = ''
    original.value = null
    isLoading.value = true
    try {
      if (isEdit.value) {
        const projectId = workspace.currentProjectId
        if (!projectId || !tableName) throw new Error('Select a table in the current workspace.')
        const source = props.source
        const client = await workspace.getClient()
        if (stale) return
        const state = await loadTableSchemaState({ client, projectId, source, tableName })
        if (stale) return
        original.value = state.original
        schema.value = state.schema
      } else {
        schema.value = createDefaultSqlTableSchema(props.source.type)
      }
      initial.value = JSON.stringify(schema.value)
      history.commit()
      history.clear()
    } catch (error) {
      if (!stale) loadError.value = getErrorMessage(error, 'Could not load the table definition.')
    } finally {
      if (!stale) isLoading.value = false
    }
  },
  { immediate: true },
)

function close() {
  if (isSaving.value) return
  if (!ready.value || initial.value === JSON.stringify(schema.value)) {
    visible.value = false
    return
  }
  confirm.require({
    header: 'Discard changes?',
    defaultFocus: 'reject',
    message: 'Your unsaved table edits will be lost.',
    rejectProps: { label: 'Keep editing', severity: 'secondary', text: true },
    acceptProps: { label: 'Discard changes', severity: 'danger' },
    accept: () => {
      visible.value = false
    },
  })
}

async function showIssue() {
  if (!issue.value) return
  selectedSection.value = issue.value.section
  await nextTick()
  editor.value?.focusEntry(issue.value.id)
}

async function copySql() {
  try {
    await copy(preview.value.sql)
  } catch {
    toast.add({ severity: 'error', summary: 'Could not copy SQL', life: 3000 })
  }
}

async function applySchema() {
  const data = sourceContext(props.source)
  if (!data || !canSubmit.value) return
  const query = preview.value.sql
  const tableName = name.value
  isSaving.value = true
  try {
    if (!(await confirmProduction(data, 'Apply schema changes?', query))) return
    if (query) {
      const client = await workspace.getClient()
      await client.post(`/api/projects/${data.projectId}/sources/${data.sourceId}/query`, { query })
    }
    if (metadataChanged.value) {
      await workspace.updateDataSource(data.sourceId, {
        config: serializeVirtualForeignKeys(
          props.source,
          tableName,
          schema.value.virtualForeignKeys,
        ),
      })
    }
    toast.add({
      severity: 'success',
      summary: isEdit.value ? 'Table updated' : 'Table created',
      detail: isEdit.value ? `${tableName} schema was updated` : `${tableName} was created`,
      life: 2200,
    })
    visible.value = false
    emit('applied', { tableName })
  } catch (error) {
    toast.add({
      severity: 'error',
      summary: isEdit.value ? 'Table update failed' : 'Table creation failed',
      detail: getErrorMessage(error, 'The table schema could not be saved'),
      life: 4200,
    })
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <Dialog
    :visible="visible"
    modal
    maximizable
    :draggable="false"
    :maximize-button-props="{
      'aria-label': 'Toggle full screen',
      severity: 'secondary',
      text: true,
      rounded: true,
    }"
    :aria-labelledby="id + '-title'"
    :closable="!isSaving"
    :close-on-escape="!isSaving"
    class="schema-dialog"
    :pt="{
      header: { class: 'schema-header border-b app-border px-5 py-4 gap-3' },
      content: { class: 'p-0 flex flex-1 min-h-0 overflow-hidden' },
      footer: { class: 'border-t app-border px-5 py-3' },
    }"
    @update:visible="close"
  >
    <template #header>
      <div class="schema-heading flex min-w-0 flex-1 items-center gap-3">
        <div class="flex items-center gap-3 min-w-0 flex-1">
          <span
            class="grid place-items-center shrink-0 size-10 rounded-xl bg-primary-500/10 text-primary-600 dark:text-primary-300"
          >
            <i class="ti text-xl" :class="isEdit ? 'ti-table-options' : 'ti-table-plus'" />
          </span>
          <div class="min-w-0">
            <h2 :id="id + '-title'" class="text-lg font-semibold">
              {{ isEdit ? 'Edit table' : 'Create table' }}
            </h2>
            <p class="truncate text-xs opacity-70" :title="source.name">
              {{ source.name }} <span class="px-1 opacity-60">/</span> {{ sourceLabel }}
            </p>
          </div>
        </div>
        <label class="table-name flex items-center gap-3 mr-2 text-sm font-medium">
          <span class="shrink-0">Table name</span>
          <span v-if="isEdit" class="mono truncate text-sm" :title="tableName ?? ''">{{
            tableName
          }}</span>
          <InputText
            v-else
            v-model="schema.name"
            size="small"
            class="mono min-w-0 w-full"
            placeholder="e.g. customers"
            autofocus
            :disabled="isSaving"
            autocomplete="off"
          />
        </label>
      </div>
    </template>

    <div v-if="!ready" class="m-auto p-6 text-center text-sm" role="status">
      <template v-if="isLoading"
        ><i class="ti ti-loader-2 animate-spin inline-block mr-2" />Loading table schema…</template
      >
      <template v-else>
        <p class="mb-3">{{ loadError }}</p>
        <Button
          size="small"
          severity="secondary"
          label="Try again"
          icon="ti ti-refresh"
          @click="retry++"
        />
      </template>
    </div>

    <div v-else class="schema-body flex w-full min-w-0" :inert="isSaving">
      <nav
        v-if="sections.length > 1"
        class="schema-nav shrink-0 w-[13.5rem] overflow-auto border-r app-border p-3 bg-neutral-500/4"
        aria-label="Table sections"
      >
        <template v-for="section in sections" :key="section.id">
          <p
            v-if="section.id === 'columns' || section.id === 'virtualColumns'"
            class="px-2 pt-2 pb-2.5 text-[11px] font-semibold tracking-widest uppercase opacity-60"
            :class="{ 'mt-4 border-t app-border pt-5': section.id === 'virtualColumns' }"
          >
            {{ section.id === 'columns' ? 'Structure' : 'Virtual' }}
          </p>
          <button
            type="button"
            class="flex gap-2.5 items-center w-full text-[13px] font-medium text-left px-2.5 py-2.5 my-0.5 rounded-lg transition-colors"
            :aria-current="selectedSection === section.id ? 'page' : undefined"
            :class="
              selectedSection === section.id
                ? 'bg-primary-500/10 text-primary-700 dark:text-primary-300'
                : 'hover:bg-neutral-500/10'
            "
            @click="selectedSection = section.id"
          >
            <i class="text-base" :class="section.icon" />
            <span class="flex-1">{{ section.label }}</span>
            <i
              v-if="issue?.section === section.id"
              class="ti ti-alert-circle text-orange-600 dark:text-orange-400"
              aria-label="Needs attention"
            />
            <span v-else-if="schema[section.id].length" class="text-xs tabular-nums opacity-70">{{
              schema[section.id].length
            }}</span>
          </button>
        </template>
      </nav>
      <div class="flex-1 min-w-0 min-h-0 flex flex-col">
        <TableSchemaSectionEditor
          ref="editor"
          :key="selectedSection"
          v-model:schema="schema"
          :section="selected"
          :source="source"
          :mode="mode"
          :issue="issue"
        >
          <template v-if="sections.length > 1" #navigation>
            <Select
              class="section-select"
              v-model="selectedSection"
              :options="sections"
              option-label="label"
              option-value="id"
              aria-label="Table section"
              size="small"
            >
              <template #option="{ option }"
                ><i :class="option.icon" /> {{ option.label }}</template
              >
            </Select>
          </template>
        </TableSchemaSectionEditor>

        <section class="shrink-0 border-t app-border">
          <div class="flex items-center gap-2 px-5">
            <button
              type="button"
              class="flex items-center gap-2 text-[13px] font-semibold py-3 flex-1 whitespace-nowrap"
              :aria-expanded="previewOpen"
              @click="previewOpen = !previewOpen"
            >
              <i class="ti ti-code text-base" />
              SQL preview
              <span v-if="preview.count" class="statement-count text-xs font-normal opacity-65">
                {{ preview.count }} {{ preview.count === 1 ? 'statement' : 'statements' }}
              </span>
              <i
                class="ti text-sm opacity-65"
                :class="previewOpen ? 'ti-chevron-down' : 'ti-chevron-up'"
              />
            </button>
            <Button
              v-if="preview.sql"
              :icon="copied ? 'ti ti-check' : 'ti ti-copy'"
              :label="copied ? 'Copied' : 'Copy SQL'"
              severity="secondary"
              size="small"
              text
              @click="copySql"
            />
          </div>
          <div v-if="previewOpen" class="preview border-t app-border bg-neutral-500/4">
            <HighlightedCode v-if="preview.sql" :code="preview.sql" lang="sql" class="sql-code" />
            <div v-else class="px-5 py-4 text-xs opacity-70">
              {{ emptyPreview }}
            </div>
          </div>
        </section>
      </div>
    </div>

    <template #footer>
      <div class="schema-footer flex w-full items-center gap-2">
        <div v-if="ready" class="flex shrink-0">
          <Button
            icon="ti ti-arrow-back-up"
            aria-label="Undo"
            title="Undo"
            text
            severity="secondary"
            size="small"
            :disabled="isSaving || !history.canUndo.value"
            @click="history.undo"
          />
          <Button
            icon="ti ti-arrow-forward-up"
            aria-label="Redo"
            title="Redo"
            text
            severity="secondary"
            size="small"
            :disabled="isSaving || !history.canRedo.value"
            @click="history.redo"
          />
        </div>
        <div class="status flex-1 min-w-0 text-xs text-left" aria-live="polite">
          <template v-if="ready">
            <button
              v-if="issue"
              type="button"
              class="problem inline-flex text-left gap-1.5 items-center hover:underline"
              @click="showIssue"
            >
              <i class="ti ti-alert-circle text-base" /> {{ issue.message }}
              <i class="ti ti-arrow-right" />
            </button>
            <span v-else-if="preview.error" class="problem">{{ preview.error }}</span>
            <span v-else-if="droppedColumns" class="problem"
              ><i class="ti ti-alert-triangle" /> Applying will delete all data in
              {{ droppedColumns }} {{ droppedColumns === 1 ? 'column' : 'columns' }}.</span
            >
            <span v-else-if="metadataChanged && (preview.count || !previewOpen)"
              >Virtual relations will be saved to the datasource.</span
            >
            <span v-else-if="!name && !previewOpen" class="opacity-70"
              >Enter a table name to continue.</span
            >
            <span v-else-if="isEdit && !preview.count && !previewOpen" class="opacity-60"
              >No pending changes</span
            >
          </template>
        </div>
        <Button
          label="Cancel"
          severity="secondary"
          text
          size="small"
          :disabled="isSaving"
          @click="close"
        />
        <Button
          :label="isEdit ? 'Apply changes' : 'Create table'"
          :icon="isEdit ? 'ti ti-check' : 'ti ti-table-plus'"
          size="small"
          :loading="isSaving"
          :disabled="!canSubmit"
          @click="applySchema"
        />
      </div>
    </template>
  </Dialog>
</template>

<style scoped>
:global(.p-dialog.schema-dialog:not(.p-dialog-maximized)) {
  width: min(72rem, calc(100vw - 2rem));
  height: min(43rem, calc(100dvh - 2rem));
  max-height: calc(100dvh - 2rem);
}
.table-name {
  width: min(25rem, 43vw);
}
.section-select {
  display: none;
}
.sql-code {
  max-height: min(10rem, 23dvh);
  padding: 0.8rem 1.25rem;
  background: transparent;
}
.problem {
  color: light-dark(#ae3c19, #ffae83);
  overflow-wrap: anywhere;
  max-height: 4rem;
  overflow: auto;
}
:global(.dark .schema-dialog) {
  color-scheme: dark;
}
@media (max-width: 1010px) {
  .schema-body {
    flex-direction: column;
  }
  .schema-nav {
    display: none;
  }
  .section-select {
    display: inline-flex;
    min-width: 8rem;
  }
}
@media (max-width: 650px) {
  :global(.schema-dialog.p-dialog:not(.p-dialog-maximized)) {
    width: calc(100vw - 1rem);
    height: calc(100dvh - 1rem);
    max-height: calc(100dvh - 1rem);
  }
  :global(.schema-dialog .schema-header) {
    align-items: start;
    padding: 0.875rem 1rem;
  }
  :global(.schema-dialog .p-dialog-footer) {
    padding: 0.65rem;
  }
  .schema-heading {
    flex-direction: column;
    align-items: stretch;
  }
  .table-name {
    width: calc(100vw - 3.25rem);
  }
  .statement-count {
    display: none;
  }
  .schema-footer {
    flex-wrap: wrap;
    justify-content: flex-end;
  }
  .schema-footer > :first-child {
    margin-right: auto;
  }
  .status {
    order: -1;
    flex-basis: 100%;
  }
  .status:empty {
    display: none;
  }
  .sql-code {
    max-height: 16dvh;
  }
}
@media (max-height: 520px) {
  .schema-body {
    overflow-y: auto;
  }
  .schema-body > div {
    min-height: 20rem;
  }
}
</style>
