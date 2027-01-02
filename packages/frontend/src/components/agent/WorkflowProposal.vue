<script setup lang="ts">
import { computed } from 'vue'
import Button from 'primevue/button'
import type { WorkflowProposal } from '../../../../types/agent.mts'
import { blocks, writes } from '../../../../types/flow-blocks.mts'
import { tests, type Step } from '../../../../types/workflows.mts'
import { useAgentStore } from '@/stores/agent-store'
import { stepTarget } from '../workflows/resource-step'
import { icons, useWorkflows } from '../workflows/workspace'
import HighlightedCode from './HighlightedCode.vue'
const props = defineProps<{ block: WorkflowProposal }>()
const agent = useAgentStore(),
  flows = useWorkflows()
const action = computed(() => props.block.action)
const run = computed(() => action.value === 'run')
const labels = { run: 'Run once', create: 'Create workflow', update: 'Save changes' }
const states = {
  pending: 'Review',
  running: 'In progress',
  declined: 'Declined',
  executed: 'Saved',
  unknown: 'Check outcome',
  expired: 'Expired',
}
function name(id: string) {
  return props.block.definition.steps.find((s) => s.id === id)?.name ?? 'On demand'
}
function details(s: Step) {
  const p = s.predicate
  if (!p)
    return [blocks[s.kind][0], s.op, stepTarget(s, flows.sources), s.payload]
      .filter(Boolean)
      .join(' · ')
  return [p.field, tests[p.test], p.value].join(' ')
}
function status(s: Step) {
  const p = props.block.progress[s.id]
  if (!p) return ''
  if (p.port) return p.port.toUpperCase()
  if (p.state === 'skipped') return 'Skipped'
  const parts = []
  if (s.each) parts.push(p.done + ' / ' + p.count)
  if (p.affected != null) parts.push(p.affected + ' affected')
  if (p.rows) parts.push(p.rows + (p.truncated ? '+' : '') + ' rows')
  if (p.state === 'running') parts.push(props.block.state === 'running' ? 'Running…' : 'Stopped')
  return parts.join(' · ') || 'Done'
}
function open() {
  if (!props.block.workflowId) return
  if (flows.canEdit) flows.edit = { id: props.block.workflowId }
  else flows.run = { id: props.block.workflowId }
}
</script>
<template>
  <section class="rounded-xl border app-border min-w-0 overflow-hidden text-xs">
    <header class="flex items-center gap-2 p-3">
      <i class="ti ti-automation text-lg p-2 rounded-lg text-primary-500 bg-primary-500/10" />
      <div class="flex-1 min-w-0">
        <strong class="text-sm break-words">{{ block.definition.name }}</strong>
        <p class="opacity-65">
          {{ run ? 'Workflow run' : action === 'create' ? 'New workflow' : 'Edit workflow' }} ·
          {{ run && block.state === 'executed' ? 'Completed' : states[block.state] }}
        </p>
      </div>
      <Button
        v-if="block.state === 'executed' && block.workflowId"
        size="small"
        text
        label="Open"
        icon="ti ti-arrow-up-right"
        @click="open"
      />
    </header>
    <div v-if="block.inputs.length" class="flex flex-wrap gap-1 px-3 pb-2">
      <code v-for="k in block.inputs" :key="k" class="rounded bg-neutral-500/10 p-1 break-all"
        >:{{ k }}{{ block.values ? ' = ' + JSON.stringify(block.values[k]) : '' }}</code
      >
    </div>
    <details
      :open="block.state === 'pending' || block.state === 'running'"
      class="border-t app-border"
    >
      <summary class="cursor-pointer px-3 py-2 bg-neutral-500/5">
        {{ block.definition.steps.length }}
        {{ block.definition.steps.length === 1 ? 'block' : 'blocks' }} ·
        {{ Object.keys(block.sources).length }}
        {{ Object.keys(block.sources).length === 1 ? 'datasource' : 'datasources' }}
      </summary>
      <p v-if="block.definition.description" class="p-3 break-words">
        {{ block.definition.description }}
      </p>
      <div v-for="s in block.definition.steps" :key="s.id" class="border-t app-border pb-1">
        <div class="flex flex-wrap gap-1 items-center px-3 py-2">
          <i class="ti text-primary-500" :class="'ti-' + icons[s.kind]" />
          <strong class="break-all">{{ s.name }}</strong>
          <span class="opacity-65">{{ block.sources[s.source] }}</span>
          <span v-if="writes(s.kind)" class="text-amber-600">Can write</span
          ><span class="ml-auto text-primary-500">{{ status(s) }}</span>
        </div>
        <div v-if="s.from && s.from.step !== 'start'" class="px-3 pb-1 opacity-70">
          After {{ name(s.from.step) }}
          {{ s.from.port === 'next' ? '' : ' · ' + s.from.port.toUpperCase() }}
        </div>
        <p v-if="s.each" class="px-3 py-1 text-amber-600">
          For each row of {{ name(s.each) }} · up to 100 runs
        </p>
        <HighlightedCode v-if="s.kind === 'sql'" lang="sql" :code="s.query" />
        <div v-else class="px-3 py-1 mono break-all whitespace-pre-wrap">{{ details(s) }}</div>
        <p v-for="(b, k) in s.bindings" :key="k" class="px-3 py-1 break-all">
          :{{ k }} ←
          {{
            b.type === 'step'
              ? name(b.step) + ' · ' + b.field
              : b.type === 'input'
                ? 'Input · ' + b.name
                : JSON.stringify(b.value)
          }}
        </p>
      </div>
    </details>
    <p v-if="block.removed?.length" class="text-amber-600 px-3 py-2">
      Removed · {{ block.removed.join(', ') }}
    </p>
    <p v-if="block.error" class="text-red-500 px-3 py-2">{{ block.error }}</p>
    <div v-if="block.state === 'pending'" class="p-3 border-t app-border">
      <p>
        {{
          run
            ? 'Steps can change data. Earlier changes remain if a later step fails. Result sharing follows your AI settings.'
            : action === 'update'
              ? 'Linked buttons, including published ones, will use this version immediately.'
              : 'Shared with project members who have the required datasource access. Saving does not run it.'
        }}
      </p>
      <div class="flex gap-2 mt-3 justify-end">
        <Button
          size="small"
          text
          severity="secondary"
          label="Decline"
          @click="agent.decide(block.callId, false)"
        />
        <Button
          size="small"
          :label="labels[block.action]"
          @click="agent.decide(block.callId, true)"
        />
      </div>
    </div>
  </section>
</template>
