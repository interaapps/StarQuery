<script setup lang="ts">
import { computed, ref } from 'vue'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import Select from 'primevue/select'
import { sensitive } from '@/services/preferences'
import {
  detectPasteFormat,
  parseSpreadsheet,
  pasteFormats,
  type PasteFormat,
} from '@/services/data-export'
import type { SQLTableColumn } from '@/types/sql'
const props = defineProps<{ columns: SQLTableColumn[]; existing: Record<string, unknown>[] }>()
const emit = defineEmits<{ insert: [values: Record<string, unknown>[]] }>()
const open = ref(false),
  header = ref(false),
  error = ref('')
const file = ref<HTMLInputElement>()
const source = ref('')
const format = ref<PasteFormat>('TSV')
const content = ref('')
const skipDuplicates = ref(false)
const cells = ref<(string | null | undefined)[][]>([]),
  mapping = ref<string[]>([])
const editable = computed(() => props.columns.filter((c) => !c.readOnly && !sensitive(c.field)))
const options = computed(() => [
  { label: 'Skip', value: '' },
  ...editable.value.map((c) => ({ label: c.name, value: c.field })),
])
const records = computed(() => cells.value.slice(header.value ? 1 : 0))
async function loadFile() {
  const input = file.value,
    selected = input?.files?.[0]
  if (!input || !selected) return
  input.value = ''
  try {
    if (selected.size > 5000000) throw new Error('Choose a file up to 5 MB.')
    preview((await selected.text()).replace(/^\uFEFF/, ''), selected.name)
  } catch (e) {
    open.value = true
    cells.value = []
    error.value = (e as Error).message
  }
}
function preview(text: string, name = '') {
  source.value = name
  content.value = text.replace(/^\uFEFF/, '')
  parseContent(detectPasteFormat(content.value, name))
}
function parseContent(selected: PasteFormat) {
  format.value = selected
  const text = content.value
  const json = selected === 'JSON'
  skipDuplicates.value = false
  error.value = ''
  cells.value = []
  open.value = true
  try {
    if (text.length > 5_000_000) throw new Error('Paste up to 5 MB at a time.')
    if (json) {
      const data = JSON.parse(text, (_key, value) => {
        if (typeof value === 'number' && Number.isInteger(value) && !Number.isSafeInteger(value))
          throw new Error('Use quoted strings for large integer IDs to preserve precision.')
        return value
      })
      const arr = Array.isArray(data) ? data : [data]
      if (
        !arr.length ||
        arr.length > 10000 ||
        arr.some((r) => !r || typeof r !== 'object' || Array.isArray(r))
      )
        throw new Error('Expected a JSON object or an array of 1–10,000 objects.')
      const fields = [...new Set(arr.flatMap((r) => Object.keys(r)))]
      if (!fields.length || fields.length > 500 || fields.length * arr.length > 500000)
        throw new Error('Too many fields or empty objects.')
      cells.value = [
        fields,
        ...arr.map((r) =>
          fields.map((k) =>
            !Object.prototype.hasOwnProperty.call(r, k)
              ? undefined
              : r[k] === null
                ? null
                : typeof r[k] === 'object'
                  ? JSON.stringify(r[k])
                  : String(r[k]),
          ),
        ),
      ]
    } else
      cells.value = parseSpreadsheet(
        text,
        selected === 'TSV' ? '\t' : selected === 'CSV (semicolon)' ? ';' : ',',
      )
    const first = cells.value[0]
    const named = first.map(
      (v) =>
        editable.value.find((c) => c.field.toLowerCase() === (v ?? '').trim().toLowerCase())?.field,
    )
    header.value = json || (source.value ? named.some(Boolean) : named.every(Boolean))
    const targets = editable.value.filter(
      (c) => !c.autoIncrement || first.length === editable.value.length,
    )
    mapping.value = first.map((_, i) =>
      header.value ? (named[i] ?? '') : (targets[i]?.field ?? ''),
    )
  } catch (e) {
    error.value = (e as Error).message
  }
}
function insert() {
  const used = mapping.value.filter(Boolean)
  if (!used.length || new Set(used).size !== used.length) {
    error.value = 'Assign a different destination to each column.'
    return
  }
  try {
    const rows = records.value.map((row, index) =>
      Object.fromEntries(
        row.flatMap((v, i) => {
          const field = mapping.value[i]
          if (!field || v === undefined) return []
          if (v === null) return [[field, null]]
          const column = editable.value.find((c) => c.field === field)!
          const type = column.type ?? ''
          let value: unknown = v
          const invalid = () =>
            new Error('Invalid ' + type + ' in row ' + (index + 1) + ', ' + field)
          if (v === '' && column.nullable && format.value !== 'JSON') value = null
          else if (/bool|tinyint\(1\)/i.test(type)) {
            if (!/^(true|false|1|0|yes|no)$/i.test(v)) throw invalid()
            value = /^(true|1|yes)$/i.test(v)
          } else if (/^(bigint|smallint|tinyint|integer|int\b|int[248])/i.test(type)) {
            if (!/^[+-]?\d+$/.test(v)) throw invalid()
            if (Number.isSafeInteger(Number(v))) value = Number(v)
          } else if (/^(decimal|float|double|numeric|real)/i.test(type)) {
            if (!v.trim() || !Number.isFinite(Number(v))) throw invalid()
          }
          return [[field, value]]
        }),
      ),
    )
    const keys = props.columns.filter((c) => c.primaryKey).map((c) => c.field)
    function key(row: Record<string, unknown>) {
      return keys.length && keys.every((k) => row[k] != null)
        ? JSON.stringify(keys.map((k) => String(row[k])))
        : null
    }
    const seen = new Set(props.existing.map(key))
    const accepted = rows.filter((row) => {
      const id = key(row)
      if (!id) return true
      if (seen.has(id)) {
        if (skipDuplicates.value) return false
        throw new Error('Duplicate primary key in the import or on the current page.')
      }
      seen.add(id)
      return true
    })
    if (!accepted.length) throw new Error('No new rows to add.')
    emit('insert', accepted)
    open.value = false
  } catch (e) {
    error.value = (e as Error).message
  }
}
defineExpose({ preview, choose: () => file.value?.click() })
</script>
<template>
  <input hidden ref="file" type="file" accept=".csv,.tsv,.json" @change="loadFile" />
  <Dialog
    modal
    :header="source ? 'Import · ' + source : 'Smart Clipboard'"
    @after-hide="content = ''"
    v-model:visible="open"
    class="max-w-[92vw] w-[48rem]"
  >
    <div class="flex items-center gap-2 text-sm mb-3">
      Format
      <Select
        size="small"
        aria-label="Input format"
        :model-value="format"
        :options="[...pasteFormats]"
        @update:model-value="parseContent"
      />
    </div>
    <div v-if="cells.length" class="text-sm space-y-3">
      <label class="flex items-center gap-2"
        ><input type="checkbox" v-model="header" :disabled="format === 'JSON'" /> First row contains
        headers</label
      >
      <label v-if="columns.some((c) => c.primaryKey)" class="flex items-center gap-2"
        ><input type="checkbox" v-model="skipDuplicates" /> Skip duplicate keys in file and loaded
        page</label
      >
      <div class="overflow-auto border rounded app-border">
        <table class="text-xs w-full">
          <thead>
            <tr>
              <th v-for="(_, i) in mapping" :key="i" class="p-2 text-left">
                <Select
                  v-model="mapping[i]"
                  size="small"
                  :options="options"
                  option-label="label"
                  option-value="value"
                  class="min-w-40 w-full"
                />
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, i) in records.slice(0, 6)" :key="i" class="border-t app-border">
              <td v-for="(v, j) in row" :key="j" class="mono max-w-48 truncate p-2">
                {{ v === null ? 'NULL' : v }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="text-xs opacity-70">
        Preview of {{ records.length }} new rows. Skipped columns are omitted. Review changes in the
        grid before saving.
      </p>
    </div>
    <p v-if="error" class="text-sm text-red-500 mt-2">{{ error }}</p>
    <template #footer
      ><Button size="small" text severity="secondary" label="Cancel" @click="open = false" /><Button
        size="small"
        :disabled="!records.length || records.length > 10000"
        :label="records.length === 1 ? 'Add 1 row' : 'Add ' + records.length + ' rows'"
        @click="insert"
    /></template>
  </Dialog>
</template>
