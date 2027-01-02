<script setup lang="ts">
import EndpointSelect from '@/datasources/http/EndpointSelect.vue'
import { blocks, canRepeat, isLocal, jsonBody, textBody } from '../../../../types/flow-blocks.mts'
import { httpInputs, isRead, requiredInputs, type HttpConfig } from '../../../../types/http.mts'
import { computed, ref, watch } from 'vue'
import { createBackendClient } from '@/services/backend-api'
import { sourceContext } from '@/services/workspace-actions'
import {
  tests,
  blockParameters,
  bindingFor,
  type Step,
  type Binding,
} from '../../../../types/workflows.mts'
import { useWorkflows } from './workspace'
import SqlBlock from './SqlBlock.vue'
const props = defineProps<{ previous: Step[] }>()
const step = defineModel<Step>({ required: true })
const flows = useWorkflows()
const sources = computed(() => flows.sources.filter((s) => flows.accepts(step.value.kind, s)))
const source = computed(() => sources.value.find((s) => s.id === step.value.source))
const http = computed(() =>
  source.value?.type === 'http' ? (source.value.config as HttpConfig) : undefined,
)
const endpoints = computed(
  () =>
    http.value?.endpoints.filter((ep) => isRead(ep.method) === (step.value.kind === 'httpRead')) ??
    [],
)
const endpoint = computed(() => endpoints.value.find((ep) => ep.id === step.value.query))
function pickEndpoint() {
  const ep = endpoint.value
  if (!ep || !http.value) return
  const required = requiredInputs(http.value, ep)
  step.value.payload = JSON.stringify(
    Object.fromEntries(required.map((n) => [n, '{{' + n + '}}'])),
    null,
    2,
  )
  step.value.bindings = {}
}
const tables = ref<string[]>([]),
  failed = ref(false)
