<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import { createBackendClient } from '@/services/backend-api'
import { getErrorMessage } from '@/services/error-message'
import type { DataSourceBrowserTabData } from '@/types/datasources'
import JsonTree from '@/components/analysis/JsonTree.vue'
const props = defineProps<{ data: DataSourceBrowserTabData; index: string; body: string }>()
const emit = defineEmits<{ apply: [value: string] }>()
const client = createBackendClient(props.data.serverUrl)
const url =
  '/api/projects/' +
  props.data.projectId +
  '/sources/' +
  props.data.sourceId +
  '/elasticsearch/search'
type Fields = Record<string, { type?: string; properties?: Fields; fields?: Fields }>
type Info = {
  mapping?: Record<string, { mappings: { properties?: Fields } }>
  aliases?: Record<string, { aliases: Record<string, unknown> }>
  health?: Record<string, unknown>
  shards?: Record<string, string>[]
}
const info = ref<Info>({})
const visible = ref(false),
  mode = ref('Query'),
  error = ref(''),
  busy = ref(false),
  search = ref('')
const fields = computed(() => {
  const values = new Map<string, string>()
  function add(properties: Fields = {}, prefix = '') {
    for (const [name, field] of Object.entries(properties)) {
      values.set(prefix + name, field.type ?? 'object')
      if (field.properties) add(field.properties, prefix + name + '.')
      if (field.fields) add(field.fields, prefix + name + '.')
    }
  }
  for (const entry of Object.values(info.value.mapping ?? {})) add(entry.mappings?.properties)
  return [...values].map(([name, type]) => ({ name, type }))
})
const aliases = computed(() =>
  Object.values(info.value.aliases ?? {}).flatMap((v) => Object.keys(v.aliases)),
)
const dates = computed(() =>
  fields.value.filter((f) => f.type.startsWith('date')).map((f) => f.name),
)
const field = ref(''),
  start = ref('now-24h'),
  end = ref('now')
