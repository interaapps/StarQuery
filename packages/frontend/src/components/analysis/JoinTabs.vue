<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Select from 'primevue/select'
import { openResults } from './open-results'
import { joinModes, joinResults, suggestJoin } from './views'
import { sensitive } from '@/services/preferences'
import { useTabsStore } from '@/stores/tabs-store'
import { display, type Snapshot } from './result-data'
import DataExportButton from '../common/DataExportButton.vue'
const props = defineProps<{ data: Snapshot; origin: string; target?: string }>()
const tabs = useTabsStore()
const others = computed(() =>
  tabs.tabs.flatMap((tab, i) => {
    const read = tab.id && tab.id !== props.origin && openResults.get(tab.id)
    return read && tab.id
      ? [{ label: i + 1 + ' · ' + tab.name + ' · ' + tab.data.sourceName, id: tab.id }]
      : []
  }),
)
const target = ref(props.target || others.value[0]?.id)
const right = computed(() => openResults.get(target.value)?.())
const mode = ref<(typeof joinModes)[number]>('Inner')
const options = (d?: Snapshot) => d?.columns.filter((c) => !sensitive(c)) ?? []
const a = ref(''),
  b = ref('')
watch(
  () => [target.value, JSON.stringify(options(right.value))],
  () => {
    if (!right.value) return
    const pair = suggestJoin(
      { ...props.data, columns: options(props.data) },
      { ...right.value, columns: options(right.value) },
    )
    a.value = pair[0]
    b.value = pair[1]
  },
  { immediate: true },
)
const joined = computed(() => {
  if (!right.value) return
  if (sensitive(a.value || '') || sensitive(b.value || '')) return 'Masked keys cannot be matched.'
  try {
    return joinResults(props.data, right.value, a.value, b.value, mode.value)
  } catch (e) {
    return (e as Error).message
  }
})
const limit = ref(100)
</script>
<template>
  <div class="flex flex-wrap gap-2 items-center text-xs mb-3">
    <Select size="small" v-model="mode" :options="[...joinModes]" aria-label="Join type" />
    <span class="max-w-48 truncate">{{ data.name }} ({{ data.rows.length }})</span>
    <Select
      size="small"
      v-model="a"
      :options="options(data)"
      aria-label="Left key"
      class="max-w-48"
    />
    <span>=</span>
    <Select
      size="small"
      v-model="target"
      :options="others"
      option-label="label"
      option-value="id"
      placeholder="Another tab"
      aria-label="Right tab"
      class="max-w-64"
    />
    <Select
      size="small"
      v-if="right"
      v-model="b"
      :options="options(right)"
      aria-label="Right key"
      class="max-w-48"
    />
    <span v-if="right">({{ right.rows.length }})</span>
  </div>
  <p class="text-xs opacity-70 mb-3">
    Uses loaded rows from both tabs. Types must match. NULL keys never match. Duplicate keys produce
    every matching pair.
  </p>
  <p v-if="!joined || typeof joined === 'string'" class="text-sm py-6">
    {{ joined || 'Open another table or run a query in a second tab to join its result.' }}
  </p>
  <template v-else>
    <div class="flex justify-between items-center py-2">
      <span class="text-sm">{{ joined.rows.length.toLocaleString() }} joined rows</span>
      <DataExportButton :columns="joined.columns" :rows="joined.rows" file-base-name="join" />
    </div>
    <div class="overflow-auto max-h-[50vh] border app-border rounded-md">
      <table class="text-xs mono whitespace-nowrap w-full text-left">
        <thead class="sticky top-0 bg-surface-100 dark:bg-surface-900">
          <tr>
            <th v-for="c in joined.columns" :key="c" class="p-2">{{ c }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, i) in joined.rows.slice(0, limit)" :key="i" class="border-t app-border">
            <td
              v-for="c in joined.columns"
              :key="c"
              class="p-2 max-w-64 truncate"
              :title="display(row[c])"
            >
              {{ display(row[c]) }}
            </td>
          </tr>
        </tbody>
      </table>
      <button
        v-if="limit < joined.rows.length"
        class="p-2 text-sm text-primary-500"
        @click="limit += 100"
      >
        Show more
      </button>
    </div>
  </template>
</template>
