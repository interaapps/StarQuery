<script setup lang="ts">
import { computed } from 'vue'
import {
  aggregates,
  buckets,
  canStack,
  circular,
  formats,
  kinds,
  maxSeries,
  orders,
  palettes,
  type ChartKind,
  type ChartSpec,
} from '../../../../types/chart.mts'
import { aggregationNames, autoTitle, colorSets, sortNames, types } from './chart-options'
const props = defineProps<{ columns: string[]; numbers: string[] }>()
const spec = defineModel<ChartSpec>({ required: true })
const histogram = computed(() => spec.value.kind === 'histogram')
const scatter = computed(() => spec.value.kind === 'scatter')
const multi = computed(() => !circular(spec.value.kind) && !scatter.value && !histogram.value)
const measures = computed(() =>
  spec.value.aggregate === 'distinct' ? props.columns : props.numbers,
)
const extra = computed(() =>
  measures.value.filter((c) => c !== spec.value.y && !spec.value.series?.includes(c)),
)
function commit(next: ChartSpec) {
  if (spec.value.title === autoTitle(spec.value)) next.title = autoTitle(next)
  spec.value = next
}
function update(patch: Partial<ChartSpec>) {
  const next = { ...spec.value, ...patch }
  if (next.kind === 'histogram') {
    commit({
      title: next.title,
      x: props.numbers.includes(next.x) ? next.x : props.numbers[0],
      kind: 'histogram',
      bins: next.bins,
      palette: next.palette,
    })
    return
  }
  if (next.x === next.splitBy) next.splitBy = undefined
  if (patch.x && patch.x !== spec.value.x) next.bucket = undefined
  if (next.kind === 'scatter') {
    if (!props.numbers.includes(next.x)) next.x = props.numbers[0]
    next.aggregate = 'none'
    if (patch.kind) next.order = 'input'
    if (next.x === next.y && props.numbers.length > 1) next.y = undefined
  }
  if (next.aggregate === 'none' || !next.aggregate) {
    next.splitBy = undefined
    next.bucket = undefined
  }
  if (next.aggregate === 'count') {
    next.y = undefined
    next.series = undefined
  } else if (next.aggregate !== 'distinct') {
    if (!next.y || !props.numbers.includes(next.y))
      next.y = props.numbers.find((c) => c !== next.x) ?? props.numbers[0]
    next.series = next.series?.filter((c) => props.numbers.includes(c) && c !== next.y)
    if (!next.y) next.aggregate = 'count'
  } else if (!next.y) next.y = props.columns.find((c) => c !== next.x) ?? next.x
  if (circular(next.kind) || next.kind === 'scatter') {
    next.splitBy = undefined
    next.series = undefined
  }
  if (!canStack(next.kind) || (!next.series?.length && !next.splitBy)) next.stacked = undefined
  if (next.kind !== 'scatter' && next.aggregate === 'distinct')
    next.series = next.series?.filter((c) => c !== next.y)
  commit(next)
}
function changeType(kind: ChartKind) {
  if (kind === spec.value.kind) return
  const wasHistogram = histogram.value
  update({ kind, bins: undefined, ...(wasHistogram ? { aggregate: 'count' } : {}) })
}
function value(e: Event) {
  return (e.target as HTMLSelectElement).value
}
function addSeries(e: Event) {
  const column = value(e)
  if (column) update({ series: [...(spec.value.series ?? []), column] })
  ;(e.target as HTMLSelectElement).value = ''
}
function bucket(e: Event) {
  const interval = value(e) as ChartSpec['bucket']
  update({
    bucket: interval,
    order: 'x_asc',
    aggregate:
      spec.value.aggregate && spec.value.aggregate !== 'none'
        ? spec.value.aggregate
        : spec.value.y
          ? 'sum'
          : 'count',
  })
}
function breakdown(e: Event) {
  const splitBy = value(e) || undefined
  update({
    splitBy,
    aggregate:
      spec.value.aggregate && spec.value.aggregate !== 'none'
        ? spec.value.aggregate
        : spec.value.y
          ? 'sum'
          : 'count',
  })
}
</script>
<template>
  <aside class="chart-controls text-xs">
    <h4>Chart type</h4>
    <div class="grid grid-cols-4 gap-1">
      <button
        v-for="k in kinds"
        :key="k"
        type="button"
        class="kind"
        :disabled="
          (k === 'histogram' && !numbers.length) || (k === 'scatter' && numbers.length < 2)
        "
        :aria-label="types[k][0]"
        :aria-pressed="spec.kind === k"
        @click="changeType(k)"
      >
        <i :class="['ti text-lg', 'ti-' + types[k][1], { 'rotate-90': k === 'horizontal' }]" />
        {{ types[k][0] }}
      </button>
    </div>
    <h4>Data</h4>
    <label
      >{{ histogram ? 'Distribution' : scatter ? 'X axis' : 'Group / X axis' }}
      <select aria-label="X axis" :value="spec.x" @change="update({ x: value($event) })">
        <option v-for="c in histogram || scatter ? numbers : columns" :key="c" :value="c">
          {{ c }}
        </option>
      </select>
    </label>
    <label v-if="histogram"
      >Bins
      <input
        type="number"
        aria-label="Bins"
        placeholder="Automatic"
        min="2"
        max="80"
        :value="spec.bins"
        @change="
          update({
            bins: value($event)
              ? Math.min(80, Math.max(2, Math.round(Number(value($event)))))
              : undefined,
          })
        "
      />
    </label>
    <template v-else>
      <div v-if="!scatter" class="pair">
        <label
          >Aggregation
          <select
            aria-label="Aggregation"
            :value="spec.aggregate ?? 'none'"
            @change="update({ aggregate: value($event) as ChartSpec['aggregate'] })"
          >
            <option
              v-for="a in aggregates"
              :key="a"
              :value="a"
              :disabled="!numbers.length && !['count', 'distinct'].includes(a)"
            >
              {{ aggregationNames[a] }}
            </option>
          </select>
        </label>
        <label
          >Time interval
          <select
            aria-label="Time interval"
            class="capitalize"
            :value="spec.bucket ?? 'none'"
            @change="bucket"
          >
            <option v-for="b in buckets" :key="b" :value="b">
              {{ b === 'none' ? 'None' : b }}
            </option>
          </select>
        </label>
      </div>
      <template v-if="spec.aggregate !== 'count'">
        <label
          >{{ scatter ? 'Y axis' : 'Measure / Y axis' }}
          <select aria-label="Y axis" :value="spec.y" @change="update({ y: value($event) })">
            <option v-for="c in measures" :key="c" :value="c">{{ c }}</option>
          </select>
        </label>
        <button
          v-for="c in spec.series"
          :key="c"
          type="button"
          class="chip"
          :aria-label="'Remove ' + c"
          @click="update({ series: spec.series?.filter((f) => f !== c) })"
        >
          <span class="truncate">{{ c }}</span
          ><i class="ti ti-x" />
        </button>
        <select
          v-if="
            multi && !spec.splitBy && extra.length && (spec.series?.length ?? 0) < maxSeries - 1
          "
          aria-label="Add measure"
          class="extra"
          value=""
          @change="addSeries"
        >
          <option value="">+ Add measure</option>
          <option v-for="c in extra" :key="c" :value="c">{{ c }}</option>
        </select>
      </template>
      <label v-if="multi && !spec.series?.length"
        >Split by
        <select aria-label="Split by" :value="spec.splitBy ?? ''" @change="breakdown">
          <option value="">No breakdown</option>
          <option v-for="c in columns.filter((c) => c !== spec.x)" :key="c" :value="c">
            {{ c }}
          </option>
        </select>
      </label>
      <label v-if="canStack(spec.kind) && (spec.series?.length || spec.splitBy)" class="stack">
        <input
          type="checkbox"
          :checked="!!spec.stacked"
          @change="update({ stacked: !spec.stacked })"
        />Stack series
      </label>
      <div class="pair order">
        <label
          >Order
          <select
            aria-label="Order"
            :value="spec.order ?? (spec.bucket && spec.bucket !== 'none' ? 'x_asc' : 'input')"
            @change="update({ order: value($event) as ChartSpec['order'] })"
          >
            <option v-for="o in orders" :key="o" :value="o">{{ sortNames[o] }}</option>
          </select>
        </label>
        <label
          >Limit
          <input
            type="number"
            aria-label="Limit"
            min="1"
            max="2000"
            placeholder="Auto"
            :value="spec.limit"
            @change="
              update({
                limit: value($event)
                  ? Math.min(2000, Math.max(1, Math.round(Number(value($event)))))
                  : undefined,
              })
            "
          />
        </label>
      </div>
    </template>
    <h4>Appearance</h4>
    <label v-if="!histogram"
      >Number format
      <select
        aria-label="Number format"
        class="capitalize"
        :value="spec.format ?? 'number'"
        @change="update({ format: value($event) as ChartSpec['format'] })"
      >
        <option v-for="f in formats" :key="f" :value="f">{{ f }}</option>
      </select>
    </label>
    <div class="grid grid-cols-4 gap-1">
      <button
        v-for="p in palettes"
        :key="p"
        class="swatch"
        type="button"
        :title="p"
        :aria-label="p + ' palette'"
        :aria-pressed="(spec.palette ?? 'berry') === p"
        @click="update({ palette: p })"
      >
        <span
          v-for="color in colorSets[p].slice(0, 4)"
          :key="color"
          :style="{ background: color }"
        />
      </button>
    </div>
  </aside>
