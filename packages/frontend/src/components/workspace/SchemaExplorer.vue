<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount, watch } from 'vue'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import { createBackendClient } from '@/services/backend-api'
import { canAccess, openTable } from '@/services/workspace-actions'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { loadRelations, type Relation } from '@/datasources/shared-sql/relations'
import type { SQLQueryTabData, SQLTableDetails } from '@/types/sql'
import { getErrorMessage } from '@/services/error-message'

const props = defineProps<{ data: SQLQueryTabData }>()
const workspace = useWorkspaceStore()
const client = createBackendClient(props.data.serverUrl)
const base = `/api/projects/${props.data.projectId}/sources/${props.data.sourceId}/tables`
type Node = SQLTableDetails & { x: number; y: number; failed?: boolean }
const nodes = ref<Node[]>([])
const links = ref<Relation[]>([])
const filter = ref('')
const notice = ref('')
const error = ref('')
const zoom = ref(1)
const loading = ref(false)
const selected = ref('')
const canvas = ref<HTMLElement>()
const width = 244
const height = (n: Node) => 40 + Math.max(n.columns.length, 1) * 26
const visible = computed(() =>
  nodes.value.filter((n) =>
    [n.name, ...n.columns.map((c) => c.name)].some((s) =>
      s.toLowerCase().includes(filter.value.trim().toLowerCase()),
    ),
  ),
)
const size = computed(() =>
  visible.value.reduce(
    (acc, n) => ({
      w: Math.max(acc.w, n.x + width + 64),
      h: Math.max(acc.h, n.y + height(n) + 48),
    }),
    { w: 0, h: 0 },
  ),
)
const edges = computed(() => {
  const map = new Map(visible.value.map((n) => [n.name, n]))
  return links.value.flatMap((link) => {
    const a = map.get(link.table),
      b = map.get(link.referencedTable)
    if (!a || !b) return []
    return link.columns.map((field, i) => {
      const other = link.referencedColumns[i]
      const x = a.x + (a.x <= b.x ? width : 0),
        end = b.x + (a.x >= b.x ? width : 0)
      const y = a.y + 51 + 26 * a.columns.findIndex((c) => c.name === field)
      const bottom = b.y + 51 + 26 * b.columns.findIndex((c) => c.name === other)
      const d = (a.x <= b.x ? 1 : -1) * Math.max(52, Math.abs(end - x) / 2)
      return {
        path: `M${x},${y} C${x + d},${y} ${end + (a.x === b.x ? d : -d)},${bottom} ${end},${bottom}`,
        title: `${a.name}.${field} → ${b.name}.${other}`,
        active: [a.name, b.name].includes(selected.value),
      }
    })
  })
})
function layout() {
  const lanes = Array.from(
    { length: Math.max(1, Math.floor((canvas.value?.clientWidth ?? 940) / 310)) },
    () => 28,
  )
  for (const node of visible.value) {
    const lane = lanes.indexOf(Math.min(...lanes))
    node.x = 32 + lane * 310
    node.y = lanes[lane]
    lanes[lane] += height(node) + 52
  }
}
watch(
  filter,
  () => {
    const first = visible.value[0]
    if (first)
      canvas.value?.scrollTo({
        left: Math.max(0, first.x * zoom.value - 32),
        top: Math.max(0, first.y * zoom.value - 28),
      })
  },
  { flush: 'post' },
)
let controller: AbortController
async function load() {
  const source = workspace.dataSources.find(
    (s) => s.id === props.data.sourceId && s.projectId === props.data.projectId,
  )
  if (!source || !canAccess(source)) {
    error.value = 'This datasource is unavailable.'
    return
  }
  controller?.abort()
  controller = new AbortController()
  const { signal } = controller
  error.value = notice.value = ''
  loading.value = true
  try {
    const [tables, relations] = await Promise.all([
      client.get<{ name: string }[]>(base, { signal }),
      loadRelations(client, source, canAccess(source, true), signal),
    ])
    const queue = tables.data.map(
      ({ name }): Node => ({ name, columns: [], primaryKeys: [], x: 0, y: 0 }),
    )
    let index = 0
    async function worker() {
      while (index < queue.length && !signal.aborted) {
        const node = queue[index++]
        try {
          Object.assign(
            node,
            (
              await client.get<SQLTableDetails>(base + '/' + encodeURIComponent(node.name), {
                signal,
              })
            ).data,
          )
        } catch {
          node.failed = true
        }
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker))
    if (signal.aborted) return
    nodes.value = queue
    links.value = relations.links
    notice.value = relations.notice
    filter.value = ''
    layout()
  } catch (e) {
    if (!signal.aborted) error.value = getErrorMessage(e, 'Could not load schema')
  } finally {
    if (!signal.aborted) loading.value = false
  }
}
function drag(event: PointerEvent, n: Node) {
  const el = event.currentTarget as HTMLElement
  const { x, y } = n
  selected.value = n.name
  el.setPointerCapture(event.pointerId)
  el.onpointermove = (e) => {
    n.x = Math.max(0, x + (e.clientX - event.clientX) / zoom.value)
    n.y = Math.max(0, y + (e.clientY - event.clientY) / zoom.value)
  }
  el.onlostpointercapture = () => {
    el.onpointermove = null
  }
}
onMounted(load)
onBeforeUnmount(() => controller?.abort())
function arrange() {
  filter.value = ''
  layout()
  canvas.value?.scrollTo(0, 0)
}
</script>
<template>
  <div class="flex flex-col h-full min-h-0">
    <div class="flex flex-wrap items-center border-b app-border px-3 py-1.5 gap-1">
      <InputText
        size="small"
        v-model="filter"
        placeholder="Find table or column"
        aria-label="Find table or column"
        class="w-44"
      />
      <span class="text-xs opacity-55 ml-2 mr-auto"
        >{{ visible.length }} tables · {{ edges.length }}
        {{ edges.length === 1 ? 'link' : 'links' }}</span
      >
      <Button
        text
        size="small"
        severity="secondary"
        icon="ti ti-minus"
        aria-label="Zoom out"
        @click="zoom = Math.max(0.4, zoom - 0.1)"
      />
      <button class="mono text-xs w-10" @click="zoom = 1">{{ Math.round(zoom * 100) }}%</button>
      <Button
        text
        size="small"
        severity="secondary"
        icon="ti ti-plus"
        aria-label="Zoom in"
        @click="zoom = Math.min(2, zoom + 0.1)"
      />
      <Button
        text
        size="small"
        severity="secondary"
        icon="ti ti-layout-grid"
        aria-label="Arrange"
        v-tooltip.bottom="'Arrange tables'"
        @click="arrange"
      />
      <Button
        text
        size="small"
        severity="secondary"
        icon="ti ti-refresh"
        aria-label="Refresh schema"
        :loading="loading"
        @click="load"
      />
    </div>
    <p v-if="error || notice || loading || !visible.length" class="text-xs px-4 py-2 opacity-70">
      {{ error || (loading ? 'Loading schema…' : notice || 'No tables found') }}
    </p>
    <div ref="canvas" class="diagram overflow-auto min-h-0 flex-1" @click.self="selected = ''">
      <div
        class="overflow-hidden"
        :style="{ width: size.w * zoom + 'px', height: size.h * zoom + 'px' }"
      >
        <div
          class="relative origin-top-left"
          :style="{ width: size.w + 'px', height: size.h + 'px', transform: 'scale(' + zoom + ')' }"
        >
          <svg width="100%" height="100%" class="absolute inset-0">
            <path
              v-for="(edge, i) of edges"
              :key="i"
              :d="edge.path"
              fill="none"
              stroke="currentColor"
              :class="edge.active ? 'text-primary-500' : 'opacity-35'"
              stroke-width="1.6"
            >
              <title>{{ edge.title }}</title>
            </path>
          </svg>
          <article
            v-for="node of visible"
            :key="node.name"
            class="absolute rounded-lg app-bg border shadow-sm overflow-hidden"
            :class="selected === node.name ? 'border-primary-500 z-10' : 'app-border'"
            :style="{ left: node.x + 'px', top: node.y + 'px', width: width + 'px' }"
            @click="selected = node.name"
          >
            <header
              class="flex items-center px-3 h-10 gap-2 text-sm border-b app-border bg-neutral-500/5 cursor-grab touch-none select-none"
              @pointerdown="drag($event, node)"
            >
              <i class="ti ti-table opacity-60" /><strong
                class="truncate flex-1"
                :title="node.name"
                >{{ node.name }}</strong
              >
              <button
                :aria-label="'Open ' + node.name"
                @pointerdown.stop
                @click="openTable(data, node.name)"
              >
                <i class="ti ti-arrow-up-right" />
              </button>
            </header>
            <div v-if="node.failed" class="text-xs px-3 py-1">Columns unavailable</div>
            <div
              v-for="col of node.columns"
              :key="col.name"
              class="flex px-3 items-center gap-2 h-[26px] mono text-xs"
            >
              <i
                class="ti w-3"
                :class="
                  col.primaryKey || node.primaryKeys.includes(col.name)
                    ? 'ti-key text-amber-500'
                    : links.some((l) => l.table === node.name && l.columns.includes(col.name))
                      ? 'ti-link text-primary-500'
                      : ''
                "
              />
              <span class="truncate flex-1" :title="col.name">{{ col.name }}</span
              ><span class="opacity-50 truncate max-w-[42%]" :title="col.type">{{ col.type }}</span>
            </div>
          </article>
        </div>
      </div>
    </div>
  </div>
</template>
<style scoped>
.diagram {
  background-image: radial-gradient(var(--app-border-color) 1px, transparent 1px);
  background-size: 18px 18px;
}
</style>