watch(
  source,
  async (s, _, cleanup) => {
    tables.value = []
    failed.value = false
    const ctx = s && sourceContext(s)
    if (!ctx || step.value.kind !== 'table') return
    const ctrl = new AbortController()
    cleanup(() => ctrl.abort())
    try {
      const { data } = await createBackendClient(ctx.serverUrl).get<{ name: string }[]>(
        '/api/projects/' + ctx.projectId + '/sources/' + s!.id + '/tables',
        { signal: ctrl.signal },
      )
      if (!ctrl.signal.aborted) tables.value = data.map((t) => t.name)
    } catch {
      if (!ctrl.signal.aborted) failed.value = true
    }
  },
  { immediate: true },
)
const names = computed(() => blockParameters(step.value, source.value?.type ?? ''))
const bindings = computed(() =>
  names.value.map((name) => ({ name, value: bindingFor(step.value, name, props.previous) })),
)
const vars = computed(() => props.previous.filter((s) => s.kind === 'variable' && s.query))
const conditions = computed(() =>
  Object.entries(tests).filter(
    ([id]) => step.value.kind === 'branch' || !['rows', 'empty'].includes(id),
  ),
)
const label = computed(() => {
  const k = step.value.kind,
    group = blocks[k][2]
  if (group === 'MongoDB') return 'Database / collection'
  if (group === 'Redis') return 'Key'
  if (group === 'Convex') return 'Function path'
  if (group === 'Elasticsearch') return 'Index'
  if (k === 'variable') return 'Variable name'
  if (k === 'limit') return 'Number of rows (1–100)'
  if (k === 'select' || k === 'distinct') return 'Column names, comma-separated'
  if (isLocal(k)) return 'Column name'
  return 'Resource path'
})
function pick(name: string, option: string) {
  const b: Binding =
    option === 'input'
      ? { type: 'input', name }
      : option === 'constant'
        ? { type: 'constant', value: '' }
        : {
            type: 'step',
            step: option.slice(5),
            field:
              props.previous.find((s) => s.id === option.slice(5) && s.kind === 'variable')
                ?.query ?? name,
          }
  step.value.bindings = { ...step.value.bindings, [name]: b }
}
function set(name: string, b: Binding, value: string) {
  const next: Binding =
    b.type === 'input'
      ? { ...b, name: value }
      : b.type === 'step'
        ? { ...b, field: value }
        : { ...b, value }
  step.value.bindings = { ...step.value.bindings, [name]: next }
}
const value = (e: Event) => (e.target as HTMLInputElement).value
</script>
<template>
  <div class="if-fields step">
    <div class="grid gap-3">
      <label>Step name<input v-model="step.name" maxlength="120" aria-label="Step name" /></label>
      <label v-if="!isLocal(step.kind)"
        >Datasource<select
          v-model="step.source"
          aria-label="Step datasource"
          @change="(step.kind === 'table' || blocks[step.kind][2] === 'HTTP') && (step.query = '')"
        >
          <option value="">Choose datasource…</option>
          <option v-for="s in sources" :key="s.id" :value="s.id">
            {{ s.name }} · {{ s.type }}
          </option>
        </select></label
      >
    </div>
    <div v-if="vars.length" class="flex flex-wrap gap-1">
      <small class="w-full">Available variables</small>
      <code
        v-for="v in vars"
        :key="v.id"
        class="rounded-md text-xs bg-primary-500/10 text-primary-500 px-2 py-1"
        ><span v-text="step.kind === 'sql' ? ':' + v.query : '{{' + v.query + '}}'"
      /></code>
    </div>
    <template v-if="step.predicate">
      <label
        >Condition<select v-model="step.predicate.test" aria-label="Condition">
          <option v-for="[id, label] in conditions" :key="id" :value="id">{{ label }}</option>
        </select></label
      >
      <template v-if="!['rows', 'empty'].includes(step.predicate.test)">
        <label
          >{{
            step.kind === 'filter'
              ? 'Field in each row'
              : step.from?.step === 'start'
                ? 'Workflow input'
                : 'Field in first result row'
          }}<input v-model="step.predicate.field" placeholder="status"
        /></label>
        <label>Compare with<input v-model="step.predicate.value" /></label>
      </template>
      <small v-if="step.kind === 'branch'"
        >Only the matching path runs. Both outputs pass through the original rows.</small
      >
    </template>
    <template v-else>
      <small v-if="!isLocal(step.kind) && !sources.length"
        >No compatible datasource with sufficient access is available.</small
      >
      <SqlBlock v-if="step.kind === 'sql'" v-model="step.query" :source="source" />
      <label v-else-if="step.kind === 'table'"
        >Table
        <select v-model="step.query" aria-label="Read table name">
          <option value="">Select a table…</option>
          <option v-for="table in tables" :key="table">{{ table }}</option></select
        ><small>{{
          failed ? 'Could not load tables.' : 'Read up to 100 rows. Use SQL to filter or sort.'
        }}</small>
      </label>
      <template v-else>
        <label v-if="step.kind === 'sort'"
          >Order<select v-model="step.op">
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </select></label
        >
        <label v-if="step.kind === 'aggregate'"
          >Operation<select v-model="step.op">
            <option v-for="o in ['count', 'sum', 'avg', 'min', 'max']" :key="o">
              {{ o }}
            </option></select
          ><small>Returns one row with a value column.</small></label
        >
        <label v-if="blocks[step.kind][2] === 'HTTP'"
          >Endpoint
          <EndpointSelect
            v-model="step.query"
            :endpoints="endpoints"
            show-clear
            @change="pickEndpoint"
          />
          <small v-if="endpoint && http"
            >{{ endpoint.path }} · Inputs
            {{
              httpInputs(http, endpoint)
                .map((v) => v.name)
                .join(', ') || 'none'
            }}</small
          >
          <small v-else>{{
            step.kind === 'httpRead' ? 'GET, HEAD or OPTIONS' : 'POST, PUT, PATCH or DELETE'
          }}</small>
        </label>
        <label v-else-if="step.op !== 'count'"
          >{{ label
          }}<input
            v-model="step.query"
            :aria-label="label"
            :placeholder="step.kind === 'variable' ? 'customer_id' : label"
        /></label>
        <label v-if="step.kind === 'redisSet'"
          >TTL in seconds
          <input
            type="number"
            min="1"
            max="2147483647"
            step="1"
            placeholder="Persistent"
            :value="step.ttlSeconds"
            @input="
              step.ttlSeconds =
                ($event.target as HTMLInputElement).value === ''
                  ? undefined
                  : ($event.target as HTMLInputElement).valueAsNumber
            "
          />
        </label>
        <label v-if="jsonBody(step.kind) || textBody(step.kind)"
          >{{
            jsonBody(step.kind)
              ? blocks[step.kind][2] === 'HTTP'
                ? 'Variables JSON'
                : step.kind === 'mongoFind'
                  ? 'Filter JSON'
                  : step.kind.startsWith('convex')
                    ? 'Arguments JSON'
                    : 'Document / query JSON'
              : 'Value'
          }}
          <textarea
            class="mono"
            v-model="step.payload"
            :rows="jsonBody(step.kind) ? 6 : 3"
            aria-label="Block value"
          />
        </label>
        <small v-if="step.kind === 'variable'"
          >Give this value a name. Use it downstream as :name in SQL or
          <code v-text="'{{name}}'" /> in text or JSON.</small
        >
        <small v-if="!isLocal(step.kind) || step.kind === 'variable'"
          >Use <code v-text="'{{value}}'" /> to add an input or choose a binding below. In JSON, put
          placeholders inside quotes.</small
        >
      </template>
    </template>
    <template v-if="bindings.length">
      <h4>Parameter bindings</h4>
      <div v-for="{ name, value: b } in bindings" :key="name" class="binding">
        <strong class="mono truncate" :title="name">:{{ name }}</strong>
        <select
          :aria-label="'Binding for ' + name"
          :value="b.type === 'step' ? 'step:' + b.step : b.type"
          @change="pick(name, value($event))"
        >
          <option value="input">Workflow input</option>
          <option value="constant">Fixed text</option>
          <option v-for="(s, i) in previous" :key="s.id" :value="'step:' + s.id">
            {{ i + 1 }} · {{ s.kind === 'variable' ? ':' + s.query : s.name }}
          </option>
        </select>
        <input
          :aria-label="'Value for ' + name"
          :value="b.type === 'step' ? b.field : b.type === 'constant' ? b.value : b.name"
          :placeholder="
            b.type === 'step' ? 'Output column' : b.type === 'input' ? 'Input name' : 'Text'
          "
          @input="set(name, b, value($event))"
        />
      </div>
      <small
        >Inputs can come from an interface row or a prompt. For previous steps, enter the column
        name from the last SQL result. The first row is used unless you repeat the step.</small
      >
    </template>
    <template v-if="canRepeat(step.kind) && (previous.length || step.each)">
      <h4>Execution</h4>
      <label
        >Repeat<select
          aria-label="Repeat"
          :value="step.each ?? ''"
          @change="step.each = value($event) || undefined"
        >
          <option value="">Run once</option>
          <option v-for="(s, i) in previous" :key="s.id" :value="s.id">
            For each row of {{ i + 1 }} · {{ s.name }}
          </option>
        </select></label
      >
      <small v-if="step.each"
        >Bind a parameter to the repeated step. Repetitions stop on the first failure. Results over
        100 rows are rejected.</small
      >
    </template>
  </div>
</template>
<style scoped>
.step {
  gap: 16px;
}
.binding {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: center;
  gap: 8px;
}
.binding strong {
  grid-column: span 2;
  color: var(--p-primary-color);
}
</style>
