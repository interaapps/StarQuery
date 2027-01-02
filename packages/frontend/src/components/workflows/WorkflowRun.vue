<script setup lang="ts">
import { isLocal, blocks, writes } from '../../../../types/flow-blocks.mts'
import { upstream } from '../../../../types/workflows.mts'
import { computed, ref, shallowRef, onBeforeUnmount, onMounted, reactive } from 'vue'
import Dialog from 'primevue/dialog'
import { getErrorMessage } from '@/services/error-message'
import { displayRow, sensitive } from '@/services/preferences'
import {
  tests,
  bindingFor,
  rowBindings,
  type Progress,
  type Step,
  type Plan,
} from '../../../../types/workflows.mts'
import type { Bindings } from '../../../../types/sql.mts'
import { display } from '../analysis/result-data'
import HighlightedCode from '../agent/HighlightedCode.vue'
import { stepTarget } from './resource-step'
import { runSteps } from './execute'
import { icons, useWorkflows } from './workspace'
import '../interfaces/interface.css'

const flows = useWorkflows(),
  run = flows.run!
const request = new AbortController()
const plan = shallowRef<Plan>()
const error = ref('')
const fixed = ref<Bindings>({})
const provided = ref<Bindings>({})
const running = ref(false),
  started = ref(false),
  complete = ref(false)
const states = reactive(new Map<string, Progress>())
const scope = flows.scope
const stepName = (id: string) => plan.value?.workflow.steps.find((s) => s.id === id)?.name
const sourceName = (step: Step) =>
  isLocal(step.kind)
    ? blocks[step.kind][0]
    : (flows.sources.find((s) => s.id === step.source)?.name ?? 'Unavailable')
