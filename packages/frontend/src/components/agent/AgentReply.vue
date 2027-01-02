<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue'
import { parseReply } from '@/services/agent-code'
import AgentCode from './AgentCode.vue'
import HighlightedCode from './HighlightedCode.vue'
import Button from 'primevue/button'
import WorkflowProposal from './WorkflowProposal.vue'
import InterfaceProposal from './InterfaceProposal.vue'
import { useAgentStore } from '@/stores/agent-store'
import type { AgentOutput, AgentAttachment } from '../../../../types/agent.mts'

const QuickChart = defineAsyncComponent(() => import('@/components/analysis/QuickChart.vue'))
const props = defineProps<{
  block: AgentOutput
  attachments: AgentAttachment[]
  sourceId: string
}>()
const emit = defineEmits<{ chart: [value: Extract<AgentOutput, { type: 'chart' }>] }>()
const agent = useAgentStore()
const sourceId = computed(
  () => (props.block.type === 'query' && props.block.sourceId) || props.sourceId,
)
const creating = ref(false)
const chartData = computed(() => {
  const b = props.block
  if (b.type !== 'result' && b.type !== 'chart') return
  const cells = b.cells ?? props.attachments.find((a) => a.kind === 'selection')
  if (!cells) return
  return {
    name: b.type === 'result' ? b.title : (b.source ?? 'Attached selection'),
    columns: cells.columns,
    rows: cells.rows,
  }
})
const parts = computed(() => {
  const b = props.block
  if (b.type === 'query') return [{ lang: 'sql', code: b.sql, closed: true }]
  return b.type === 'text' ? parseReply(b.text) : []
})
</script>
<template>
  <template v-if="block.type === 'result'">
    <details class="border app-border rounded-xl min-w-0 text-xs">
      <summary class="cursor-pointer p-3 font-medium">
        <button
          v-if="block.cells.rows.length"
          class="float-right hover:text-primary ml-2 flex items-center gap-1"
          aria-label="Chart result"
          @click.stop.prevent="creating = true"
        >
          <i class="ti ti-chart-bar" />Chart
        </button>
        <i class="ti ti-table mr-1" /> {{ block.title }} · {{ block.cells.rows.length }}
        {{ block.total !== undefined ? 'of ' + block.total : '' }}
        {{ (block.total ?? block.cells.rows.length) === 1 ? 'row' : 'rows' }}
      </summary>
      <div class="overflow-auto max-h-60">
        <table class="w-full whitespace-nowrap text-left mono select-text">
          <thead class="sticky top-0 app-bg">
            <tr>
              <th v-for="col in block.cells.columns" :key="col" class="px-3 py-1">{{ col }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, i) in block.cells.rows" :key="i" class="border-t app-border">
              <td v-for="col in block.cells.columns" :key="col" class="px-3 py-1 truncate max-w-64">
                {{ row[col] ?? 'NULL' }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
    <QuickChart
      v-if="creating && chartData"
      :data="chartData"
      :total="block.total"
      @close="creating = false"
      @change="
        emit('chart', {
          type: 'chart',
          cells: block.cells,
          source: block.title,
          total: block.total,
          ...$event,
        })
      "
    />
  </template>
  <WorkflowProposal v-else-if="block.type === 'workflow'" :block="block" />
  <InterfaceProposal v-else-if="block.type === 'interface'" :block="block" />
  <div v-else-if="block.type === 'approval'" class="border app-border rounded-xl overflow-hidden">
    <div class="flex items-center gap-1.5 px-3 py-2 text-xs bg-amber-500/10">
      <i class="ti ti-shield-check" /> {{ block.operation ?? (block.http ? 'HTTP' : 'SQL') }} ·
      {{ block.sourceName }}
    </div>
    <HighlightedCode :lang="block.http ? 'json' : 'sql'" :code="block.http ?? block.sql" />
    <div v-if="block.state === 'pending'" class="px-3 pb-3">
      <p class="text-xs mb-3">
        {{
          block.operation === 'Local column relation'
            ? 'Apply this local link change on this device?'
            : block.operation
              ? 'Send this StarQuery API request once? It can change data. Results follow your sample settings.'
              : block.http
                ? 'Send this HTTP request once and share the result according to your sample settings?'
                : 'This SQL can change data. Run it once and share the result with your model provider?'
        }}
      </p>
      <div class="flex gap-2 justify-end">
        <Button
          size="small"
          text
          severity="secondary"
          label="Decline"
          @click="agent.decide(block.callId, false)"
        />
        <Button
          size="small"
          label="Run once"
          icon="ti ti-player-play"
          @click="agent.decide(block.callId, true)"
        />
      </div>
    </div>
    <div v-else class="px-3 pb-3 text-xs opacity-70">
      {{
        block.state === 'unknown'
          ? 'Outcome unknown · verify before retrying'
          : block.state === 'running'
            ? 'Running…'
            : block.state.charAt(0).toUpperCase() + block.state.slice(1)
      }}
      <span v-if="block.state === 'executed' && block.outcome"> · {{ block.outcome }}</span>
    </div>
  </div>
  <QuickChart
    v-else-if="block.type === 'chart' && chartData"
    inline
    :initial="block"
    :total="block.total"
    :data="chartData"
    @change="
      emit('chart', {
        type: 'chart',
        cells: block.cells,
        source: block.source,
        total: block.total,
        ...$event,
      })
    "
  />
  <template v-for="(part, i) in parts" :key="i">
    <AgentCode v-if="'code' in part" v-bind="part" :source-id="sourceId" />
    <div v-else class="prose-agent select-text" v-html="part.html" />
  </template>
</template>
<style scoped>
.prose-agent {
  overflow-wrap: anywhere;
  line-height: 1.65;
  overflow-x: auto;
}
.prose-agent :deep(ol),
.prose-agent :deep(ul) {
  padding-left: 1.3rem;
  list-style: revert;
}
.prose-agent :deep(h1),
.prose-agent :deep(h2),
.prose-agent :deep(h3) {
  font-weight: 650;
  font-size: 1.07em;
}
.prose-agent :deep(p + p),
.prose-agent :deep(ul),
.prose-agent :deep(ol) {
  margin-top: 0.55rem;
}
.prose-agent :deep(code) {
  font-family: 'JetBrains Mono Variable', monospace;
  font-size: 0.92em;
  background: rgb(120 120 130/0.1);
  border-radius: 4px;
  padding: 0.08rem 0.18rem;
}
.prose-agent :deep(pre) {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  padding: 0.6rem;
  background: rgb(120 120 130/0.06);
}
.prose-agent :deep(td),
.prose-agent :deep(th) {
  padding: 0.25rem 0.4rem;
  border: 1px solid var(--app-border-color);
  text-align: left;
}
</style>
