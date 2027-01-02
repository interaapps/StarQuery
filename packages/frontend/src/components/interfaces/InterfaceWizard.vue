<script setup lang="ts">
import EndpointSelect from '@/datasources/http/EndpointSelect.vue'
import { httpInputs, isRead, type HttpConfig } from '../../../../types/http.mts'
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import { supportsTableBrowser, supportsDataEditor } from '@/datasources/registry'
import { canAccess } from '@/services/workspace-actions'
import { agentPrefs } from '@/services/agent-settings'
import { useAgentStore } from '@/stores/agent-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import type { InterfaceTab } from '@/types/tabs'
import type { SQLTableDetails } from '@/types/sql'
import { generate, make, templates, type Layout, type Template } from './model'
import { useRuntime, tablePath } from './runtime'
const props = defineProps<{ seed?: InterfaceTab['seed'] }>()
const agent = useAgentStore()
const emit = defineEmits<{ create: [layout: Layout]; agent: [table: string] }>()
const rt = useRuntime(),
  ws = useWorkspaceStore()
const available = computed(() =>
  rt.sources.value.filter((s) =>
    s.type === 'http'
      ? (s.config as HttpConfig).endpoints.some((ep) => isRead(ep.method))
      : supportsTableBrowser(s.type, ws.serverInfo),
  ),
)
const source = ref(props.seed?.source || available.value[0]?.id || ''),
  table = ref(props.seed?.table || '')
const choice = ref<Template>(props.seed ? 'Admin' : 'Blank'),
  tables = ref<string[]>([])
const http = computed(() => {
  const s = available.value.find((s) => s.id === source.value)
  return s?.type === 'http' ? (s.config as HttpConfig) : undefined
})
const readEndpoints = computed(() => http.value?.endpoints.filter((ep) => isRead(ep.method)) ?? [])
const endpoint = computed(() => http.value?.endpoints.find((e) => e.id === table.value))
const inputs = computed(() =>
  http.value && endpoint.value ? httpInputs(http.value, endpoint.value) : [],
)
const values = ref<Record<string, string>>(Object.create(null))
watch([source, table], () => (values.value = Object.create(null)))
const controller = new AbortController()
onBeforeUnmount(() => controller.abort())
const busy = ref(false)
const allowCreate = ref(true),
  allowEdit = ref(true),
  allowDelete = ref(false)