const ready = computed(
  () =>
    !!plan.value &&
    plan.value.inputs.every(
      (n) => n in fixed.value || String(provided.value[n] ?? '').trim() !== '',
    ),
)
function check(step: Step) {
  request.signal.throwIfAborted()
  if (flows.scope !== scope || run.valid?.() === false)
    throw new Error('The action or workspace changed. Open it again.')
  return flows.source(step)
}
onBeforeUnmount(() => request.abort())
onMounted(async () => {
  try {
    const definition =
      run.definition ?? (await flows.api!.get(run.id ?? '', request.signal)).definition
    const compiled = flows.prepare(definition)
    compiled.workflow.steps.filter((s) => !isLocal(s.kind)).forEach(check)
    fixed.value = rowBindings(compiled.inputs, run.row, run.columns)
    provided.value = Object.fromEntries(
      compiled.inputs.filter((n) => !(n in fixed.value)).map((n) => [n, '']),
    )
    plan.value = compiled
  } catch (e) {
    error.value = getErrorMessage(e, 'Could not prepare workflow.')
  }
})
function describe(s: Step, n: string) {
  const b = bindingFor(s, n, upstream(plan.value!.workflow.steps, s))
  if (b.type === 'input') return 'Input · ' + b.name
  if (b.type === 'constant') return 'Value · ' + JSON.stringify(b.value)
  return stepName(b.step) + ' · ' + b.field + (s.each === b.step ? ' (each row)' : ' (first row)')
}
function preview(s: Step) {
  const rows = states.get(s.id)?.output?.rows.slice(0, 10).map(displayRow) ?? []
  return { rows, columns: Object.keys(rows[0] ?? {}) }
}
async function start() {
  if (!plan.value || running.value || started.value || !ready.value) return
  running.value = started.value = true
  try {
    await runSteps(
      plan.value,
      { ...provided.value, ...fixed.value },
      check,
      (p) => states.set(p.step.id, p),
      request.signal,
    )
    request.signal.throwIfAborted()
    complete.value = true
    run.done?.()
  } catch (e) {
    const step = [...states.values()].find((p) => p.state === 'running')?.step.name
    error.value = request.signal.aborted
      ? 'Stopped. Verify any in-flight operations.'
      : (step ? step + ' — ' : '') + getErrorMessage(e, 'Workflow stopped.')
  } finally {
    running.value = false
  }
}
function close() {
  if (!running.value) flows.run = undefined
}
</script>
<template>
  <Dialog
    modal
    visible
    :closable="!running"
    :close-on-escape="!running"
    :draggable="false"
    class="w-[43rem] max-w-[95vw]"
    :style="{ maxHeight: '90vh' }"
    @update:visible="close"
  >
    <template #header>
      <div class="min-w-0">
        <div class="text-[11px] uppercase opacity-60 tracking-widest font-semibold">
          {{ complete ? 'Completed' : running ? 'Running' : started ? 'Stopped' : 'Review action' }}
        </div>
        <h2 class="font-semibold truncate text-lg mt-1">{{ plan?.workflow.name ?? 'Workflow' }}</h2>
      </div>
    </template>
    <div class="if-ui flex flex-col gap-3">
      <p v-if="run.confirm" class="font-medium break-words">{{ run.confirm }}</p>
      <p v-if="plan?.workflow.description" class="opacity-70">{{ plan.workflow.description }}</p>
      <div v-if="plan?.inputs.length" class="if-fields grid gap-2 !grid-cols-2">
        <label v-for="name in plan.inputs" :key="name" class="min-w-0"
          >:{{ name }}
          <input
            v-if="name in fixed"
            disabled
            :value="sensitive(run.columns?.[name] || name) ? '••••••' : display(fixed[name])"
          />
          <input
            v-else
            v-model="provided[name]"
            :disabled="started"
            :aria-label="'Input ' + name"
            placeholder="Required"
          />
        </label>
      </div>
      <div
        v-for="(s, i) in plan?.workflow.steps"
        :key="s.id"
        class="border app-border rounded-xl overflow-hidden"
      >
        <div class="flex items-center px-3 py-2 gap-2 bg-neutral-500/5">
          <span class="opacity-60">{{ i + 1 }}</span
          ><i class="ti text-base" :class="'ti-' + icons[s.kind]" />
          <strong class="truncate">{{ s.name }}</strong
          ><span class="truncate text-xs opacity-70">{{ sourceName(s) }}</span>
          <span v-if="writes(s.kind)" class="text-amber-600 text-xs shrink-0">Can write</span>
          <span
            v-if="states.get(s.id)"
            class="ml-auto capitalize shrink-0 text-xs"
            :class="states.get(s.id)?.state === 'done' ? 'text-emerald-500' : ''"
          >
            {{
              states.get(s.id)?.state === 'running' && !running
                ? 'Stopped'
                : states.get(s.id)?.state
            }}
            {{ s.each ? states.get(s.id)?.done + ' / ' + states.get(s.id)?.count : '' }}</span
          >
        </div>
        <div
          v-if="s.from?.step !== 'start' || s.each"
          class="px-3 py-2 text-xs text-amber-600 dark:text-amber-400"
        >
          <div v-if="s.from && s.from.step !== 'start'">
            After {{ stepName(s.from.step) }}
            {{ s.from.port === 'next' ? '' : ' · ' + s.from.port.toUpperCase() }}
          </div>
          <div v-if="s.each">
            Repeat for each row from {{ stepName(s.each) }} (up to 100 executions)
          </div>
        </div>
        <HighlightedCode v-if="s.kind === 'sql'" lang="sql" :code="s.query" />
        <div v-else-if="s.predicate" class="px-3 py-2 text-xs">
          {{
            ['empty', 'rows'].includes(s.predicate.test)
              ? tests[s.predicate.test]
              : [s.predicate.field, tests[s.predicate.test], s.predicate.value].join(' ')
          }}
          <strong v-if="states.get(s.id)?.port">
            → {{ states.get(s.id)?.port?.toUpperCase() }}</strong
          >
        </div>
        <div v-else class="mono text-xs px-3 py-2">
          {{ blocks[s.kind][0] }} · {{ s.op }}
          {{ stepTarget(s, flows.sources) || (s.op ? '' : '/') }}
          <pre v-if="s.payload" class="whitespace-pre-wrap break-all">{{ s.payload }}</pre>
        </div>
        <div
          v-for="name in plan?.parameters.get(s.id)"
          :key="name"
          class="px-3 py-1 text-[11px] break-all"
        >
          <span class="mono">:{{ name }}</span> ← {{ describe(s, name) }}
        </div>
        <div v-if="states.get(s.id)?.output" class="px-3 py-2 text-xs border-t app-border">
          <span v-if="states.get(s.id)?.output?.affected != null"
            >{{ states.get(s.id)?.output?.affected }} affected ·
          </span>
          {{ states.get(s.id)?.output?.rows.length
          }}{{ states.get(s.id)?.output?.truncated ? '+' : '' }}
          {{ states.get(s.id)?.output?.rows.length === 1 ? 'row' : 'rows' }}
          <details v-if="preview(s).rows.length" class="mt-1">
            <summary class="cursor-pointer">Preview first {{ preview(s).rows.length }}</summary>
            <div class="overflow-auto max-h-60 mt-1">
              <table class="text-left mono whitespace-nowrap select-text">
                <thead>
                  <tr>
                    <th v-for="c in preview(s).columns" :key="c" class="pr-3">{{ c }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(row, r) in preview(s).rows" :key="r">
                    <td v-for="c in preview(s).columns" :key="c" class="truncate max-w-64 pr-3">
                      {{ display(row[c]) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </details>
        </div>
      </div>
      <p v-if="error" role="alert" class="text-red-500 whitespace-pre-wrap break-words">
        {{ error }}
      </p>
      <p v-else-if="!plan">Loading workflow…</p>
    </div>
    <template #footer>
      <div class="if-ui w-full flex gap-2 items-center">
        <small v-if="!complete" class="mr-auto text-left">{{
          started
            ? 'Completed changes remain in the database.'
            : 'Steps commit independently. Check writes before running.'
        }}</small>
        <button v-if="running" class="if-btn" @click="request.abort()">Stop</button>
        <button v-else class="if-btn ml-auto" @click="close">
          {{ started || error ? 'Close' : 'Cancel' }}
        </button>
        <button v-if="!started && plan" class="if-btn if-primary" :disabled="!ready" @click="start">
          <i class="ti ti-player-play" />Run now
        </button>
      </div>
    </template>
  </Dialog>
</template>
