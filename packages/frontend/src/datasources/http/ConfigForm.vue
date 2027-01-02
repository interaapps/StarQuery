<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue'
import { uid } from '@/components/interfaces/model'
import {
  bodyTypes,
  endpointGroup,
  methods,
  httpInputs,
  newEndpoint,
  type HttpConfig,
} from '../../../../types/http.mts'
import EndpointSelect from './EndpointSelect.vue'
import EndpointGroup from './EndpointGroup.vue'
import HttpMethod from './HttpMethod.vue'
import { groupEndpoints } from './groups'
import HttpFields from './HttpFields.vue'
import ImportView from './ImportView.vue'
import '@/components/interfaces/interface.css'
import './editor.css'

const config = defineModel<HttpConfig>('config', { required: true })
const props = defineProps<{ redactedSecretFields: string[] }>()
const mode = ref<'endpoint' | 'globals' | 'import'>('endpoint')
const current = ref(0),
  confirmRemove = ref(false),
  search = ref('')
const root = ref<HTMLElement>()
const ep = computed(() => config.value.endpoints[current.value])
const operations = computed(() =>
  config.value.endpoints.map(({ id, name, path, method, group }, index) => ({
    id,
    name,
    path,
    method,
    group,
    index,
  })),
)
const compactOptions = computed(() => operations.value.map((e) => ({ ...e, id: String(e.index) })))
const groups = computed(() => groupEndpoints(operations.value))
const matches = computed(() =>
  search.value ? groupEndpoints(operations.value, search.value) : groups.value,
)
const empty = computed(() => mode.value === 'endpoint' && !ep.value)
const form = computed(() => ['form', 'multipart'].includes(ep.value?.bodyType))
const canHaveBody = computed(() => ep.value && !['GET', 'HEAD'].includes(ep.value.method))
const saved = computed(() => props.redactedSecretFields.includes('credential'))
const inputs = computed(() => (ep.value ? httpInputs(config.value, ep.value) : []))
const sections = ['Params', 'Headers', 'Body', 'Variables', 'Response', 'Details'] as const
const shared = ['Authentication', 'Parameters', 'Variables'] as const
type Section = (typeof sections)[number] | (typeof shared)[number]
const active = ref<Section>('Params')
const tabs = computed(() =>
  mode.value === 'globals' ? shared : sections.filter((t) => t !== 'Body' || canHaveBody.value),
)
const formats = {
  none: 'No body',
  json: 'JSON',
  form: 'Form · URL encoded',
  multipart: 'Multipart · text fields',
  text: 'Plain text',
}
function count(t: Section) {
  if (mode.value === 'globals')
    return t === 'Variables'
      ? config.value.variables.length
      : t === 'Parameters'
        ? config.value.params.length
        : 0
  if (!ep.value) return 0
  if (t === 'Variables')
    return new Set([...inputs.value, ...ep.value.variables].map((v) => v.name)).size
  if (t === 'Headers') return ep.value.params.filter((p) => p.in === 'header').length
  if (t === 'Params')
    return ep.value.params.filter((p) => ['query', 'cookie'].includes(p.in)).length
  return 0
}
function choose(index: number) {
  current.value = index
  mode.value = 'endpoint'
  active.value = 'Params'
  confirmRemove.value = false
}
function imported(index: number) {
  search.value = ''
  choose(index)
  nextTick(() =>
    root.value?.querySelector('.operation.selected')?.scrollIntoView({ block: 'nearest' }),
  )
}
function globals() {
  mode.value = 'globals'
  active.value = 'Authentication'
}
function add(duplicate = false) {
  const id = 'endpoint_' + uid().slice(-10)
  const next = duplicate
    ? { ...JSON.parse(JSON.stringify(ep.value)), id, name: ep.value.name.slice(0, 155) + ' copy' }
    : newEndpoint(id, 'New endpoint')
  config.value.endpoints.push(next)
  search.value = ''
  choose(config.value.endpoints.length - 1)
  nextTick(() => {
    root.value?.querySelector('.operation.selected')?.scrollIntoView({ block: 'nearest' })
    const field = root.value?.querySelector<HTMLInputElement>('[data-field="name"]')
    field?.focus()
    field?.select()
  })
}
function remove() {
  config.value.endpoints.splice(current.value, 1)
  choose(Math.max(0, current.value - 1))
}
function methodChanged() {
  if (!canHaveBody.value) {
    ep.value.bodyType = 'none'
    if (active.value === 'Body') active.value = 'Params'
  }
}
function changeBody() {
  if (ep.value.bodyType === 'json' && !ep.value.body) ep.value.body = '{}'
}
function formatJson() {
  try {
    ep.value.body = JSON.stringify(JSON.parse(ep.value.body), null, 2)
  } catch {
    root.value?.querySelector<HTMLTextAreaElement>('[data-field="body"]')?.focus()
  }
}
watch(
  [current, mode, active],
  () => {
    const pane = root.value?.querySelector('.http-pane')
    if (pane) pane.scrollTop = 0
  },
  { flush: 'post' },
)
async function reveal(path: PropertyKey[]) {
  const local = path[0] === 'endpoints'
  const field = String(path[local ? 2 : 0])
  const row = path[local ? 3 : 1]
  if (local) {
    if (typeof path[1] !== 'number') {
      choose(0)
      await nextTick()
      root.value?.querySelector<HTMLButtonElement>('.new-endpoint')?.focus()
      return
    }
    search.value = ''
    choose(path[1])
    if (['id', 'group', 'description'].includes(field)) active.value = 'Details'
    if (field === 'responsePath') active.value = 'Response'
    if (field === 'params' && typeof row === 'number' && ep.value.params[row]?.in === 'header')
      active.value = 'Headers'
    if (
      field === 'body' ||
      field === 'bodyType' ||
      (field === 'params' &&
        form.value &&
        typeof row === 'number' &&
        ep.value.params[row]?.in === 'form')
    )
      active.value = 'Body'
  } else {
    globals()
    if (field === 'params') active.value = 'Parameters'
  }
  if (field === 'variables') active.value = 'Variables'
  await nextTick()
  const scope = root.value?.querySelector('.http-main')
  const rowElement =
    typeof row === 'number' ? scope?.querySelector('[data-row="' + row + '"]') : null
  const input =
    rowElement?.querySelector<HTMLInputElement>(
      path.at(-1) === 'value' ? 'input:nth-of-type(2)' : 'input:not(:disabled)',
    ) ?? scope?.querySelector<HTMLElement>('[data-field="' + field + '"]')
  input?.focus()
  input?.scrollIntoView({ block: 'nearest' })
  root.value?.querySelector('.operation.selected')?.scrollIntoView({ block: 'nearest' })
}
defineExpose({ reveal })
</script>
<template>
  <div ref="root" class="if-ui http-editor" :class="{ 'http-empty': empty }">
    <aside class="http-nav" v-if="!empty">
      <div class="http-tools">
        <button class="if-btn new-endpoint" @click="add()">
          <i class="ti ti-plus" />Add endpoint
        </button>
        <button :class="{ selected: mode === 'import' }" @click="mode = 'import'">
          <i class="ti ti-file-import" />Import OpenAPI
        </button>
        <button :class="{ selected: mode === 'globals' }" @click="globals">
          <i class="ti ti-adjustments-horizontal" />Globals
        </button>
      </div>
      <div class="http-list-title">
        <span>Endpoints</span><span>{{ config.endpoints.length }}</span>
      </div>
      <div class="http-search" v-if="config.endpoints.length">
        <i class="ti ti-search" /><input
          type="search"
          v-model="search"
          aria-label="Filter endpoints"
          placeholder="Find endpoint"
        />
      </div>
      <div class="http-list">
        <p v-if="!config.endpoints.length" class="http-note px-2.5">No endpoints yet</p>
        <p v-else-if="!matches.length" class="http-note px-2.5">No matches</p>
        <EndpointGroup
          v-for="{ label, items } in matches"
          :key="label"
          :label="label"
          :count="items.length"
          :search="search"
          :reveal="mode === 'endpoint' && ep && endpointGroup(ep) === label ? current : undefined"
        >
          <button
            v-for="e in items"
            :key="e.index"
            :class="{ selected: mode === 'endpoint' && current === e.index }"
            class="operation"
            :title="e.method + ' ' + e.path"
            @click="choose(e.index)"
          >
            <HttpMethod :method="e.method" />
            <span class="min-w-0">
              <span class="block truncate">{{ e.name || 'Untitled' }}</span>
              <code v-if="e.name !== e.path" class="block truncate">{{ e.path }}</code>
            </span>
          </button>
        </EndpointGroup>
      </div>
      <EndpointSelect
        v-if="config.endpoints.length"
        class="compact-operations"
        aria-label="Edit endpoint"
        :endpoints="compactOptions"
        :model-value="mode === 'endpoint' ? String(current) : undefined"
        @update:model-value="choose(Number($event))"
      />
    </aside>
    <div class="http-main">
      <div v-if="mode === 'import'" class="http-pane">
        <div class="if-fields">
          <h3>Import OpenAPI</h3>
          <ImportView :config="config" @imported="imported" />
        </div>
      </div>
      <div v-else-if="empty" class="http-start">
        <h3>Add your first endpoint</h3>
        <p>Define a request here or select operations from an OpenAPI file.</p>
        <div class="flex flex-wrap gap-2 justify-center">
          <button class="if-btn if-primary new-endpoint" @click="add()">
            <i class="ti ti-plus" />Add endpoint
          </button>
          <button class="if-btn" @click="mode = 'import'">
            <i class="ti ti-file-import" />Import OpenAPI
          </button>
        </div>
        <button class="global-link" @click="globals">
          <i class="ti ti-adjustments-horizontal" /> Globals
        </button>
      </div>
      <template v-else>
        <div v-if="mode === 'globals'" class="http-heading">
          <h3>Globals</h3>
          <p class="http-note">Shared across all endpoints in this datasource.</p>
        </div>
        <div v-else-if="ep" class="http-heading">
          <div class="flex gap-2 items-center">
            <input
              data-field="name"
              class="endpoint-name"
              aria-label="Endpoint name"
              v-model="ep.name"
              maxlength="160"
              placeholder="Endpoint name"
            />
            <button
              class="if-icon"
              title="Duplicate endpoint"
              aria-label="Duplicate endpoint"
              @click="add(true)"
            >
              <i class="ti ti-copy" />
            </button>
            <button
              class="if-icon"
              title="Remove endpoint"
              aria-label="Remove endpoint"
              @click="confirmRemove = true"
            >
              <i class="ti ti-trash" />
            </button>
          </div>
          <div
            v-if="confirmRemove"
            class="flex gap-2 items-center justify-between flex-wrap text-xs"
          >
            <span>Remove endpoint? Links to its ID will stop working.</span>
            <button class="if-btn" @click="confirmRemove = false">Cancel</button>
            <button class="if-btn if-danger" @click="remove">Remove</button>
          </div>
          <div class="http-route">
            <select
              class="verb"
              :data-method="ep.method"
              aria-label="Method"
              v-model="ep.method"
              @change="methodChanged"
            >
              <option v-for="m in methods" :key="m">{{ m }}</option>
            </select>
            <input
              data-field="path"
              aria-label="Path"
              v-model="ep.path"
              spellcheck="false"
              placeholder="/customers/{id}/orders"
            />
          </div>
          <div class="http-url">
            <span>{{ config.baseUrl.trim().replace(/\/+$/, '') || 'Base URL' }}</span
            ><code>{{ ep.path }}</code>
          </div>
        </div>
        <div class="if-pages">
          <button
            v-for="t in tabs"
            :key="t"
            :class="{ current: active === t }"
            :aria-pressed="active === t"
            @click="active = t"
          >
            {{ t }} <span v-if="count(t)">{{ count(t) }}</span>
          </button>
        </div>
        <div class="http-pane">
          <template v-if="mode === 'globals'">
            <div class="if-fields" v-if="active === 'Authentication'">
              <div class="if-pair">
                <label
                  >Authentication
                  <select v-model="config.authType">
                    <option value="none">None</option>
                    <option value="bearer">Bearer token</option>
                    <option value="basic">Basic</option>
                    <option value="header">API key in header</option>
                    <option value="query">API key in query</option>
                  </select>
                </label>
                <label
                  >Timeout (ms)<input
                    data-field="timeoutMs"
                    type="number"
                    v-model.number="config.timeoutMs"
                    min="100"
                    max="60000"
                /></label>
              </div>
              <div v-if="config.authType !== 'none'" class="if-pair">
                <label v-if="config.authType !== 'bearer'"
                  >{{ config.authType === 'basic' ? 'Username' : 'API key name'
                  }}<input data-field="authName" v-model="config.authName"
                /></label>
                <label
                  >{{ config.authType === 'basic' ? 'Password' : 'Token or key' }}
                  <input
                    type="password"
                    data-field="credential"
                    autocomplete="new-password"
                    v-model="config.credential"
                    :placeholder="saved ? 'Saved credential' : ''"
                  />
                </label>
              </div>
              <p class="http-note">
                You can turn authentication off for individual endpoints under Details.
              </p>
            </div>
            <HttpFields v-else-if="active === 'Parameters'" global v-model:params="config.params" />
            <HttpFields v-else global v-model:variables="config.variables" />
          </template>
          <template v-else-if="ep">
            <div v-if="active === 'Params'" class="http-stack">
              <p class="http-note">
                Use <code v-text="'{id}'" /> in the path or <code v-text="'{{name}}'" /> in a value.
                Set defaults under Variables.
              </p>
              <HttpFields v-model:params="ep.params" location="query" />
              <HttpFields v-model:params="ep.params" location="cookie" />
              <HttpFields
                v-if="!form && ep.params.some((p) => p.in === 'form')"
                v-model:params="ep.params"
                location="form"
                inactive
              />
            </div>
            <HttpFields
              v-else-if="active === 'Headers'"
              v-model:params="ep.params"
              location="header"
            />
            <div v-else-if="active === 'Body'" class="if-fields">
              <div class="flex gap-3 items-end">
                <label class="flex-1"
                  >Request body<select
                    v-model="ep.bodyType"
                    data-field="bodyType"
                    @change="changeBody"
                  >
                    <option v-for="type in bodyTypes" :key="type" :value="type">
                      {{ formats[type] }}
                    </option>
                  </select></label
                >
                <button v-if="ep.bodyType === 'json'" class="if-btn" @click="formatJson">
                  <i class="ti ti-code" />Format JSON
                </button>
              </div>
              <HttpFields v-if="form" v-model:params="ep.params" location="form" />
              <template v-if="['json', 'text'].includes(ep.bodyType)">
                <p class="http-note" v-if="ep.bodyType === 'json'">
                  Quote placeholders, for example
                  <code v-text="'{&quot;id&quot;: &quot;{{id}}&quot;}'" />. Set their types under
                  Variables.
                </p>
                <textarea
                  v-model="ep.body"
                  class="font-mono"
                  data-field="body"
                  aria-label="Request body template"
                  rows="6"
                  spellcheck="false"
                />
              </template>
            </div>
            <HttpFields
              v-else-if="active === 'Variables'"
              v-model:variables="ep.variables"
              :detected="inputs"
            />
            <div v-else-if="active === 'Response'" class="if-fields">
              <label
                >Response path<input
                  data-field="responsePath"
                  v-model="ep.responsePath"
                  placeholder="data.items"
              /></label>
              <p class="http-note">
                Select the nested array or object to show as rows. Leave blank for the whole
                response.
              </p>
            </div>
            <div v-else-if="active === 'Details'" class="if-fields">
              <label v-if="config.authType !== 'none'" class="if-check"
                ><input type="checkbox" v-model="ep.auth" />Use datasource authentication</label
              >
              <label
                >Group
                <input
                  data-field="group"
                  v-model="ep.group"
                  maxlength="100"
                  list="http-groups"
                  :placeholder="endpointGroup({ path: ep.path })"
                />
                <datalist id="http-groups">
                  <option v-for="g in groups" :key="g.label" :value="g.label" />
                </datalist>
              </label>
              <label>Endpoint ID<input data-field="id" v-model="ep.id" maxlength="100" /></label>
              <p class="http-note">
                Keep this ID stable once referenced by workflows, interfaces or column links.
              </p>
              <label
                >Description<textarea
                  data-field="description"
                  v-model="ep.description"
                  rows="3"
                  maxlength="2000"
                  placeholder="What does this endpoint do?"
                />
              </label>
            </div>
          </template>
        </div>
      </template>
    </div>
  </div>
</template>
