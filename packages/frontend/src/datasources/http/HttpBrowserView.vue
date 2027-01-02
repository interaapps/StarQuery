<script setup lang="ts">
import { computed, ref, shallowRef, watch, onBeforeUnmount } from 'vue'
import EndpointSelect from './EndpointSelect.vue'
import HttpMethod from './HttpMethod.vue'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { createBackendClient } from '@/services/backend-api'
import { getErrorMessage } from '@/services/error-message'
import { canAccess } from '@/services/workspace-actions'
import { confirmProduction } from '@/services/production'
import { triggerDataExport } from '@/services/data-export'
import type { DataSourceBrowserTabData } from '@/types/datasources'
import { canCreateInterface, openInterface } from '@/components/interfaces/navigation'
import JsonTree from '@/components/analysis/JsonTree.vue'
import { display } from '@/components/analysis/result-data'
import { useWorkflows, makeHttpStep } from '@/components/workflows/workspace'
import {
  httpInputs,
  isRead,
  requestParams,
  type HttpConfig,
  type HttpResponse,
} from '../../../../types/http.mts'
import '@/components/interfaces/interface.css'

const props = defineProps<{ data: DataSourceBrowserTabData }>()
const ws = useWorkspaceStore(),
  flows = useWorkflows()
const source = computed(() =>
  ws.currentServerId === props.data.serverId &&
  ws.currentServer?.url === props.data.serverUrl &&
  ws.currentProjectId === props.data.projectId
    ? ws.dataSources.find((s) => s.id === props.data.sourceId && s.type === 'http' && canAccess(s))
    : undefined,
)
const config = computed(() => source.value?.config as HttpConfig | undefined)
const id = ref(props.data.path || config.value?.endpoints[0]?.id || '')
const ep = computed(() => config.value?.endpoints.find((e) => e.id === id.value))
const inputs = computed(() => (config.value && ep.value ? httpInputs(config.value, ep.value) : []))
const values = ref<Record<string, string>>(Object.create(null))
if (props.data.initialFilter) {
  try {
    const initial = JSON.parse(props.data.initialFilter)
    for (const v of inputs.value)
      if (typeof initial?.[v.name] === 'string') values.value[v.name] = initial[v.name]
  } catch {
    /* Ignore stale filters on restored tabs. */
  }
}
const write = computed(() => !!ep.value && !isRead(ep.value.method))
const allowed = computed(() => source.value && canAccess(source.value, write.value))
const missing = computed(() =>
  inputs.value.filter((v) => !v.optional && !v.value && !values.value[v.name]).map((v) => v.name),
)
const ready = computed(() => allowed.value && !missing.value.length)
const response = shallowRef<HttpResponse>()
const columns = computed(() => [...new Set(response.value?.rows.flatMap((r) => Object.keys(r)))])
const visibleColumns = computed(() => columns.value.slice(0, 100))
const error = ref(''),
  tab = ref('Body')
