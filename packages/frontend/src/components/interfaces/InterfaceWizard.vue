<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { supportsTableBrowser, supportsDataEditor } from '@/datasources/registry'
import { canAccess } from '@/services/workspace-actions'
import { agentPrefs } from '@/services/agent-settings'
import { useAgentStore } from '@/stores/agent-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import type { InterfaceTab } from '@/types/tabs'
import type { SQLTableDetails } from '@/types/sql'
import { generate, templates, type Layout, type Template } from './model'
import { useRuntime, tablePath } from './runtime'
const props = defineProps<{ seed?: InterfaceTab['seed'] }>()
const agent = useAgentStore()
const emit = defineEmits<{ create: [layout: Layout]; agent: [table: string] }>()
const rt = useRuntime(),
  ws = useWorkspaceStore()
const available = computed(() =>
  rt.sources.value.filter((s) => supportsTableBrowser(s.type, ws.serverInfo)),
)
const source = ref(props.seed?.source || available.value[0]?.id || ''),
  table = ref(props.seed?.table || '')
const choice = ref<Template>(props.seed ? 'Admin' : 'Blank'),
  tables = ref<string[]>([])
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
          <p class="opacity-60">Start from a table or design a page from scratch.</p>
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
          >Table<select v-model="table" :disabled="busy">
            <option v-for="t in tables" :key="t">{{ t }}</option>
          </select></label
        >
      </div>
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
        :disabled="busy || (choice !== 'Blank' && !table)"
        @click="create"
      >
        Create interface <i class="ti ti-arrow-right" />
      </button>
    </div>
  </div>
</template>
