<script setup lang="ts">
import HighlightedCode from '@/components/agent/HighlightedCode.vue'
import { ref, computed, inject, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import type { SQLTableColumn, SQLTableRowDraft } from '@/types/sql'
import { relationKey } from '@/datasources/shared-sql/relation-context'
import { displayRow, sensitive } from '@/services/preferences'
import { display } from '@/components/analysis/result-data'
import { columnRelations, languages, relationError, type ColumnSetting } from './column-settings'
import ColumnRelationEditor from './ColumnRelationEditor.vue'

const props = defineProps<{
  columns: SQLTableColumn[]
  order: string[]
  rows: SQLTableRowDraft[]
  persistent: boolean
  initialField?: string
}>()
const context = inject(relationKey, null)
const emit = defineEmits<{ close: [] }>()
const layout = defineModel<{
  order: string[]
  hidden: string[]
  frozen: string[]
  widths: Record<string, number>
}>({ required: true })
const settings = defineModel<ColumnSetting[]>('settings', { required: true })
const draft = ref({ ...layout.value, order: props.order.slice() })
const choices = ref<ColumnSetting[]>(
  props.columns.map(({ field }) => {
    const saved = settings.value.find((s) => s.field === field)
    return {
      field,
      language: saved?.language,
      additional: saved?.additional?.map((l) => ({ ...l })) ?? [],
      relation: saved?.relation && { ...saved.relation },
    }
  }),
)
const selected = ref(props.initialField ?? draft.value.order[0])
const search = ref('')
const names = computed(() =>
  draft.value.order.filter((f) => f.toLowerCase().includes(search.value.toLowerCase())),
)
const byField = computed(() => new Map(choices.value.map((c) => [c.field, c])))
const choice = computed(() => byField.value.get(selected.value))
const columnType = computed(() => props.columns.find((c) => c.field === selected.value)?.type)
const relations = computed(() =>
  context?.value.links.filter((l) => l.columns.includes(selected.value)),
)
const sampleRow = ref(0)
watch(
  selected,
  (field) => {
    sampleRow.value = sensitive(field)
      ? 0
      : Math.max(
          0,
          props.rows.findIndex(
            (r) => r.state !== 'deleted' && r.values[field] != null && r.values[field] !== '',
          ),
        )
  },
  { immediate: true },
)
const sample = computed(() => {
  if (sensitive(selected.value)) return
  const row = props.rows[sampleRow.value]
  return row && row.state !== 'deleted' ? displayRow(row.values) : undefined
})
const code = computed(() =>
  sample.value ? display(sample.value[selected.value]).slice(0, 350) : '',
)
const visibleCount = computed(
  () => draft.value.order.filter((f) => !draft.value.hidden.includes(f)).length,
)
function shift(field: string, by: number) {
  const fields = draft.value.order
  const i = fields.indexOf(field)
  fields.splice(i, 1)
  fields.splice(i + by, 0, field)
}
function toggle(field: string, key: 'frozen' | 'hidden') {
  const arr = draft.value[key]
  draft.value[key] = arr.includes(field) ? arr.filter((f) => f !== field) : [...arr, field]
}
function reset() {
  draft.value = { order: props.columns.map((c) => c.field), hidden: [], frozen: [], widths: {} }
}
function save() {
  const invalid = choices.value.find((c) =>
    columnRelations(c).some((l) => relationError(l, draft.value.order)),
  )
  if (invalid) {
    search.value = ''
    selected.value = invalid.field
    return
  }
  layout.value = draft.value
  settings.value = choices.value
    .map((c) => {
      const [relation, ...additional] = columnRelations(c)
      return { ...c, relation, additional }
    })
    .filter((c) => c.language || c.relation)
  emit('close')
}
</script>
<template>
  <Dialog
    header="Manage columns"
    modal
    :visible="true"
    @update:visible="emit('close')"
    class="w-[53rem] max-w-[95vw]"
  >
    <div class="grid md:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] gap-5 text-xs">
      <section class="flex flex-col min-w-0 gap-2">
        <InputText
          size="small"
          v-model="search"
          placeholder="Find column"
          aria-label="Find column"
          class="w-full"
        />
        <div class="overflow-auto max-h-[25vh] md:max-h-[49vh] md:min-h-[18rem]">
          <div
            v-for="field in names"
            :key="field"
            class="column-row flex items-center gap-1 py-1 px-2 rounded-md"
            :class="{ active: selected === field }"
          >
            <input
              type="checkbox"
              class="accent-primary-500"
              :aria-label="'Show ' + field"
              :checked="!draft.hidden.includes(field)"
              :disabled="!draft.hidden.includes(field) && visibleCount === 1"
              @change="toggle(field, 'hidden')"
            />
            <button
              type="button"
              class="min-w-0 flex-1 py-1 flex items-center gap-1.5 pl-1"
              :aria-pressed="selected === field"
              :aria-label="'Configure ' + field"
              :title="field"
              @click="selected = field"
            >
              <span class="mono truncate" :class="{ 'opacity-50': draft.hidden.includes(field) }">{{
                field
              }}</span>
              <i v-if="byField.get(field)?.relation" class="ti ti-link text-primary-500" />
              <span v-if="byField.get(field)?.language" class="text-[10px] opacity-65">{{
                languages[byField.get(field)!.language!]
              }}</span>
            </button>
            <button
              :aria-label="'Freeze ' + field"
              title="Freeze column"
              class="control ti"
              :class="draft.frozen.includes(field) ? 'ti-pin-filled text-primary-500' : 'ti-pin'"
              :aria-pressed="draft.frozen.includes(field)"
              @click="toggle(field, 'frozen')"
            />
            <button
              :disabled="draft.order[0] === field"
              aria-label="Move up"
              title="Move up"
              class="control ti ti-arrow-up"
              @click="shift(field, -1)"
            />
            <button
              :disabled="draft.order.at(-1) === field"
              aria-label="Move down"
              title="Move down"
              class="control ti ti-arrow-down"
              @click="shift(field, 1)"
            />
          </div>
          <p v-if="!names.length" class="py-4 text-center opacity-60">No matching columns</p>
        </div>
      </section>
      <section v-if="choice" class="min-w-0 md:border-l app-border md:pl-5 flex flex-col gap-4">
        <header class="flex items-center gap-2">
          <strong class="mono text-sm truncate" :title="selected">{{ selected }}</strong>
          <span class="opacity-60 mono truncate">{{ columnType }}</span>
          <div
            v-if="rows.length > 1 && !sensitive(selected)"
            class="flex items-center shrink-0 ml-auto"
            title="Preview another row"
          >
            <button
              type="button"
              class="ti ti-chevron-left control"
              aria-label="Previous preview row"
              :disabled="sampleRow <= 0"
              @click="sampleRow--"
            />
            <span class="opacity-65 tabular-nums">Row {{ sampleRow + 1 }}</span>
            <button
              type="button"
              class="ti ti-chevron-right control"
              aria-label="Next preview row"
              :disabled="sampleRow >= rows.length - 1"
              @click="sampleRow++"
            />
          </div>
        </header>
        <div class="flex flex-col gap-2.5">
          <label for="column-language" class="font-semibold"
            ><i class="ti ti-code mr-1" /> Syntax highlighting</label
          >
          <select
            id="column-language"
            v-model="choice.language"
            class="border app-border app-bg rounded-md p-2 w-full"
            aria-label="Syntax highlighting"
          >
            <option :value="undefined">Plain text</option>
            <option v-for="(label, id) in languages" :key="id" :value="id">{{ label }}</option>
          </select>
          <HighlightedCode
            v-if="choice.language && code"
            :lang="choice.language"
            :code="code"
            class="!max-h-24 border app-border rounded-md"
          />
        </div>
        <div class="border-t app-border pt-4 flex flex-col gap-2.5">
          <div class="flex items-center justify-between">
            <strong><i class="ti ti-link mr-1" /> StarQuery relation</strong>
            <button
              v-if="choice.relation"
              class="opacity-65 hover:opacity-100"
              @click="choice.relation = undefined"
            >
              Remove
            </button>
          </div>
          <ColumnRelationEditor
            :key="selected"
            v-model="choice.relation"
            :column="selected"
            :columns="draft.order"
            :sample="sample"
          />
          <div
            v-for="(link, i) in choice.additional"
            :key="selected + '-' + i"
            class="border-t app-border pt-2 space-y-2"
          >
            <button class="float-right opacity-65" @click="choice.additional?.splice(i, 1)">
              Remove
            </button>
            <strong>Related resource {{ i + 2 }}</strong>
            <ColumnRelationEditor
              :model-value="link"
              :column="selected"
              :columns="draft.order"
              :sample="sample"
              @update:model-value="
                (v) => {
                  if (choice?.additional) {
                    if (v) choice.additional[i] = v
                    else choice.additional.splice(i, 1)
                  }
                }
              "
            />
          </div>
          <button
            v-if="choice.relation"
            class="text-primary-500 self-start"
            @click="choice.additional?.push({ ...choice.relation })"
          >
            + Add another relation
          </button>
          <p v-if="!choice.relation" class="opacity-65 leading-relaxed">
            Choose a datasource to open related records or files from each cell.
          </p>
          <p v-for="link in relations" :key="link.name" class="opacity-70 truncate">
            Existing link · {{ link.referencedTable }} ({{ link.referencedColumns.join(', ') }})
          </p>
        </div>
        <p v-if="sensitive(selected)" class="opacity-60">
          Masked column. Previews and links are hidden.
        </p>
      </section>
    </div>
    <template #footer>
      <div class="w-full flex items-center gap-2 flex-wrap">
        <Button size="small" text severity="secondary" label="Reset layout" @click="reset" />
        <span class="flex-1 text-center text-xs opacity-60">{{
          persistent ? 'Local to this table' : 'For this result only'
        }}</span>
        <Button size="small" severity="secondary" text label="Cancel" @click="emit('close')" />
        <Button size="small" label="Apply" @click="save" />
      </div>
    </template>
  </Dialog>
</template>
<style scoped>
.column-row:hover,
.control:not(:disabled):hover {
  background: rgb(125 125 135/0.09);
}
.column-row.active {
  background: color-mix(in srgb, var(--p-primary-color) 12%, transparent);
}
.column-row.active button[aria-pressed='true'] {
  color: var(--p-primary-color);
}
.control {
  height: 1.55rem;
  width: 1.55rem;
  border-radius: 4px;
  font-size: 0.92rem;
  opacity: 0.7;
}
.control:disabled {
  opacity: 0.25;
}
.control:not(:disabled):hover,
.control[aria-pressed='true'] {
  opacity: 1;
}
button:not(:disabled) {
  cursor: pointer;
}
</style>
