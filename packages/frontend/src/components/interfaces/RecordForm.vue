<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { loadRelations } from '@/datasources/shared-sql/relations'
import { canAccess } from '@/services/workspace-actions'
import { tablePath, useRuntime } from './runtime'
import type { Widget } from './model'
import type { Row } from '../analysis/result-data'
import { getErrorMessage } from '@/services/error-message'
const props = defineProps<{ item: Widget; row?: Row; mode: 'insert' | 'update' | 'delete' }>()
const emit = defineEmits<{ done: [] }>()
const rt = useRuntime()
const columns = computed(() => rt.sets[props.item.id]?.meta ?? [])
const shown = computed(() =>
  columns.value.filter((c) =>
    props.mode === 'delete'
      ? c.primaryKey
      : (!props.item.fields.length || props.item.fields.includes(c.name)) &&
        !c.autoIncrement &&
        (!c.primaryKey || props.mode === 'insert'),
  ),
)
const lookups = ref<Record<string, { title: string; value: unknown }[]>>(Object.create(null))
const fetching = ref(false)
async function findLinks() {
  const s = rt.source(props.item)
  if (!s) return
  fetching.value = true
  try {
    const { links } = await loadRelations(rt.client, s, canAccess(s, true))
    const refs = links.filter(
      (r) =>
        r.table === props.item.table && r.columns.length === 1 && r.referencedColumns.length === 1,
    )
    if (!refs.length) throw new Error('No single-column relationships found.')
    for (const link of refs) {
      const { data } = await rt.client.get<{ rows: Row[] }>(
        rt.base(props.item) + tablePath(link.referencedTable) + '/rows',
        { params: { pageSize: 500 } },
      )
      const key = link.referencedColumns[0]
      const field = Object.keys(data.rows[0] ?? {}).find((c) =>
        /^(name|title|email|label|username)$/i.test(c),
      )
      lookups.value[link.columns[0]] = data.rows.map((r) => ({
        value: r[key],
        title: field ? String(r[field]) + ' · ' + String(r[key]) : String(r[key]),
      }))
    }
  } catch (e) {
    rt.notify(e)
  } finally {
    fetching.value = false
  }
}
const values = ref<Row>({}),
  error = ref('')
function reset() {
  values.value = Object.create(null)
  error.value = ''
}
watch(() => [props.item, props.row, props.mode], reset, { immediate: true })
const fieldValue = (name: string) =>
  Object.prototype.hasOwnProperty.call(values.value, name) ? values.value[name] : props.row?.[name]
function text(name: string) {
  const v = fieldValue(name)
  return v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
}
async function submit() {
  error.value = ''
  try {
    const changes = Object.fromEntries(
      shown.value
        .filter((c) => Object.prototype.hasOwnProperty.call(values.value, c.name))
        .map((c) => {
          let value = values.value[c.name]
          if (value !== null && /json/i.test(c.type || '')) value = JSON.parse(String(value))
          return [c.name, value]
        }),
    )
    if (props.mode !== 'delete' && !Object.keys(changes).length)
      throw new Error('Enter at least one value.')
    if (await rt.write(props.item, props.mode, props.row ?? {}, changes)) {
      reset()
      emit('done')
    }
  } catch (e) {
    error.value = getErrorMessage(e, 'Could not save this record.')
  }
}
</script>
<template>
  <form class="if-fields" @submit.prevent="submit">
    <strong>{{ rt.source(item)?.name }} / {{ item.table }}</strong>
    <p v-if="mode === 'delete'" class="text-red-500">Permanently delete this record?</p>
    <button
      v-if="mode !== 'delete'"
      type="button"
      class="if-btn"
      :disabled="fetching || rt.design.value"
      @click="findLinks"
    >
      Look up related records
    </button>
    <label v-for="c in shown" :key="c.name">
      {{ item.labels[c.name] || c.name }} <small>{{ c.type }}</small>
      <span class="flex items-center gap-1">
        <select
          v-if="lookups[c.name]?.length"
          :value="text(c.name)"
          @change="
            values[c.name] = lookups[c.name].find(
              (o) => String(o.value) === ($event.target as HTMLSelectElement).value,
            )?.value
          "
        >
          <option
            disabled
            :value="text(c.name)"
            v-if="!lookups[c.name].some((o) => String(o.value) === text(c.name))"
          >
            {{ text(c.name) || 'Select…' }}
          </option>
          <option
            v-for="opt in lookups[c.name]"
            :value="String(opt.value)"
            :key="String(opt.value)"
          >
            {{ opt.title }}
          </option>
        </select>
        <select
          v-else-if="c.enumValues?.length"
          :value="text(c.name)"
          :disabled="mode === 'delete'"
          @change="values[c.name] = ($event.target as HTMLSelectElement).value"
        >
          <option disabled value="">Select…</option>
          <option v-for="v in c.enumValues" :key="v">{{ v }}</option>
        </select>
        <select
          v-else-if="/bool/i.test(c.type || '')"
          :value="text(c.name)"
          :disabled="mode === 'delete'"
          @change="values[c.name] = ($event.target as HTMLSelectElement).value === 'true'"
        >
          <option disabled value="">Select…</option>
          <option>true</option>
          <option>false</option>
        </select>
        <input
          v-else
          :type="/^date$/i.test(c.type || '') ? 'date' : 'text'"
          :readonly="mode === 'delete'"
          :value="text(c.name)"
          :placeholder="fieldValue(c.name) === null ? 'NULL' : 'Default'"
          @input="values[c.name] = ($event.target as HTMLInputElement).value"
        />
        <button
          v-if="c.nullable && mode !== 'delete'"
          type="button"
          class="if-btn"
          @click.prevent="values[c.name] = null"
        >
          NULL
        </button>
      </span>
    </label>
    <p v-if="error" class="text-red-500">{{ error }}</p>
    <button
      class="if-btn"
      :class="mode === 'delete' ? 'if-danger' : 'if-primary'"
      :disabled="rt.busy.value || rt.design.value"
    >
      {{
        mode === 'insert' ? 'Create record' : mode === 'delete' ? 'Delete record' : 'Save changes'
      }}
    </button>
  </form>
</template>
