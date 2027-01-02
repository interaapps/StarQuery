<script setup lang="ts">
import EndpointSelect from '@/datasources/http/EndpointSelect.vue'
import { httpInputs, isRead, type HttpConfig } from '../../../../types/http.mts'
import { computed, ref, watch } from 'vue'
import Select from 'primevue/select'
import InputText from 'primevue/inputtext'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { sensitive } from '@/services/preferences'
import { getErrorMessage } from '@/services/error-message'
import type { SQLTableDetails } from '@/types/sql'
import { useColumnRelations } from './use-column-relations'
import {
  jsonFields,
  objectTemplate,
  relationError,
  relationKind,
  resolveRelation,
  valueToken,
  type ColumnRelation,
} from './column-settings'

const props = defineProps<{
  column: string
  columns?: string[]
  sample?: Record<string, unknown>
}>()
const link = defineModel<ColumnRelation>()
const workspace = useWorkspaceStore()
const { sources, findSource } = useColumnRelations()
const source = computed(() => link.value && findSource(link.value))
const kind = computed(() => source.value && relationKind(source.value.type))
const http = computed(() =>
  source.value?.type === 'http' ? (source.value.config as HttpConfig) : undefined,
)
const endpoints = computed(() => http.value?.endpoints.filter((e) => isRead(e.method)) ?? [])
const inputs = computed(() => {
  const ep = endpoints.value.find((e) => e.id === link.value?.target)
  return ep && http.value ? httpInputs(http.value, ep).map((v) => v.name) : []
})
const tables = ref<string[]>([])
const fields = ref<string[]>([])
const error = ref('')
const loadingTables = ref(false)
const loadingFields = ref(false)
const issue = computed(() => link.value && relationError(link.value, props.columns))
const preview = computed(
  () =>
    link.value &&
    props.sample &&
    !issue.value &&
    resolveRelation(link.value, props.column, props.sample, sensitive),
)
const tokenInput = ref<HTMLInputElement>()
const paths = computed(() => jsonFields(props.sample?.[props.column], sensitive))
const suggested = computed(() => objectTemplate(paths.value))
const templated = computed(() => kind.value === 'object' || kind.value === 'key')
function jsonToken(path: string) {
  return '{{' + path + '}}'
}
function chooseField(path: string) {
  if (!link.value) return
  if (!templated.value) {
    link.value.valuePath = path
    return
  }
  const token = jsonToken(path)
  if (link.value.target.includes(valueToken))
    link.value.target = link.value.target.replace(valueToken, () => token)
  else insertToken(token)
}
function selectToken(event: Event) {
  const select = event.target as HTMLSelectElement
  insertToken(select.value)
  select.value = ''
}
function toggleJson() {
  const current = link.value
  if (!current) return
  current.valuePath = current.valuePath === undefined ? (paths.value[0] ?? '') : undefined
}

function choose(event: Event) {
  const id = (event.target as HTMLSelectElement).value
  const s = sources.value.find((s) => s.id === id)
  if (!s) {
    link.value = undefined
    return
  }
  const type = relationKind(s.type)
  let target = ''
  if (type === 'key') target = valueToken
  if (type === 'object') {
    const bucket = String(s.config.bucket ?? '').trim()
    const raw = props.sample?.[props.column]
    const sample = typeof raw === 'string' ? raw.replace(/^\/+/, '') : ''
    const path = paths.value.find((p) => ['value.path', 'value.key', 'value.objectKey'].includes(p))
    const token = path ? jsonToken(path) : valueToken
    target =
      suggested.value ??
      (bucket && !sample.startsWith(bucket + '/') && !/^s3:\/\//i.test(sample)
        ? bucket + '/' + token
        : token)
  }
  if (s.type === 'mongodb' && s.config.database) target = s.config.database + '/'
  if (s.type === 'elasticsearch' && s.config.index) target = String(s.config.index)
  link.value = {
    sourceId: id,
    sourceType: s.type,
    target,
    field: type === 'search' ? '_id' : undefined,
  }
}

