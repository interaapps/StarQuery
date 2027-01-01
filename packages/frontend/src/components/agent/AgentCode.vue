<script setup lang="ts">
import { computed, ref, defineAsyncComponent, watch } from 'vue'
import { useToast } from 'primevue/usetoast'
import Dialog from 'primevue/dialog'
import { useAgentStore } from '@/stores/agent-store'
import { csvPreview } from '@/services/agent-code'
import JsonTree from '../analysis/JsonTree.vue'
import HighlightedCode from './HighlightedCode.vue'
const MarkupPreview = defineAsyncComponent(() => import('./MarkupPreview.vue'))
const DiagramPreview = defineAsyncComponent(() => import('./DiagramPreview.vue'))
const QuickChart = defineAsyncComponent(() => import('../analysis/QuickChart.vue'))
const props = defineProps<{ lang: string; code: string; closed: boolean; sourceId: string }>()
const agent = useAgentStore()
const toast = useToast()
const markup = computed(() => props.lang === 'html' || props.lang === 'svg')
const previewable = computed(
  () => props.closed && ['mermaid', 'html', 'svg', 'csv', 'tsv', 'json'].includes(props.lang),
)
const source = ref(false)
const chart = ref(false)
const large = ref(false)
const page = ref(0)
const step = 50
const preview = computed(() => {
  if (!previewable.value) return {}
  try {
    if (props.lang === 'json') return { json: JSON.parse(props.code) }
    if (props.lang === 'csv' || props.lang === 'tsv')
      return { table: csvPreview(props.code, props.lang) }
  } catch (e) {
    return {
      error: props.lang === 'json' ? 'Invalid JSON. Check the source.' : (e as Error).message,
    }
  }
  return {}
})
const table = computed(() => preview.value.table)
const target = computed(() => agent.sources.find((s) => s.id === props.sourceId))
watch(
  () => props.code,
  () => {
    page.value = 0
    chart.value = false
  },
)
async function copy() {
  try {
    await navigator.clipboard.writeText(props.code)
    toast.add({ severity: 'success', summary: 'Code copied', life: 1500 })
  } catch {
    toast.add({ severity: 'error', summary: 'Could not copy code', life: 2200 })
  }
}
function save() {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([props.code], { type: 'text/plain;charset=utf-8' }))
  a.download =
    'starquery.' +
    (props.lang === 'mermaid' ? 'mmd' : markup.value ? props.lang + '.txt' : props.lang)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
</script>
<template>
  <div class="agent-code rounded-xl border app-border min-w-0 overflow-hidden">
    <header class="flex items-center gap-1 px-2 py-1 bg-neutral-500/5 border-b app-border text-xs">
      <strong class="mr-auto px-1 truncate font-medium">{{
        lang === 'sql' ? 'SQL draft' + (target ? ' · ' + target.name : '') : lang.toUpperCase()
      }}</strong>
      <template v-if="previewable">
        <button :aria-pressed="!source" @click="source = false">Preview</button>
        <button :aria-pressed="source" @click="source = true">Code</button>
        <button
          v-if="(lang === 'mermaid' || markup) && !source"
          title="Expand preview"
          aria-label="Expand preview"
          @click="large = true"
        >
          <i class="ti ti-arrows-maximize" />
        </button>
        <button title="Save source" aria-label="Save source" @click="save">
          <i class="ti ti-download" />
        </button>
      </template>
      <button
        :aria-label="lang === 'sql' ? 'Copy SQL' : 'Copy code'"
        title="Copy code"
        @click="copy"
      >
        <i class="ti ti-copy" />
      </button>
    </header>
    <HighlightedCode v-if="!previewable || source" :code="code" :lang="lang" />
    <p v-else-if="preview.error" class="p-3 text-xs opacity-70">{{ preview.error }}</p>
    <MarkupPreview v-else-if="markup" :code="code" />
    <DiagramPreview v-else-if="lang === 'mermaid'" :code="code" />
    <div
      v-else-if="lang === 'json'"
      class="mono text-xs leading-5 p-3 overflow-auto max-h-80 select-text"
    >
      <JsonTree :value="preview.json" />
    </div>
    <template v-else-if="table">
      <div class="overflow-auto max-h-72 select-text">
        <table class="w-full text-xs whitespace-nowrap text-left">
          <thead class="sticky top-0 app-bg">
            <tr>
              <th v-for="col in table.columns" :key="col" class="px-3 py-2 font-semibold">
                {{ col }}
              </th>
            </tr>
          </thead>
          <tbody class="mono">
            <tr
              v-for="(row, i) in table.rows.slice(page * step, (page + 1) * step)"
              :key="i"
              class="border-t app-border hover:bg-neutral-500/5"
            >
              <td
                v-for="col in table.columns"
                :key="col"
                class="px-3 py-1.5 whitespace-pre max-w-80 truncate"
                :title="String(row[col])"
              >
                {{ row[col] }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="flex gap-1 items-center px-2.5 py-1 text-[11px] border-t app-border">
        <span class="mr-auto opacity-70"
          >{{
            table.rows.length > step
              ? page * step + 1 + '–' + Math.min((page + 1) * step, table.rows.length) + ' of '
              : ''
          }}{{ table.rows.length }} rows · {{ table.columns.length }} columns</span
        >
        <template v-if="table.rows.length > step">
          <button aria-label="Previous rows" :disabled="page === 0" @click="page--">
            <i class="ti ti-chevron-left" />
          </button>
          <button
            aria-label="Next rows"
            :disabled="(page + 1) * step >= table.rows.length"
            @click="page++"
          >
            <i class="ti ti-chevron-right" />
          </button>
        </template>
        <button v-if="table.rows.length" @click="chart = true">
          <i class="ti ti-chart-bar" />Chart
        </button>
      </div>
      <QuickChart v-if="chart" :data="table" @close="chart = false" />
    </template>
    <div
      v-if="lang === 'sql'"
      class="px-3 py-1.5 flex items-center justify-between flex-wrap gap-2 text-xs"
    >
      <span class="opacity-60">Not executed</span>
      <button
        v-if="agent.target(sourceId)"
        class="text-primary-500"
        @click="agent.open(code, sourceId)"
      >
        <i class="ti ti-external-link" />Open in editor
      </button>
      <span v-else class="opacity-60">{{ target ? 'Read-only access' : 'No datasource' }}</span>
    </div>
    <Dialog
      v-model:visible="large"
      modal
      :header="markup ? 'Static preview' : 'Diagram'"
      maximizable
      :style="{ width: '72rem', maxWidth: '95vw' }"
    >
      <MarkupPreview v-if="large && markup" large :code="code" />
      <DiagramPreview v-else-if="large" large :code="code" />
    </Dialog>
  </div>
</template>
<style scoped>
button {
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 5px 6px;
  border-radius: 6px;
  min-height: 26px;
}
button i {
  font-size: 15px;
}
button:hover,
button[aria-pressed='true'] {
  background: rgb(120 120 130/0.12);
}
button:disabled {
  opacity: 0.35;
}
</style>
