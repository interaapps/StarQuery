<script setup lang="ts">
import { blocks, kinds, isLocal } from '../../../../types/flow-blocks.mts'
import { computed, ref, nextTick, shallowRef, watch } from 'vue'
import {
  VueFlow,
  Background,
  Handle,
  Position,
  setupVueFlow,
  MarkerType,
  type Node,
  type Edge,
  type Connection,
} from '@xyflow/vue'
import '@xyflow/vue/base.css'
import {
  arrangeFlow,
  upstream,
  tests,
  type Workflow,
  type Step,
  maxSteps,
} from '../../../../types/workflows.mts'
import { icons, kindNames, useWorkflows, makeStep } from './workspace'
import { uid } from '../interfaces/model'
type Point = { x: number; y: number }
type Kind = Step['kind']
type Block = Node<
  { kind: Kind | 'start'; title: string; subtitle: string; icon: string; unlinked: boolean },
  'block'
>
const doc = defineModel<Workflow>('doc', { required: true })
const selected = defineModel<string>({ required: true })
const emit = defineEmits<{ error: [message: string] }>()
const flows = useWorkflows()
const { fitView, screenToFlowPosition, zoomIn, zoomOut } = setupVueFlow<Block>()
const nodes = shallowRef<Block[]>([])
const palette = ref(false),
  search = ref('')