const buckets = ref<{ key: number; doc_count: number }[]>([])
const peak = computed(() => Math.max(1, ...buckets.value.map((b) => b.doc_count)))
const clauses = ref<{ field: string; op: string; value: string }[]>([])
function addClause(name = '') {
  clauses.value.push({ field: name, op: 'match', value: '' })
  mode.value = 'Query'
}
function build(range = false) {
  const body = JSON.parse(props.body || '{}')
  if (!body || Array.isArray(body) || typeof body !== 'object')
    throw new Error('Expected a JSON request object')
  const filter = clauses.value.map((c) => {
    if (!c.field || (c.op !== 'exists' && !c.value)) throw new Error('Complete all filters first.')
    if (c.op === 'exists') return { exists: { field: c.field } }
    const type = fields.value.find((f) => f.name === c.field)?.type
    const v =
      type && /^(integer|short|long|float|double|byte)$/.test(type)
        ? Number(c.value)
        : type === 'boolean' && ['true', 'false'].includes(c.value)
          ? c.value === 'true'
          : c.value
    if (typeof v === 'number' && !Number.isFinite(v))
      throw new Error('Invalid number for ' + c.field)
    if (['gt', 'gte', 'lt', 'lte'].includes(c.op)) return { range: { [c.field]: { [c.op]: v } } }
    return { [c.op]: { [c.field]: v } }
  })
  if (range) {
    if (!field.value || !start.value || !end.value)
      throw new Error('Choose a date field and time range.')
    filter.push({ range: { [field.value]: { gte: start.value, lt: end.value } } })
  }
  if (filter.length) body.query = { bool: { must: body.query ? [body.query] : [], filter } }
  return body
}
function apply(range = false) {
  try {
    emit('apply', JSON.stringify(build(range), null, 2))
    visible.value = false
    clauses.value = []
  } catch (e) {
    error.value = (e as Error).message
  }
}
async function request(histogram = false) {
  busy.value = true
  error.value = ''
  try {
    if (histogram) {
      const body = build(true)
      const { data } = await client.post(url, {
        index: props.index,
        size: 0,
        body: {
          query: body.query,
          aggs: { timeline: { auto_date_histogram: { field: field.value, buckets: 50 } } },
        },
      })
      buckets.value = data.aggregations.timeline.buckets
    } else {
      const { data } = await client.post(url, { index: props.index, mode: 'inspect', body: {} })
      info.value = data
      field.value = dates.value.includes('@timestamp') ? '@timestamp' : (dates.value[0] ?? '')
    }
  } catch (e) {
    error.value = getErrorMessage(e, 'Could not inspect index')
  } finally {
    busy.value = false
  }
}
watch(visible, (v) => {
  if (v) void request()
})
watch(
  [start, end, field, clauses],
  () => {
    buckets.value = []
  },
  { deep: true },
)
function zoom(index: number) {
  const current = buckets.value[index]
  const next = buckets.value[index + 1]
  start.value = new Date(current.key).toISOString()
  if (next) end.value = new Date(next.key).toISOString()
}
</script>
<template>
  <Button
    label="Explore"
    size="small"
    text
    severity="secondary"
    icon="ti ti-adjustments"
    @click="visible = true"
  />
  <Dialog modal :header="index" class="w-[50rem] max-w-[94vw]" v-model:visible="visible">
    <div class="flex flex-wrap gap-2 pb-2 border-b app-border mb-4">
      <Button
        v-for="m in ['Query', 'Timeline', 'Mapping', 'Index health']"
        :key="m"
        size="small"
        :text="mode !== m"
        :severity="mode === m ? 'primary' : 'secondary'"
        :label="m"
        @click="mode = m"
      />
    </div>
    <div v-if="mode === 'Query'" class="space-y-3">
      <p class="text-xs opacity-70">
        Add filters to the existing query. Review the JSON in the editor before running.
      </p>
      <div v-for="(c, i) in clauses" :key="i" class="flex gap-2">
        <Select
          v-model="c.field"
          editable
          filter
          :options="fields.map((f) => f.name)"
          placeholder="Field"
          class="flex-1 min-w-0"
          size="small"
        />
        <Select
          v-model="c.op"
          :options="['match', 'term', 'prefix', 'exists', 'gt', 'gte', 'lt', 'lte']"
          size="small"
        />
        <InputText
          v-if="c.op !== 'exists'"
          v-model="c.value"
          placeholder="Value"
          class="flex-1 min-w-0"
          size="small"
        />
        <Button
          icon="ti ti-x"
          text
          severity="secondary"
          aria-label="Remove"
          @click="clauses.splice(i, 1)"
        />
      </div>
      <div class="flex justify-between">
        <Button
          text
          size="small"
          label="Add filter"
          icon="ti ti-plus"
          @click="addClause()"
        /><Button
          :disabled="!clauses.length"
          size="small"
          label="Apply to editor"
          @click="apply()"
        />
      </div>
    </div>
    <div v-if="mode === 'Timeline'" class="space-y-3">
      <div class="flex flex-wrap gap-2">
        <Select
          v-model="field"
          placeholder="Date field"
          :options="dates"
          editable
          size="small"
          class="flex-1 min-w-36"
        />
        <InputText v-model="start" aria-label="From" size="small" class="w-36" /><InputText
          v-model="end"
          aria-label="Until"
          size="small"
          class="w-36"
        /><Button size="small" :loading="busy" label="Load timeline" @click="request(true)" />
      </div>
      <div v-if="buckets.length" class="flex h-36 gap-0.5 items-end border-b app-border">
        <button
          v-for="(b, i) in buckets"
          :key="b.key"
          :style="{ height: Math.max(1, (b.doc_count / peak) * 100) + '%' }"
          class="flex-1 bg-primary-500/70 hover:bg-primary-500"
          :title="new Date(b.key).toLocaleString() + ' · ' + b.doc_count + ' documents'"
          @click="zoom(i)"
        />
      </div>
      <div class="flex justify-between items-center">
        <span class="text-xs opacity-65">{{
          buckets.length
            ? buckets.reduce((n, b) => n + b.doc_count, 0) +
              ' documents · click a bar to narrow the range'
            : 'Use ISO dates or date math such as now-7d.'
        }}</span>
        <Button size="small" label="Apply time filter" :disabled="!field" @click="apply(true)" />
      </div>
    </div>
    <div v-if="mode === 'Mapping'" class="space-y-2">
      <InputText size="small" class="w-full" v-model="search" placeholder="Find a field or type" />
      <div class="max-h-[50vh] overflow-auto">
        <p v-if="!fields.length" class="text-sm opacity-60">No accessible field mappings</p>
        <button
          v-for="f in fields.filter((f) =>
            (f.name + ' ' + f.type).toLowerCase().includes(search.toLowerCase()),
          )"
          :key="f.name"
          class="flex gap-4 w-full items-center py-2 text-xs mono border-b app-border hover:text-primary-500"
          @click="addClause(f.name)"
        >
          <span class="truncate">{{ f.name }}</span
          ><span class="ml-auto opacity-70">{{ f.type }}</span
          ><i class="ti ti-plus" />
        </button>
      </div>
    </div>
    <div v-if="mode === 'Index health'" class="space-y-3 text-xs">
      <div>Aliases · {{ info.aliases ? aliases.join(', ') || 'None' : 'Unavailable' }}</div>
      <div>Health · {{ info.health?.status ?? 'Unavailable' }}</div>
      <div v-if="info.health" class="mono"><JsonTree :value="info.health" :depth="2" /></div>
      <table v-if="info.shards" class="w-full text-left">
        <thead>
          <tr>
            <th v-for="key in ['Shard', 'Role', 'State', 'Docs', 'Store', 'Node']" :key="key">
              {{ key }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(s, i) in info.shards" :key="i" class="border-b app-border">
            <td
              class="py-2"
              v-for="k in ['shard', 'prirep', 'state', 'docs', 'store', 'node']"
              :key="k"
            >
              {{ s[k] }}
            </td>
          </tr>
        </tbody>
      </table>
      <p v-else>Shard details unavailable. Check cluster monitoring permissions.</p>
    </div>
    <p v-if="busy" class="text-xs opacity-60 mt-3">Loading…</p>
    <p v-if="error" class="text-sm text-red-500 mt-3">{{ error }}</p>
  </Dialog>
</template>