</template>
<style scoped>
.chart-controls {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  min-width: 0;
}
h4 {
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  opacity: 0.65;
}
h4:not(:first-child) {
  border-top: 1px solid var(--app-border-color);
  padding-top: 12px;
  margin-top: 1px;
}
button {
  cursor: pointer;
}
.kind,
.swatch {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 7px 0;
  border-radius: 8px;
  font-size: 10px;
  flex-direction: column;
  border: 1px solid transparent;
}
button:disabled {
  opacity: 0.35;
  cursor: default;
}
button:not(:disabled):hover {
  background: rgb(120 120 130/0.08);
}
button[aria-pressed='true'] {
  color: var(--p-primary-color);
  border-color: color-mix(in srgb, currentColor 38%, transparent);
  background: color-mix(in srgb, currentColor 9%, transparent);
}
label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-weight: 500;
  min-width: 0;
  font-size: 11px;
}
.stack {
  flex-direction: row;
  align-items: center;
  accent-color: var(--p-primary-color);
}
select,
input:not([type='checkbox']) {
  background: var(--app-bg);
  color: inherit;
  border: 1px solid var(--app-border-color);
  font-size: 12px;
  border-radius: 7px;
  padding: 6px;
  min-width: 0;
  width: 100%;
  font-weight: 400;
}
select {
  cursor: pointer;
}
select:focus,
input:focus {
  outline: 1px solid var(--p-primary-color);
}
.pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.order {
  grid-template-columns: minmax(0, 1fr) 74px;
}
.swatch {
  flex-direction: row;
  gap: 0;
}
.swatch span {
  height: 13px;
  width: 19%;
}
.swatch span:first-child {
  border-radius: 4px 0 0 4px;
}
.swatch span:last-child {
  border-radius: 0 4px 4px 0;
}
.chip {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  background: rgb(120 120 130/0.09);
  padding: 6px 8px;
  border-radius: 6px;
}
.extra {
  color: var(--p-primary-color);
  border-style: dashed;
}
</style>