const favorites: Kind[] = ['sql', 'table', 'variable', 'branch']
const groups = computed(() =>
  [...new Set(kinds.map((k) => blocks[k][2]))]
    .map((group) => ({
      group,
      items: kinds.filter(
        (k) =>
          blocks[k][2] === group &&
          (
            group +
            ' ' +
            kindNames[k] +
            ' ' +
            flows.sources
              .filter((s) => flows.accepts(k, s))
              .map((s) => s.name + ' ' + s.type)
              .join(' ') +
            (k === 'sql'
              ? ' mysql mariadb postgres postgresql cockroachdb sqlite duckdb mssql sql server clickhouse oracle cassandra'
              : '')
          )
            .toLowerCase()
            .includes(search.value.trim().toLowerCase()),
      ),
    }))
    .filter((g) => g.items.length),
)
const operators = {
  rows: '',
  empty: '',
  equals: '=',
  not: '≠',
  contains: 'contains',
  greater: '>',
  less: '<',
}
const tones = {
  Database: '#548fe9',
  Logic: '#a778ec',
  Transform: '#16a58c',
  MongoDB: '#29a66e',
  HTTP: '#178caa',
  Convex: '#e18043',
  Redis: '#e66565',
  Elasticsearch: '#359bc8',
  'S3 / MinIO': '#d99c36',
}
function color(k: Kind | 'start') {
  return k === 'start' ? 'var(--p-primary-color)' : tones[blocks[k][2]]
}
const steps = computed(() => doc.value.steps)
const current = computed(() => steps.value.find((s) => s.id === selected.value))
const fitOptions = { maxZoom: 1.04, padding: { x: 32, y: 74 } }
const start = { x: 0, y: 0 }
const pos = (s: Step) => s.position ?? { x: 280 * (steps.value.indexOf(s) + 1), y: 0 }
const blockData = computed<Block[]>(() => [
  {
    id: 'start',
    type: 'block',
    position: doc.value.trigger ?? start,
    data: {
      kind: 'start',
      title: 'On demand',
      subtitle: 'Workspace or button',
      icon: 'bolt',
      unlinked: false,
    },
  },
  ...steps.value.map((s): Block => {
    const p = s.predicate
    const subtitle = p
      ? p.field && !['rows', 'empty'].includes(p.test)
        ? p.field + ' ' + operators[p.test] + ' ' + p.value
        : tests[p.test]
      : isLocal(s.kind)
        ? [
            s.kind === 'variable' ? ':' + s.query : (s.op ?? ''),
            s.kind === 'variable' ? s.payload : s.query,
          ]
            .filter(Boolean)
            .join(' · ') || blocks[s.kind][2]
        : (flows.sources.find((d) => d.id === s.source)?.name ?? 'Choose datasource')
    return {
      id: s.id,
      type: 'block',
      position: pos(s),
      data: {
        kind: s.kind,
        title: s.name || kindNames[s.kind],
        subtitle: s.each ? '↻ ' + subtitle : subtitle,
        icon: icons[s.kind],
        unlinked: !s.from,
      },
    }
  }),
])
watch(
  blockData,
  (items) => {
    nodes.value = items.map((n) => ({
      ...nodes.value.find((old) => old.id === n.id),
      ...n,
      position: { ...n.position },
    }))
  },
  { immediate: true },
)
const wires = computed<Edge[]>(() =>
  steps.value.flatMap((s) => {
    if (!s.from) return []
    const stroke =
      s.from.port === 'yes'
        ? '#20a779'
        : s.from.port === 'no'
          ? '#ec875a'
          : s.id === selected.value
            ? 'var(--p-primary-color)'
            : '#92939f'
    return [
      {
        id: 'in-' + s.id,
        source: s.from.step,
        sourceHandle: s.from.port,
        target: s.id,
        targetHandle: 'in',
        type: 'default',
        style: { stroke, strokeWidth: 2 },
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
        interactionWidth: 24,
      },
    ]
  }),
)
function dragged(e: { nodes: Block[] }) {
  for (const n of e.nodes) {
    const position = { ...n.position }
    if (n.id === 'start') doc.value.trigger = position
    else {
      const s = steps.value.find((s) => s.id === n.id)
      if (s) s.position = position
    }
  }
}
function connect(c: Connection) {
  const target = steps.value.find((s) => s.id === c.target)
  if (!target || target.id === c.source) return
  const prev = target.from
  target.from = {
    step: c.source,
    port: c.sourceHandle === 'yes' ? 'yes' : c.sourceHandle === 'no' ? 'no' : 'next',
  }
  try {
    upstream(steps.value, target)
  } catch {
    target.from = prev
    emit('error', 'A connection cannot loop back on itself.')
    return
  }
  selected.value = target.id
  emit('error', '')
}
function fit() {
  void nextTick(() => {
    void fitView({ ...fitOptions, duration: 200 })
  })
}
function attach(step: Step, point?: Point) {
  if (steps.value.length >= maxSteps) return
  const parent = current.value
  const base = parent ? pos(parent) : (doc.value.trigger ?? start)
  const position = point ?? { x: base.x + 284, y: base.y }
  if (!point) {
    while (
      steps.value.some(
        (s) => Math.abs(pos(s).x - position.x) < 220 && Math.abs(pos(s).y - position.y) < 98,
      )
    )
      position.y += 144
  }
  step.position = position
  if (point && steps.value.length) step.from = undefined
  else if (parent)
    step.from = {
      step: parent.id,
      port:
        parent.kind === 'branch'
          ? steps.value.some((s) => s.from?.step === parent.id && s.from.port === 'yes')
            ? 'no'
            : 'yes'
          : 'next',
    }
  if (step.kind === 'branch' && step.from?.step === 'start')
    step.predicate = { test: 'equals', field: 'status', value: '' }
  steps.value.push(step)
  selected.value = step.id
  emit('error', '')
  if (!point) fit()
}
function add(kind: Kind, point?: Point) {
  palette.value = false
  search.value = ''
  const source = flows.sources.find((s) => flows.accepts(kind, s))
  const block = makeStep(kind, source?.id)
  const count = steps.value.filter((s) => s.kind === kind).length
  if (count) block.name += ' ' + (count + 1)
  if (kind === 'variable') block.query = 'var' + (count + 1)
  attach(block, point)
}
function duplicate() {
  if (!current.value) return
  const copy = JSON.parse(JSON.stringify(current.value))
  attach({ ...copy, id: uid(), name: copy.name.slice(0, 115) + ' copy' })
}
const mime = 'application/x-starquery-block'
function drag(event: DragEvent, kind: Kind) {
  if (!event.dataTransfer) return
  event.dataTransfer.setData(mime, kind)
  event.dataTransfer.effectAllowed = 'copy'
}
function drop(event: DragEvent) {
  const kind = event.dataTransfer?.getData(mime) as Kind
  if (!kinds.includes(kind)) return
  const point = screenToFlowPosition({ x: event.clientX, y: event.clientY })
  add(kind, { x: point.x - 100, y: point.y - 40 })
}
function arrange() {
  arrangeFlow(doc.value)
  fit()
}
defineExpose({ duplicate, fit })
</script>
<template>
  <div class="canvas" @keydown.esc.stop="palette = false" @dragover.prevent @drop.prevent="drop">
    <VueFlow
      @pointerdown="palette = false"
      v-model:nodes="nodes"
      :edges="wires"
      :delete-key-code="null"
      :min-zoom="0.09"
      :max-zoom="1.8"
      :fit-view-options="fitOptions"
      fit-view
      :connection-radius="30"
      @connect="connect"
      @node-drag-stop="dragged"
      @node-click="selected = $event.node.id"
      @edge-click="selected = $event.edge.target"
      @pane-click="selected = 'start'"
    >
      <Background
        :gap="20"
        :size="1.3"
        color="color-mix(in srgb,var(--p-text-color) 20%,transparent)"
      />
      <template #node-block="{ data, id }">
        <div
          class="block-node"
          :data-block="id"
          :class="{ active: selected === id, missing: data.unlinked }"
          :style="{ '--tint': color(data.kind) }"
        >
          <Handle v-if="id !== 'start'" id="in" type="target" :position="Position.Left" />
          <i class="ti emblem" :class="'ti-' + data.icon" />
          <div class="min-w-0 flex-1 text-left">
            <strong class="block truncate" :title="data.title">{{ data.title }}</strong>
            <span class="block truncate text-[11px] mt-1 opacity-70" :title="data.subtitle">{{
              data.unlinked ? 'Connect input' : data.subtitle
            }}</span>
          </div>
          <template v-if="data.kind === 'branch'">
            <span class="port yes">Yes</span><span class="port no">No</span>
            <Handle
              id="yes"
              type="source"
              :position="Position.Right"
              style="top: 28%; --port: #20a779"
            />
            <Handle
              id="no"
              type="source"
              :position="Position.Right"
              style="top: 72%; --port: #ec875a"
            />
          </template>
          <Handle v-else id="next" type="source" :position="Position.Right" />
        </div>
      </template>
    </VueFlow>
    <div class="palette app-bg">
      <button
        class="if-btn if-primary"
        @click="palette = !palette"
        aria-label="All blocks"
        :aria-expanded="palette"
      >
        <i class="ti ti-plus" />Blocks
      </button>
      <button
        class="quick-block"
        v-for="k in favorites"
        :key="k"
        draggable="true"
        :disabled="steps.length >= maxSteps"
        :title="'Drag to canvas or click to append ' + kindNames[k]"
        @dragstart="drag($event, k)"
        @click="add(k)"
      >
        <i class="ti text-base" :class="'ti-' + icons[k]" :style="{ color: color(k) }" />{{
          kindNames[k]
        }}
      </button>
    </div>
    <aside v-if="palette" class="block-list app-bg">
      <div class="sticky top-0 app-bg p-2">
        <input
          autofocus
          v-model="search"
          placeholder="Find a block or datasource…"
          aria-label="Find block"
        />
      </div>
      <p v-if="!groups.length" class="text-xs px-3 py-2 opacity-70">No matching blocks</p>
      <div v-for="g in groups" :key="g.group" class="px-2 pb-2">
        <h4 class="p-2">{{ g.group }}</h4>
        <button
          v-for="k in g.items"
          :key="k"
          draggable="true"
          :disabled="steps.length >= maxSteps"
          @dragstart="drag($event, k)"
          @click="add(k)"
        >
          <i class="ti text-base" :class="'ti-' + icons[k]" :style="{ color: color(k) }" />{{
            kindNames[k]
          }}<i class="ti ti-grip-vertical opacity-40 ml-auto" />
        </button>
      </div>
    </aside>
    <div
      v-if="!steps.length"
      class="pointer-events-none absolute bottom-16 inset-x-4 text-center text-xs opacity-70"
    >
      Drag a block here or click a tool to start
    </div>
    <div class="tools app-bg">
      <button title="Zoom out" aria-label="Zoom out" @click="zoomOut()">
        <i class="ti ti-minus" />
      </button>
      <button title="Zoom in" aria-label="Zoom in" @click="zoomIn()">
        <i class="ti ti-plus" />
      </button>
      <button title="Fit view" aria-label="Fit view" @click="fit">
        <i class="ti ti-focus-2" />
      </button>
      <button title="Auto arrange" aria-label="Auto arrange" @click="arrange">
        <i class="ti ti-layout-distribute-horizontal" />
      </button>
    </div>
  </div>