function insertToken(token: string) {
  const input = tokenInput.value
  if (input && link.value && token) {
    input.setRangeText(token, input.selectionStart ?? 0, input.selectionEnd ?? 0, 'end')
    link.value.target = input.value
    input.focus()
  }
}
watch(
  source,
  async (s, _, cleanup) => {
    tables.value = []
    loadingTables.value = false
    error.value = ''
    if (!s || kind.value !== 'sql') return
    loadingTables.value = true
    const controller = new AbortController()
    const { signal } = controller
    cleanup(() => controller.abort())
    try {
      const client = await workspace.getClient()
      const result = await client.get<{ name: string }[]>(
        '/api/projects/' + s.projectId + '/sources/' + s.id + '/tables',
        { signal },
      )
      if (!signal.aborted) tables.value = result.data.map((t) => t.name)
    } catch (e) {
      if (!signal.aborted) error.value = getErrorMessage(e, 'Could not load tables')
    } finally {
      if (!signal.aborted) loadingTables.value = false
    }
  },
  { immediate: true },
)
const table = computed(() => (kind.value === 'sql' ? link.value?.target : undefined))
watch(
  [source, table],
  async ([s, t], _, cleanup) => {
    fields.value = []
    loadingFields.value = false
    error.value = ''
    if (!s || !t) return
    loadingFields.value = true
    const controller = new AbortController()
    const { signal } = controller
    cleanup(() => controller.abort())
    try {
      const client = await workspace.getClient()
      const { data } = await client.get<SQLTableDetails>(
        '/api/projects/' + s.projectId + '/sources/' + s.id + '/tables/' + encodeURIComponent(t),
        { signal },
      )
      if (signal.aborted || !link.value) return
      fields.value = data.columns.map((c) => c.name)
      if (!link.value.field)
        link.value.field = fields.value.includes(props.column)
          ? props.column
          : (data.primaryKeys[0] ?? fields.value[0])
      else if (!fields.value.includes(link.value.field))
        error.value = 'The linked column is no longer available.'
    } catch (e) {
      if (!signal.aborted) error.value = getErrorMessage(e, 'Could not load columns')
    } finally {
      if (!signal.aborted) loadingFields.value = false
    }
  },
  { immediate: true },
)
function selectTable(name: string) {
  if (link.value) link.value = { ...link.value, target: name, field: undefined }
}
</script>