const request = shallowRef<AbortController>()
watch([ep, config], () => {
  request.value?.abort()
  values.value = Object.create(null)
  response.value = undefined
  error.value = ''
})
onBeforeUnmount(() => request.value?.abort())
async function send() {
  if (!ep.value || !ready.value || request.value) return
  const endpoint = ep.value,
    data = props.data
  const ctrl = (request.value = new AbortController())
  const variables = Object.fromEntries(Object.entries(values.value).filter(([, v]) => v !== ''))
  try {
    if (
      write.value &&
      !(await confirmProduction(
        data,
        endpoint.name,
        endpoint.method + ' ' + config.value!.baseUrl + endpoint.path,
      ))
    )
      return
    if (ctrl.signal.aborted || !allowed.value) return
    response.value = undefined
    error.value = ''
    const result = await createBackendClient(data.serverUrl).post<HttpResponse>(
      '/api/projects/' + data.projectId + '/sources/' + data.sourceId + '/http/request',
      { endpointId: endpoint.id, variables, preview: true, write: write.value, limit: 1000 },
      { signal: ctrl.signal, timeout: 70000 },
    )
    if (!ctrl.signal.aborted) {
      response.value = result.data
      if (result.data.error) tab.value = 'Body'
    }
  } catch (e) {
    if (!ctrl.signal.aborted) error.value = getErrorMessage(e, 'Could not send request.')
  } finally {
    request.value = undefined
  }
}
function createWorkflow() {
  if (!ep.value || !config.value) return
  const step = makeHttpStep(source.value, ep.value.id)
  flows.edit = { seed: { name: step.name, description: '', steps: [step] } }
}
</script>
<template>
  <div class="if-ui flex flex-col min-h-0 overflow-auto">
    <div v-if="config" class="if-toolbar">
      <EndpointSelect
        v-model="id"
        :endpoints="config.endpoints"
        class="flex-1"
        :disabled="!!request"
      />
      <button
        v-if="!write && ep && canCreateInterface()"
        class="if-btn"
        @click="openInterface(undefined, { source: data.sourceId, table: ep.id })"
      >
        <i class="ti ti-layout-dashboard" />Create interface
      </button>
      <button
        v-if="flows.canEdit"
        class="if-btn"
        :disabled="!ep || !allowed"
        @click="createWorkflow"
      >
        <i class="ti ti-automation" />Create workflow
      </button>
      <button v-if="request" class="if-btn" @click="request.abort()">
        <i class="ti ti-player-stop" />Cancel
      </button>
      <button v-else class="if-btn if-primary" :disabled="!ready" @click="send">
        <i class="ti ti-send" />Send
      </button>
    </div>
    <p v-else class="p-6">Open this datasource in the active workspace to send requests.</p>
    <template v-if="ep && config">
      <div class="p-4 grid gap-2 border-b app-border">
        <div class="flex items-start gap-2">
          <HttpMethod :method="ep.method" />
          <code class="break-all select-text">{{ config.baseUrl }}{{ ep.path }}</code>
        </div>
        <small v-if="ep.description">{{ ep.description }}</small>
        <small v-if="!allowed">Write permission required.</small>
        <small v-else-if="missing.length" role="status" class="break-words"
          >Enter {{ missing.join(', ') }} to send this request.</small
        >
      </div>
      <div class="panes min-h-0 flex-1">
        <div class="overflow-auto p-4">
          <div class="if-fields">
            <strong>Request variables</strong>
            <small v-if="!inputs.length">No inputs required.</small>
            <label v-for="v in inputs" :key="v.name">
              <span
                >{{ v.name }}{{ !v.optional && !v.value ? ' *' : '' }}
                <small>{{ v.type }}</small></span
              >
              <textarea
                v-if="v.type === 'json'"
                v-model="values[v.name]"
                :placeholder="v.value || 'JSON'"
                rows="4"
              />
              <input
                v-else
                v-model="values[v.name]"
                :placeholder="v.value || (v.optional ? 'Optional' : 'Required')"
                @keydown.enter="send"
              />
            </label>
            <button
              v-if="inputs.length"
              class="if-btn justify-self-start"
              @click="values = Object.create(null)"
            >
              Reset to defaults
            </button>
            <h4>Request template</h4>
            <small
              >Authentication · {{ ep.auth ? config.authType : 'none' }} ·
              {{ config.timeoutMs }} ms</small
            >
            <div v-for="(p, i) in requestParams(config, ep)" :key="i" class="break-all grid gap-1">
              <div class="flex items-center gap-2">
                <small class="uppercase">{{ p.in }}</small
                ><b>{{ p.name }}</b>
              </div>
              <code class="rounded-md border app-border px-2 py-1 select-text">{{ p.value }}</code>
            </div>
            <pre
              v-if="['json', 'text'].includes(ep.bodyType)"
              class="whitespace-pre-wrap break-all"
              >{{ ep.body }}</pre
            >
            <small v-if="ep.responsePath">Rows from {{ ep.responsePath }}</small>
          </div>
        </div>
        <div class="overflow-auto border-l app-border flex flex-col">
          <div v-if="error" class="if-danger p-5">{{ error }}</div>
          <div v-else-if="!response" class="m-auto p-8 text-center opacity-60">
            <i :class="request ? 'ti ti-loader animate-spin' : 'ti ti-braces'" class="text-2xl" />
            <p class="mt-2">
              {{ request ? 'Sending request…' : 'Send a request to inspect its response.' }}
            </p>
          </div>
          <template v-else>
            <div class="if-toolbar">
              <b :class="response.error ? 'if-danger' : 'text-emerald-500'"
                >HTTP {{ response.status }}</b
              >
              <small
                >{{ response.durationMs }} ms · {{ response.total }}
                {{ response.total === 1 ? 'row' : 'rows' }}</small
              >
              <button
                v-for="f in ['csv', 'json'] as const"
                :key="f"
                class="if-btn uppercase"
                :disabled="!response.rows.length"
                @click="triggerDataExport(f, { fileBaseName: ep.id, columns, rows: response.rows })"
              >
                {{ f }}
              </button>
            </div>
            <p v-if="response.error" class="if-danger p-3">{{ response.error }}</p>
            <div class="if-pages">
              <button
                v-for="t in ['Body', 'Rows', 'Headers']"
                :key="t"
                :class="{ current: tab === t }"
                @click="tab = t"
              >
                {{ t }}
              </button>
            </div>
            <div class="p-4 overflow-auto font-mono text-xs select-text">
              <template v-if="tab === 'Rows'">
                <small v-if="response.total > response.rows.length"
                  >Showing and exporting the first {{ response.rows.length }} rows.</small
                >
                <small v-if="!response.rows.length">No rows.</small>
                <small v-if="columns.length > visibleColumns.length"
                  >Showing the first {{ visibleColumns.length }} columns.</small
                >
                <table class="text-left">
                  <thead>
                    <tr>
                      <th v-for="c in visibleColumns" :key="c">{{ c }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(r, i) in response.rows" :key="i">
                      <td v-for="c in visibleColumns" :key="c">{{ display(r[c]) }}</td>
                    </tr>
                  </tbody>
                </table>
              </template>
              <pre
                v-else-if="tab === 'Body' && typeof response.body === 'string'"
                class="whitespace-pre-wrap break-all"
                >{{ response.body }}</pre
              >
              <JsonTree
                v-else
                :key="tab"
                :value="tab === 'Body' ? response.body : response.headers"
              />
            </div>
          </template>
        </div>
      </div>
    </template>
  </div>
</template>
<style scoped>
.panes {
  display: grid;
  grid-template-columns: clamp(240px, 30%, 420px) minmax(0, 1fr);
}
td,
th {
  padding: 7px 12px;
  border-bottom: 1px solid var(--app-border-color);
  max-width: 320px;
  overflow-wrap: anywhere;
  vertical-align: top;
}
@media (max-width: 780px) {
  .panes {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(300px, 1fr);
    min-height: auto;
  }
}
</style>