</template>
<style scoped>
.canvas {
  position: relative;
  min-width: 0;
  min-height: 0;
  isolation: isolate;
  background: color-mix(in srgb, var(--app-bg) 95%, #888);
}
.canvas :deep(.vue-flow) {
  --xy-background-color: transparent;
  --xy-connectionline-stroke: var(--p-primary-color);
  --xy-connectionline-stroke-width: 2;
}
.block-node {
  width: 212px;
  height: 80px;
  padding: 13px 15px;
  display: flex;
  align-items: center;
  gap: 11px;
  border: 1px solid var(--app-border-color);
  border-radius: 14px;
  background: var(--app-bg);
  color: var(--p-text-color);
  box-shadow: 0 3px 8px #0000000c;
  font-size: 13px;
  position: relative;
}
.block-node:has(.port) {
  padding-right: 40px;
}
.block-node.active {
  border-color: var(--tint);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--tint) 18%, transparent);
}
.block-node.missing {
  border: 1.5px dashed #e69742;
}
.emblem {
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  border-radius: 10px;
  font-size: 21px;
  color: var(--tint);
  background: color-mix(in srgb, var(--tint) 12%, transparent);
}
.port {
  position: absolute;
  right: 13px;
  font-size: 10px;
  font-weight: 600;
  transform: translateY(-50%);
}
.yes {
  top: 28%;
  color: #20a779;
}
.no {
  top: 72%;
  color: #ec875a;
}
.block-node :deep(.vue-flow__handle) {
  width: 15px;
  height: 15px;
  border-radius: 50%;
  border: 3px solid var(--app-bg);
  background: var(--port, var(--tint));
  box-shadow: 0 0 0 1px var(--port, var(--tint));
}
.block-node :deep(.vue-flow__handle:hover) {
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--tint) 30%, transparent);
}
.block-list {
  position: absolute;
  z-index: 3;
  top: 66px;
  left: 16px;
  max-height: calc(100% - 82px);
  width: min(252px, calc(100% - 32px));
  overflow: auto;
  border: 1px solid var(--app-border-color);
  border-radius: 12px;
  box-shadow: 0 12px 36px #0002;
}
.block-list button[draggable] {
  width: 100%;
  justify-content: flex-start;
}
.canvas {
  container-type: inline-size;
}
@container (max-width:540px) {
  .canvas .palette .quick-block {
    display: none;
  }
}
.palette,
.tools {
  display: flex;
  gap: 3px;
  position: absolute;
  left: 16px;
  border: 1px solid var(--app-border-color);
  border-radius: 12px;
  padding: 5px;
  box-shadow: 0 2px 6px #0001;
}
.palette {
  top: 16px;
  flex-wrap: wrap;
  right: auto;
  max-width: calc(100% - 32px);
}
.tools {
  bottom: 16px;
}
.canvas button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: 7px;
  padding: 7px 10px;
  font-size: 12px;
  font-weight: 550;
  cursor: pointer;
}
.canvas button[draggable] {
  cursor: grab;
}
.canvas button:hover {
  background: var(--if-hover);
}
.tools button {
  font-size: 16px;
  padding: 6px 8px;
}
</style>
