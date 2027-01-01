<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import Dialog from 'primevue/dialog'
import { useToast } from 'primevue/usetoast'
import { buildPlot, chartSpec, sourceRows, type ChartSpec } from '../../../../types/chart.mts'
import { display, type Snapshot, type Row } from './result-data'
import { describePlot, formatter, numericFields, suggestChart, types } from './chart-options'
import { triggerDataExport } from '@/services/data-export'
import { displayRow } from '@/services/preferences'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useAgentStore } from '@/stores/agent-store'
import { agentSourceKey, selectionAttachment } from '@/services/agent-context'
import ChartCanvas from './ChartCanvas.vue'
import ChartControls from './ChartControls.vue'

const props = defineProps<{
  data: Snapshot
  initial?: ChartSpec
  inline?: boolean
  total?: number
  allRows?: (signal?: AbortSignal) => Promise<Row[]>
}>()
const emit = defineEmits<{ change: [settings: ChartSpec]; close: [] }>()
const agent = useAgentStore()
const source = inject(agentSourceKey, null)
const toast = useToast()
const workspace = useWorkspaceStore()
const expanded = ref(!props.inline)
const all = shallowRef<Row[]>()
const request = new AbortController()
onBeforeUnmount(() => request.abort())
const showAll = ref(false)
const loading = ref(false)
const data = computed(() => ({
  ...props.data,
  rows: (showAll.value && all.value ? all.value : props.data.rows).map(displayRow),
}))
const numbers = computed(() => numericFields(data.value))
function initialSpec() {
  const parsed = chartSpec.strip().safeParse(props.initial)
  return parsed.success ? parsed.data : suggestChart(data.value, numbers.value)
}
const spec = shallowRef(initialSpec())
watch(
  () => props.initial,
  () => {
    spec.value = initialSpec()
  },
)
const canvas = ref<InstanceType<typeof ChartCanvas>>()
const thumbnail = ref<InstanceType<typeof ChartCanvas>>()
const view = ref<'plot' | 'data' | 'rows'>('plot')
const detail = shallowRef({ label: '', rows: [] as Row[] })
const page = ref(0)
const count = computed(() => data.value.rows.length)
const info = computed(() => {
  const sample = props.total != null && count.value < props.total
  const sourceName = showAll.value
    ? data.value.name.replace(/ · page \d+$/i, '') + ' · all pages'
    : data.value.name
  return [
    sourceName,
    count.value.toLocaleString() +
      (sample ? ' of ' + props.total?.toLocaleString() : '') +
      (count.value === 1 && !sample ? ' row' : ' rows'),
  ].join(' · ')
})
const summary = computed(() => describePlot(spec.value))
const result = computed(() => {
  try {
    return { plot: buildPlot(data.value, spec.value) }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Unable to draw this chart.' }
  }
})
const plot = computed(() => result.value.plot)
const coverage = computed(() => {
  const p = plot.value
  if (!p) return ''
  return [
    p.omitted
      ? 'Showing ' + p.points.length + ' of ' + (p.points.length + p.omitted) + ' points'
      : '',
    p.skipped ? p.skipped + ' rows skipped (invalid axes)' : '',
  ]
    .filter(Boolean)
    .join(' · ')
})
const caption = computed(() =>
  [summary.value === spec.value.title ? '' : summary.value, info.value, coverage.value]
    .filter(Boolean)
    .join(' · '),
)
const fmt = computed(() => formatter(spec.value.format))
const extremes = computed(() => {
  const p = plot.value
  if (!p || p.labels.length !== 1 || p.points.length < 2) return []
  const valid = p.points.filter((point) => point.values[0] !== null)
  if (!valid.length) return []
  const max = valid.reduce((best, row) => (row.values[0]! > best.values[0]! ? row : best))
  const min = valid.reduce((best, row) => (row.values[0]! < best.values[0]! ? row : best))
  if (max === min) return []
  return [
    { label: 'Highest', point: max },
    { label: 'Lowest', point: min },
  ].map(({ label, point }) => ({
    label,
    text: point.label + ' · ' + fmt.value.format(point.values[0]!),
    index: p.points.indexOf(point),
  }))
})
const tableColumns = computed(() =>
  view.value === 'rows' ? data.value.columns : [spec.value.x, ...(plot.value?.labels ?? [])],
)
const tableSize = computed(() =>
  view.value === 'rows' ? detail.value.rows.length : (plot.value?.points.length ?? 0),
)
const start = computed(() => page.value * 50)
const table = computed(() =>
  view.value === 'rows'
    ? detail.value.rows
        .slice(start.value, start.value + 50)
        .map((r) => data.value.columns.map((c) => display(r[c])))
    : (plot.value?.points
        .slice(start.value, start.value + 50)
        .map((p) => [p.label, ...p.values.map((n) => (n === null ? '—' : fmt.value.format(n)))]) ??
      []),
)
watch(view, () => (page.value = 0))
watch([spec, data], () => {
  page.value = 0
  if (view.value === 'rows') view.value = 'plot'
})
watch(
  () => [workspace.currentServerId, workspace.currentProjectId],
  () => close(false),
)

