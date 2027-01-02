<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useDocumentVisibility } from '@vueuse/core'
import Popover from 'primevue/popover'
import Button from 'primevue/button'
import { useTabsStore } from '@/stores/tabs-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { createBackendClient } from '@/services/backend-api'
const ws = useWorkspaceStore(),
  tabs = useTabsStore()
const visibility = useDocumentVisibility()
const menu = ref<InstanceType<typeof Popover>>()
const source = computed(() =>
  ws.dataSources.find(
    (s) =>
      s.id === tabs.tabs[tabs.currentTab]?.data.sourceId && s.projectId === ws.currentProjectId,
  ),
)
const server = ref(''),
  database = ref(''),
  busy = ref(false)
const history = ref<number[]>([])
const rerun = ref(0),
  monitor = ref(false)
let explicit = false
const label = computed(() =>
  server.value === 'Unreachable' ? server.value : database.value || server.value || 'Checking…',
)
const failed = computed(() => server.value === 'Unreachable' || database.value === 'Check failed')
watch(
  [() => ws.currentServer?.url, source, visibility, rerun, monitor],
  ([url, s, visible], _, cleanup) => {
    const controller = new AbortController()
    let timer: number | undefined
    cleanup(() => {
      controller.abort()
      window.clearTimeout(timer)
    })
    if (!url || visible !== 'visible') return
    const client = createBackendClient(url)
    const opts = { timeout: 8000, signal: controller.signal }
    async function check() {
      busy.value = true
      const start = performance.now()
      try {
        const info = await client.get('/api/server/info', opts)
        if (controller.signal.aborted) return
        if (!info.data?.capabilities) throw new Error()
        const ms = Math.round(performance.now() - start)
        server.value = ms + ' ms'
        history.value = [...history.value.slice(-11), ms]
        if (s && (monitor.value || explicit)) {
          explicit = false
          const { data } = await client.get(
            '/api/projects/' +
              encodeURIComponent(s.projectId) +
              '/sources/' +
              encodeURIComponent(s.id) +
              '/health',
            opts,
          )
          if (!controller.signal.aborted)
            database.value =
              data.status === 'online'
                ? data.latencyMs + ' ms'
                : data.status === 'unsupported'
                  ? 'No probe'
                  : 'Check failed'
        }
      } catch {
        if (controller.signal.aborted) return
        if (server.value) database.value = 'Check failed'
        else server.value = 'Unreachable'
      } finally {
        if (!controller.signal.aborted) {
          busy.value = false
          timer = window.setTimeout(() => {
            server.value = ''
            void check()
          }, 30000)
        }
      }
    }
    server.value = ''
    void check()
  },
  { immediate: true },
)
watch(
  [source, () => ws.currentServerId],
  () => {
    database.value = ''
    history.value = []
    monitor.value = false
    explicit = false
  },
  { flush: 'sync' },
)
function probe() {
  explicit = true
  rerun.value++
}
</script>
<template>
  <button
    class="flex items-center px-1.5 gap-1 text-[11px] mono"
    :aria-label="'Connection health · ' + label"
    title="Connection health"
    @click="menu?.toggle($event)"
  >
    <span
      class="size-2 rounded-full"
      :class="busy ? 'bg-amber-400 animate-pulse' : failed ? 'bg-red-500' : 'bg-emerald-500'"
    />
    <span class="hidden xl:inline">{{ label }}</span>
  </button>
  <Popover ref="menu">
    <div class="w-64 text-xs space-y-3">
      <strong>Connection health</strong>
      <p class="flex justify-between gap-2">
        <span class="truncate">StarQuery · {{ ws.currentServer?.name }}</span
        ><span class="shrink-0">{{ server || 'Checking…' }}</span>
      </p>
      <div class="flex h-7 gap-1 items-end">
        <span
          v-for="(ms, i) in history"
          :key="i"
          class="rounded-sm w-3 bg-emerald-500/60"
          :style="{ height: Math.max(3, (28 * ms) / Math.max(1, ...history)) + 'px' }"
          :title="ms + ' ms'"
        />
      </div>
      <template v-if="source">
        <p class="flex justify-between gap-2">
          <span class="truncate">{{ source.name }}</span
          ><span class="shrink-0">{{ database || 'Not checked' }}</span>
        </p>
        <p class="opacity-65">
          Server round trip every 30 s. Datasource checks include connecting and a small query or
          resource listing.
        </p>
        <label v-if="source.type !== 'http'" class="flex gap-2"
          ><input type="checkbox" v-model="monitor" />Monitor this source every 30 s</label
        >
        <p v-else>HTTP endpoints require an explicit request.</p>
      </template>
      <Button
        size="small"
        text
        :loading="busy"
        label="Check now"
        icon="ti ti-refresh"
        @click="probe"
      />
    </div>
  </Popover>
</template>