const writable = computed(() => {
  const s = available.value.find((x) => x.id === source.value)
  return !!s && canAccess(s, true) && supportsDataEditor(s.type, ws.serverInfo)
})
const icons = [
  'square-dashed',
  'layout-sidebar-right',
  'table',
  'chart-dots',
  'layout-kanban',
  'layout-grid',
  'forms',
  'calendar',
]
watch(
  source,
  async (id, prev, cleanup) => {
    if (prev) table.value = ''
    tables.value = []
    if (!id) return
    if (http.value) {
      tables.value = readEndpoints.value.map((ep) => ep.id)
      if (!tables.value.includes(table.value)) table.value = tables.value[0] ?? ''
      return
    }
    const abort = new AbortController()
    cleanup(() => abort.abort())
    try {
      const { data } = await rt.client.get<{ name: string }[]>(
        '/api/projects/' + ws.currentProjectId + '/sources/' + id + '/tables',
        { signal: abort.signal },
      )
      tables.value = data.map((x) => x.name)
      if (!table.value) table.value = tables.value[0] ?? ''
    } catch (e) {
      if (!abort.signal.aborted) rt.notify(e)
    }
  },
  { immediate: true },
)
async function create() {
  if (choice.value === 'Blank') return emit('create', generate('Blank', '', '', [], false))
  const s = available.value.find((x) => x.id === source.value)
  if (!s || !table.value) return
  busy.value = true
  try {
    if (http.value && endpoint.value) {
      const httpVariables = Object.fromEntries(
        Object.entries(values.value).filter(([, v]) => v !== ''),
      )
      const binding = { mode: 'resource' as const, source: s.id, table: table.value, httpVariables }
      const columns: SQLTableDetails['columns'] = []
      if (['Kanban', 'Calendar', 'Dashboard'].includes(choice.value)) {
        const sample = await rt.load(make('table', binding), controller.signal)
        if (controller.signal.aborted) return
        for (const name of sample.columns)
          columns.push({
            name,
            field: name,
            type: typeof sample.rows[0]?.[name] === 'number' ? 'double' : undefined,
          })
      }
      const result = generate(choice.value, s.id, table.value, columns, false)
      result.name = endpoint.value.name.slice(0, 120)
      for (const w of result.pages[0].widgets)
        if (w.source) Object.assign(w, binding, { title: result.name })
      emit('create', result)
      return
    }
    const { data } = await rt.client.get<SQLTableDetails>(
      '/api/projects/' + s.projectId + '/sources/' + s.id + tablePath(table.value),
    )
    const result = generate(choice.value, s.id, table.value, data.columns, writable.value)
    for (const w of result.pages[0].widgets) {
      if (!w.source || choice.value === 'Dashboard') continue
      w.create = w.create && allowCreate.value
      w.edit = w.edit && allowEdit.value && !!data.primaryKeys.length
      w.remove = writable.value && allowDelete.value && !!data.primaryKeys.length
    }
    emit('create', result)
  } catch (e) {
    rt.notify(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="overflow-auto flex-1 grid place-items-center p-5">
    <div class="w-full max-w-[36rem] if-fields">
      <div class="flex gap-3 items-center mb-3">
        <i class="ti ti-layout-dashboard text-primary-500 text-3xl" />
        <div>
          <h2 class="text-xl font-semibold">New interface</h2>
          <p class="opacity-60">Start from a table, an HTTP endpoint or a blank page.</p>
        </div>
      </div>
      <button
        v-if="agent.available && agentPrefs.interfaces"
        type="button"
        class="flex items-center gap-3 text-left w-full rounded-xl border border-primary-500/25 bg-primary-500/5 hover:bg-primary-500/10 p-3 my-4"
        aria-label="Create interface with agent"
        :disabled="busy || agent.loading"
        @click="emit('agent', choice === 'Blank' ? '' : table)"
      >
        <i class="ti ti-sparkles text-xl text-primary-500" />
        <span class="flex flex-col gap-0.5 min-w-0">
          <strong class="font-semibold">Build with agent</strong>
          <span class="opacity-65 text-xs"
            >Describe a dashboard{{ choice !== 'Blank' && table ? ' for ' + table : '' }} in
            chat.</span
          >
        </span>
        <i class="ti ti-arrow-up-right ml-auto opacity-60" />
      </button>
      <div class="grid grid-cols-2 md:grid-cols-4 gap-2 my-3">
        <button
          v-for="(t, i) in templates"
          :key="t"
          :disabled="busy || (!available.length && i > 0)"
          class="if-template"
          :class="{ chosen: choice === t }"
          @click="choice = t"
        >
          <i class="ti text-2xl" :class="'ti-' + icons[i]" />{{ t }}
        </button>
      </div>
      <div class="if-pair" v-if="choice !== 'Blank'">
        <label
          >Datasource<select v-model="source" :disabled="busy">
            <option v-for="s in available" :key="s.id" :value="s.id">{{ s.name }}</option>
          </select></label
        >
        <label
          >{{ http ? 'Read endpoint' : 'Table' }}
          <EndpointSelect v-if="http" v-model="table" :endpoints="readEndpoints" :disabled="busy" aria-label="Read endpoint" />
          <select v-else v-model="table" :disabled="busy">
            <option v-for="t in tables" :key="t" :value="t">{{ t }}</option>
          </select></label
        >
      </div>
      <template v-if="http && choice !== 'Blank'">
        <small
          >Creating this interface will load live HTTP data. Input values are saved in the
          layout.</small
        >
        <label v-for="v in inputs" :key="v.name"
          >{{ v.name }} · {{ v.type }}
          <input
            v-model="values[v.name]"
            :disabled="busy"
            :placeholder="v.value || (v.optional ? 'Optional' : 'Required')"
          />
        </label>
      </template>
      <div v-if="writable && !['Blank', 'Dashboard'].includes(choice)" class="flex flex-wrap gap-5">
        <label class="if-check"
          ><input type="checkbox" v-model="allowCreate" />Create records</label
        >
        <label class="if-check"><input type="checkbox" v-model="allowEdit" />Edit records</label>
        <label class="if-check"
          ><input type="checkbox" v-model="allowDelete" />Delete records</label
        >
      </div>
      <button
        class="if-btn if-primary mt-3 justify-self-end"
        :disabled="
          busy ||
          (choice !== 'Blank' &&
            (!table || inputs.some((v) => !v.value && !v.optional && !values[v.name])))
        "
        @click="create"
      >
        Create interface <i class="ti ti-arrow-right" />
      </button>
    </div>
  </div>
</template>