function inspect(point: number, series?: number) {
  const p = plot.value
  if (!p) return
  detail.value = {
    label:
      p.points[point].label +
      (series !== undefined && spec.value.splitBy ? ' · ' + p.labels[series] : ''),
    rows: sourceRows(data.value, spec.value, p, point, series),
  }
  page.value = 0
  view.value = 'rows'
  expanded.value = true
}
async function loadAll() {
  if (!props.allRows || loading.value) return
  loading.value = true
  try {
    all.value ??= await props.allRows(request.signal)
    showAll.value = true
  } catch {
    if (request.signal.aborted) return
    toast.add({
      severity: 'error',
      summary: 'Could not load all pages. The current page is still available.',
      life: 3500,
    })
  } finally {
    loading.value = false
  }
}
function close(apply: boolean) {
  if (apply && plot.value && spec.value.title.trim()) emit('change', spec.value)
  else if (props.inline) spec.value = initialSpec()
  expanded.value = false
  view.value = 'plot'
  if (!props.inline) emit('close')
}
function rename(event: Event) {
  const input = event.target as HTMLInputElement
  const title = input.value.trim()
  if (title) spec.value = { ...spec.value, title }
  else input.value = spec.value.title
}
function plottedValues(csv: boolean) {
  const p = plot.value!
  const safe = (s: string) =>
    csv && /^[=+@\-\t\r]/.test(s) && !Number.isFinite(Number(s)) ? "'" + s : s
  const columns: string[] = []
  for (const field of [spec.value.x, ...p.labels]) {
    let c = safe(field || '(empty)')
    while (columns.includes(c)) c += ' (series)'
    columns.push(c)
  }
  const rows = p.points.map((point) =>
    Object.fromEntries(
      columns.map((c, i) => [c, i === 0 ? safe(point.label) : point.values[i - 1]]),
    ),
  )
  return { columns, rows }
}
function exportCsv() {
  if (!plot.value) return
  triggerDataExport('csv', { fileBaseName: spec.value.title, ...plottedValues(true) })
}
function ask() {
  if (!source || !plot.value) return
  try {
    const { rows, columns } =
      view.value === 'rows'
        ? { rows: detail.value.rows, columns: data.value.columns }
        : plottedValues(false)
    const cells = selectionAttachment(columns, rows.length, (r, c) => rows[r][columns[c]])
    agent.add(source(), cells)
    if (agent.error) throw new Error(agent.error)
    close(true)
  } catch (e) {
    toast.add({
      severity: 'warn',
      summary: 'Could not attach rows',
      detail: e instanceof Error ? e.message : 'Select fewer rows.',
      life: 4000,
    })
  }
}
</script>
<template>
  <div v-if="inline" class="chart-card rounded-xl border app-border min-w-0 p-3">
    <div class="flex items-start gap-2">
      <div class="min-w-0 flex-1">
        <h3 class="font-semibold break-words">{{ spec.title }}</h3>
        <div v-if="summary !== spec.title" class="text-xs opacity-60 break-words mt-1">
          {{ summary }}
        </div>
      </div>
      <button
        v-if="plot"
        class="action"
        title="Download PNG"
        aria-label="Download PNG"
        @click="thumbnail?.download(caption)"
      >
        <i class="ti ti-photo-down" />
      </button>
      <button
        class="action"
        title="Expand and edit"
        aria-label="Edit chart"
        @click="expanded = true"
      >
        <i class="ti ti-arrows-maximize" />
      </button>
    </div>
    <ChartCanvas
      v-if="plot"
      ref="thumbnail"
      class="mt-4 h-56"
      :spec="spec"
      :plot="plot"
      compact
      @inspect="inspect"
    />
    <p v-else class="my-4 text-xs">{{ result.error }}</p>
    <div class="flex items-center gap-2 pt-3 text-[11px]">
      <span class="min-w-0 flex-1 opacity-65 break-words">{{ info }} {{ coverage }}</span>
      <button class="action" @click="expanded = true">
        <i class="ti ti-adjustments-horizontal" />Edit
      </button>
    </div>
  </div>
  <Dialog
    :visible="expanded"
    modal
    maximizable
    :draggable="false"
    :style="{ width: '68rem', maxWidth: '96vw', height: 'min(50rem,92dvh)' }"
    :pt="{
      content: { class: '!p-0 flex flex-col flex-1 min-h-0' },
      header: { class: '!py-3 !px-4 border-b app-border' },
    }"
    aria-label="Chart editor"
    @update:visible="close(false)"
  >
    <template #header>
      <div class="chart-title flex min-w-0 gap-2 items-center flex-1 mr-3">
        <i class="ti text-primary-500 text-xl" :class="'ti-' + types[spec.kind][1]" />
        <input
          aria-label="Chart title"
          maxlength="160"
          class="min-w-0 w-full font-semibold text-base px-2 py-1 bg-transparent rounded-md hover:bg-neutral-500/10 focus:outline-primary-500"
          :value="spec.title"
          @change="rename"
        />
      </div>
    </template>
    <div class="editor app-bg">
      <div class="panels">
        <section class="stage">
          <div class="flex items-center flex-wrap gap-1.5">
            <div class="flex gap-0.5 p-0.5 bg-neutral-500/10 rounded-lg mr-auto">
              <button class="action" :aria-pressed="view === 'plot'" @click="view = 'plot'">
                <i class="ti ti-chart-area-line" />Chart
              </button>
              <button class="action" :aria-pressed="view === 'data'" @click="view = 'data'">
                <i class="ti ti-table" />Values
              </button>
            </div>
            <button
              v-if="source && agent.available && plot && view !== 'rows'"
              class="action"
              title="Attach plotted values to chat"
              @click="ask"
            >
              <i class="ti ti-sparkles" />Attach values
            </button>
            <button
              type="button"
              class="action"
              :disabled="!plot"
              aria-label="Export chart CSV"
              title="Export plotted values"
              @click="exportCsv"
            >
              <i class="ti ti-table-export" />CSV
            </button>
            <button
              v-if="view === 'plot'"
              class="action"
              :disabled="!plot"
              aria-label="Export chart PNG"
              @click="canvas?.download(caption)"
            >
              <i class="ti ti-photo-down" />PNG
            </button>
          </div>
          <div class="flex items-center gap-2 flex-wrap">
            <span
              v-if="view === 'rows' || summary !== spec.title"
              class="font-semibold text-sm break-words min-w-0 flex-1 line-clamp-2"
              :title="summary"
              >{{ view === 'rows' ? detail.label : summary }}</span
            >
            <template v-else-if="plot">
              <span class="text-xs opacity-60 mr-auto"
                >{{ plot.points.length }} {{ plot.points.length === 1 ? 'point' : 'points' }} ·
                {{ plot.labels.length }} series</span
              >
              <button
                v-for="item in extremes"
                :key="item.label"
                class="action min-w-0 max-w-[38%] bg-neutral-500/5"
                :title="item.text"
                @click="inspect(item.index)"
              >
                <span class="opacity-60">{{ item.label }}</span
                ><span class="truncate">{{ item.text }}</span
                ><i class="ti ti-arrow-up-right opacity-60" />
              </button>
            </template>
            <template v-if="view === 'rows'">
              <button
                v-if="source && agent.available && detail.rows.length"
                class="action"
                @click="ask"
              >
                <i class="ti ti-sparkles" />Attach rows to chat
              </button>
              <button class="action" @click="view = 'plot'">
                <i class="ti ti-arrow-left" />Back to chart
              </button>
            </template>
          </div>
          <div
            v-if="!plot"
            class="flex flex-col items-center justify-center px-6 gap-3 text-center flex-1"
          >
            <i class="ti ti-chart-bar-off text-3xl opacity-50" />
            <p class="opacity-75">{{ result.error }}</p>
            <button class="action" @click="spec = suggestChart(data, numbers)">
              Auto configure
            </button>
          </div>
          <ChartCanvas
            v-else-if="view === 'plot'"
            class="flex-1 min-h-0"
            ref="canvas"
            :spec="spec"
            :plot="plot"
            @inspect="inspect"
          />
          <div v-else class="flex-1 min-h-0 overflow-auto border app-border rounded-lg">
            <table class="text-xs text-left w-full whitespace-nowrap">
              <thead class="sticky top-0 app-bg">
                <tr>
                  <th v-for="(c, i) in tableColumns" :key="i">{{ c }}</th>
                  <th v-if="view === 'data'">Source rows</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, i) in table" :key="i">
                  <td v-for="(v, j) in row" :key="j" class="mono max-w-80 truncate" :title="v">
                    {{ v }}
                  </td>
                  <td v-if="view === 'data'">
                    <button class="action" @click="inspect(start + i)">
                      {{ plot.points[start + i].rows.length }} <i class="ti ti-arrow-up-right" />
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="flex flex-wrap gap-2 items-center text-xs">
            <span v-if="view === 'plot'" class="opacity-60"
              ><i class="ti ti-click" /> Click a data point to inspect its rows</span
            >
            <template v-else>
              <span class="opacity-70"
                >{{ tableSize ? start + 1 : 0 }}–{{ Math.min(tableSize, start + 50) }} of
                {{ tableSize }}</span
              >
              <button class="action" :disabled="!page" aria-label="Previous page" @click="page--">
                <i class="ti ti-chevron-left" />
              </button>
              <button
                class="action"
                :disabled="start + 50 >= tableSize"
                aria-label="Next page"
                @click="page++"
              >
                <i class="ti ti-chevron-right" />
              </button>
            </template>
            <span v-if="coverage" class="ml-auto opacity-70">{{ coverage }}</span>
          </div>
        </section>
        <ChartControls class="controls" v-model="spec" :numbers="numbers" :columns="data.columns" />
      </div>
      <footer class="flex flex-wrap gap-2 items-center px-4 py-3 border-t app-border">
        <span class="truncate min-w-0 flex-1 opacity-70 text-xs" :title="info">{{ info }}</span>
        <button
          v-if="allRows && !showAll && total && count < total"
          title="Load all matching rows into memory"
          class="action"
          :disabled="loading"
          @click="loadAll"
        >
          {{ loading ? 'Loading…' : 'Load all pages' }}
        </button>
        <button v-if="showAll" class="action" @click="showAll = false">Current page</button>
        <button class="action" @click="spec = suggestChart(data, numbers)">
          <i class="ti ti-wand" />Auto
        </button>
        <button class="action" @click="close(false)">Cancel</button>
        <button class="action apply" :disabled="!plot" @click="close(true)">
          {{ inline ? 'Apply changes' : 'Done' }}
        </button>
      </footer>
    </div>
  </Dialog>