<template>
  <div class="flex flex-col gap-2.5 min-w-0 text-xs">
    <select
      class="w-full border app-border app-bg rounded-md px-2 py-2"
      :aria-label="columns ? 'Relation datasource' : 'Lookup datasource'"
      :value="link?.sourceId || ''"
      @change="choose"
    >
      <option value="">{{ columns ? 'No relation' : 'Choose datasource' }}</option>
      <option v-if="link && !source" :value="link.sourceId" disabled>Unavailable datasource</option>
      <option v-for="s in sources" :key="s.id" :value="s.id">
        {{ s.name }} · {{ s.type.toUpperCase() }}
      </option>
    </select>
    <p v-if="link && !source" class="text-amber-600">
      This datasource is unavailable. Choose another or remove the relation.
    </p>
    <template v-if="source && link">
      <template v-if="!templated">
        <label class="flex items-center gap-2"
          ><input
            type="checkbox"
            class="accent-primary-500"
            :checked="link.valuePath !== undefined"
            @change="toggleJson"
          />
          Use a JSON field as lookup value</label
        >
        <input
          v-if="link.valuePath !== undefined"
          v-model="link.valuePath"
          aria-label="JSON lookup field"
          placeholder="value.customer.id"
          class="mono rounded-md border app-border app-bg p-2 w-full"
          spellcheck="false"
        />
      </template>
      <template v-if="kind === 'sql'">
        <Select
          size="small"
          filter
          :model-value="link.target || undefined"
          @update:model-value="selectTable"
          :loading="loadingTables"
          :options="tables"
          aria-label="Lookup table"
          placeholder="Table"
        />
        <Select
          size="small"
          filter
          v-model="link.field"
          :loading="loadingFields"
          :options="fields"
          aria-label="Lookup column"
          placeholder="Column"
          :disabled="!table"
          @change="error = ''"
        />
      </template>
      <template v-else-if="kind === 'http'">
        <EndpointSelect
          filter
          :model-value="link.target || undefined"
          @update:model-value="selectTable"
          :endpoints="endpoints"
          placeholder="Endpoint"
        />
        <Select
          size="small"
          filter
          v-model="link.field"
          :options="inputs"
          aria-label="HTTP variable"
          placeholder="Variable"
        />
        <small>Opens the request with this value filled in. Choose Send to execute it.</small>
      </template>
      <template v-else-if="templated">
        <div class="flex items-center justify-between">
          <label for="relation-template">{{
            kind === 'object' ? 'Object path' : 'Key template'
          }}</label>
          <select
            class="app-bg text-primary-500 max-w-[50%] cursor-pointer"
            aria-label="Insert placeholder"
            @change="selectToken"
          >
            <option value="">+ Insert value</option>
            <option :value="valueToken">Cell value</option>
            <optgroup v-if="paths.length" label="JSON fields">
              <option v-for="path in paths" :key="path" :value="jsonToken(path)">{{ path }}</option>
            </optgroup>
            <option
              v-for="name in columns?.filter(
                (c) => c !== column && !sensitive(c) && !/[{}]/.test(c),
              )"
              :key="name"
              :value="'{{row.' + name + '}}'"
            >
              {{ name }}
            </option>
          </select>
        </div>
        <input
          ref="tokenInput"
          v-model="link.target"
          id="relation-template"
          class="mono rounded-md border app-border app-bg p-2 w-full"
          :placeholder="kind === 'key' ? 'user:' + valueToken : 'bucket/images/' + valueToken"
          spellcheck="false"
        />
        <p v-if="!paths.length" class="opacity-65 leading-relaxed">
          <code>{{ valueToken }}</code> uses this cell. Use
          <code>{{ jsonToken('value.path') }}</code> for a JSON field.
          <template v-if="kind === 'object'">
            Use <code>bucket/{{ valueToken }}</code> for keys or just
            <code>{{ valueToken }}</code> for full paths including <code>s3://</code>.</template
          >
        </p>
      </template>
      <template v-else>
        <InputText
          size="small"
          v-model="link.target"
          :placeholder="
            source.type === 'mongodb'
              ? 'database/collection'
              : kind === 'document'
                ? 'Table'
                : 'Index'
          "
          aria-label="Lookup target"
        />
        <InputText
          v-if="kind === 'search'"
          size="small"
          v-model.trim="link.field"
          placeholder="Field"
          aria-label="Lookup field"
        />
        <label v-if="source.type === 'mongodb'" class="flex items-center gap-2"
          ><input type="checkbox" v-model="link.objectId" /> Use ObjectId</label
        >
      </template>
      <div v-if="paths.length" class="flex flex-col gap-1.5">
        <div class="flex justify-between gap-2">
          <span class="opacity-70">JSON fields</span>
          <button
            type="button"
            class="text-primary-500 cursor-pointer"
            v-if="kind === 'object' && suggested && link.target !== suggested"
            @click="link.target = suggested"
          >
            Use bucket &amp; path
          </button>
        </div>
        <div class="flex flex-wrap gap-1 overflow-auto max-h-16">
          <button
            v-for="path in paths"
            :key="path"
            type="button"
            :title="path"
            :aria-label="'Use ' + path"
            :aria-pressed="
              templated ? link.target.includes(jsonToken(path)) : link.valuePath === path
            "
            class="mono border app-border rounded px-1.5 py-0.5 truncate max-w-full cursor-pointer hover:bg-neutral-500/10 aria-pressed:text-primary-500 aria-pressed:border-primary-500/40 aria-pressed:bg-primary-500/5"
            @click="chooseField(path)"
          >
            {{ path.replace(/^value\.?/, '') }}
          </button>
        </div>
      </div>
      <p v-if="loadingTables || loadingFields" class="opacity-60">
        {{ loadingTables ? 'Loading tables…' : 'Loading columns…' }}
      </p>
      <p v-else-if="error || issue" class="text-amber-600 dark:text-amber-400">
        {{ error || issue }}
      </p>
      <div
        v-else-if="preview"
        class="flex items-start gap-2 text-primary-600 dark:text-primary-400"
      >
        <i class="ti ti-corner-down-right mt-0.5" /><span
          class="mono break-all max-h-14 overflow-auto"
          >{{ preview.label }}</span
        >
      </div>
      <p v-else-if="sample" class="opacity-65">
        <template v-if="link.valuePath !== undefined || /\{\{value(?:\.|\[)/.test(link.target)"
          >Check the JSON and field names. Missing, null or masked values skip this link.</template
        >
        <template v-else
          >No usable link for this row.
          {{ kind === 'object' ? 'Check the bucket and object key.' : '' }}</template
        >
      </p>
    </template>
  </div>
</template>
