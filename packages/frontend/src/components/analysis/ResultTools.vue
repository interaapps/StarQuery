<script setup lang="ts">
import { computed, defineAsyncComponent, ref, shallowRef, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Select from 'primevue/select'
import type { ChartSpec } from '../../../../types/chart.mts'
import { compare, display, type Snapshot } from './result-data'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useToast } from 'primevue/usetoast'
import { useTabsStore } from '@/stores/tabs-store'

const QuickChart = defineAsyncComponent(() => import('./QuickChart.vue'))
import type { SQLTableColumn } from '@/types/sql'
const GenerateCode = defineAsyncComponent(() => import('./GenerateCode.vue'))
const generating = ref(false)
const props = defineProps<
  Snapshot & {
    metadata?: SQLTableColumn[]
    total?: number
    allRows?: (signal?: AbortSignal) => Promise<Snapshot['rows']>
  }
>()
const workspace = useWorkspaceStore()
const tabs = useTabsStore()
const toast = useToast()
const baseline = computed(() => tabs.baseline)
const view = ref<'chart' | 'diff'>()
const lastChart = shallowRef<ChartSpec>()
watch(
  () => JSON.stringify(props.columns),
  () => {
    lastChart.value = undefined
  },
)
const snapshot = shallowRef<Snapshot>()
const key = ref('')
const limit = ref(80)
const options = computed(() => [
  { label: 'Row position', value: '' },
  ...props.columns
    .filter((c) => baseline.value?.columns.includes(c))
    .map((c) => ({ label: c, value: c })),
])
watch(key, () => (limit.value = 80))
function open(mode: 'chart' | 'diff') {
  snapshot.value = { name: props.name, rows: props.rows, columns: props.columns }
  key.value = options.value.find((o) => /^_?id$/i.test(o.value))?.value ?? ''
  limit.value = 80
  view.value = mode
}
function pin() {
  tabs.baseline = JSON.parse(
    JSON.stringify({ name: props.name, columns: props.columns, rows: props.rows }),
  )
  toast.add({
    severity: 'success',
    summary: 'Result pinned for comparison',
    detail: props.name + ' · ' + props.rows.length + ' rows',
    life: 2200,
  })
}
const diff = computed(() => {
  if (!baseline.value || !snapshot.value || view.value !== 'diff') return
  try {
    return compare(baseline.value, snapshot.value, key.value)
  } catch (e) {
    return e instanceof Error ? e.message : 'Unable to compare results.'
  }
})
watch(
  () => [workspace.currentServerId, workspace.currentProjectId],
  () => (view.value = undefined),
)
function clearPin() {
  view.value = undefined
  tabs.baseline = undefined
}
</script>
<template>
  <div class="flex items-center shrink-0">
    <Button
      text
      severity="secondary"
      size="small"
      icon="ti ti-code"
      aria-label="Generate code"
      v-tooltip.bottom="'Generate code'"
      :disabled="!columns.length"
      @click="generating = true"
    />
    <GenerateCode v-if="generating" v-model="generating" :data="props" :metadata="metadata" />
    <Button
      text
      severity="secondary"
      size="small"
      icon="ti ti-chart-bar"
      aria-label="Quick chart"
      v-tooltip.bottom="'Visualize result'"
      :disabled="!rows.length"
      @click="open('chart')"
    />
    <Button
      text
      :severity="baseline ? 'primary' : 'secondary'"
      size="small"
      icon="ti ti-pin"
      aria-label="Pin result"
      v-tooltip.bottom="baseline ? 'Replace pinned result' : 'Pin result for comparison'"
      :disabled="!columns.length"
      @click="pin"
    />
    <Button
      text
      severity="secondary"
      size="small"
      icon="ti ti-git-compare"
      aria-label="Compare results"
      v-tooltip.bottom="baseline ? 'Compare with ' + baseline.name : 'Pin a result first'"
      :disabled="!baseline"
      @click="open('diff')"
    />
  </div>
  <QuickChart
    v-if="view === 'chart' && snapshot"
    :data="snapshot"
    :initial="lastChart"
    :total="total"
    :all-rows="allRows"
    @change="lastChart = $event"
    @close="view = undefined"
  />
  <Dialog
    :visible="view === 'diff'"
    modal
    dismissable-mask
    class="w-[52rem] max-w-[94vw]"
    header="Result diff"
    @update:visible="view = undefined"
  >
    <template v-if="view === 'diff' && baseline && snapshot">
      <div class="flex gap-3 flex-wrap items-center text-sm mb-3">
        <span class="truncate max-w-[35%]" :title="baseline.name"
          >{{ baseline.name }} · {{ baseline.rows.length }}</span
        >
        <i class="ti ti-arrow-right opacity-50" />
        <span class="truncate max-w-[35%]" :title="snapshot.name"
          >{{ snapshot.name }} · {{ snapshot.rows.length }}</span
        >
        <Button
          class="ml-auto"
          size="small"
          severity="secondary"
          text
          label="Clear pin"
          @click="clearPin"
        />
      </div>
      <div class="flex flex-wrap gap-3 items-center text-xs border-y app-border py-2 mb-2">
        Match by
        <Select
          v-model="key"
          size="small"
          aria-label="Match by"
          :options="options"
          option-label="label"
          option-value="value"
        />
        <template v-if="diff && typeof diff !== 'string'">
          <span class="ml-auto text-emerald-600 dark:text-emerald-400"
            >+ {{ diff.added }} added</span
          ><span>{{ diff.changed }} changed</span
          ><span class="text-red-500">− {{ diff.removed }} removed</span>
        </template>
      </div>
      <div v-if="typeof diff === 'string'" class="text-sm p-3">{{ diff }}</div>
      <div v-else-if="diff" class="max-h-[52vh] overflow-auto">
        <p v-if="!diff.differences.length" class="text-sm py-8 opacity-60 text-center">
          No differences
        </p>
        <div
          v-for="row in diff.differences.slice(0, limit)"
          :key="row.key"
          class="mono text-xs py-2 border-b app-border"
        >
          <div class="opacity-60 mb-2">{{ key || 'Row' }} = {{ row.key }}</div>
          <div
            v-for="field in row.fields"
            :key="field"
            class="grid grid-cols-[1fr_2fr_2fr] break-all"
          >
            <span class="p-1">{{ field }}</span>
            <span class="p-1 whitespace-pre-wrap" :class="row.before ? 'bg-red-500/10' : ''">{{
              row.before ? display(row.before[field]) : ''
            }}</span>
            <span class="p-1 whitespace-pre-wrap" :class="row.after ? 'bg-emerald-500/10' : ''">{{
              row.after ? display(row.after[field]) : ''
            }}</span>
          </div>
        </div>
        <Button
          v-if="limit < diff.differences.length"
          text
          size="small"
          label="Show more"
          @click="limit += 80"
        />
      </div>
    </template>
  </Dialog>
</template>