</template>
<style scoped>
.editor {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  min-height: 0;
  flex: 1;
  font-size: 13px;
}
.panels {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 278px;
  min-height: 0;
  flex: 1;
}
.controls {
  overflow: auto;
  background: rgb(120 120 130/0.035);
  border-left: 1px solid var(--app-border-color);
}
.stage {
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding: 20px;
  min-height: 0;
  min-width: 0;
}
.action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: 6px;
  padding: 6px 9px;
  min-height: 28px;
  cursor: pointer;
  font-size: 12px;
  line-height: 1.4;
  font-weight: 500;
  white-space: nowrap;
}
.action i {
  font-size: 15px;
}
.action:hover:not(:disabled) {
  background: rgb(120 120 130/0.11);
}
.action:disabled {
  opacity: 0.4;
  cursor: default;
}
.action[aria-pressed='true'] {
  background: var(--app-bg);
  box-shadow: 0 1px 3px #0001;
}
.action.apply {
  background: var(--p-primary-color);
  color: var(--p-primary-contrast-color, white);
  padding-inline: 16px;
}
.action.apply:hover:not(:disabled) {
  background: color-mix(in srgb, var(--p-primary-color) 90%, black);
}
th,
td {
  padding: 9px 12px;
  border-bottom: 1px solid var(--app-border-color);
}
td {
  user-select: text;
}
td .action {
  padding: 1px 6px;
  min-height: 20px;
  color: var(--p-primary-color);
}
tr:hover td {
  background: rgb(120 120 130/0.05);
}
@container (max-width:740px) {
  .panels {
    display: flex;
    flex-direction: column;
    overflow: auto;
  }
  .stage {
    flex: none;
    height: clamp(340px, 55vh, 510px);
    gap: 10px;
    padding: 14px;
  }
  .controls {
    overflow: visible;
    border-left: 0;
    border-top: 1px solid var(--app-border-color);
  }
}
</style>
