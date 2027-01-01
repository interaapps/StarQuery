<script setup lang="ts">
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useAgentStore } from '@/stores/agent-store'
import { agentPrefs } from '@/services/agent-settings'
import { useConfirm } from 'primevue/useconfirm'
import { useToast } from 'primevue/usetoast'
import Dialog from 'primevue/dialog'
import { getErrorMessage } from '@/services/error-message'
import { maxSteps, upstream, type Entry, type Workflow } from '../../../../types/workflows.mts'
import { icons, kindNames, useWorkflows } from './workspace'
import StepEditor from './StepEditor.vue'
import WorkflowCanvas from './WorkflowCanvas.vue'
import '../interfaces/interface.css'

const agent = useAgentStore()
const flows = useWorkflows(),
  dialog = flows.edit!,
  confirm = useConfirm(),
  toast = useToast()
const abort = new AbortController()
const record = ref<Entry>(),
  doc = ref<Workflow>(),
  original = ref('')
const selected = ref('start'),
  working = ref(false),
  error = ref('')
const canvas = ref<InstanceType<typeof WorkflowCanvas>>()
const index = computed(() => doc.value?.steps.findIndex((s) => s.id === selected.value) ?? -1)
const current = computed(() => doc.value?.steps[index.value])
const previous = computed(() =>
  doc.value && current.value ? upstream(doc.value.steps, current.value) : [],
)
const possible = computed(
  () =>
    doc.value?.steps.filter(
      (s) => s !== current.value && !upstream(doc.value!.steps, s).includes(current.value!),
    ) ?? [],
)
const dirty = computed(() => JSON.stringify(doc.value) !== original.value)
const undo = ref<string[]>([]),
  redo = ref<string[]>([])
let restored: string | undefined
let lastTyping = 0
watch(
  () => JSON.stringify(doc.value),
  (next, old) => {
    if (!old || next === restored) {
      restored = undefined
      return
    }
    const input = document.activeElement?.matches('input,textarea,[contenteditable=true]')
    if (!input || Date.now() - lastTyping > 500) {
      undo.value.push(old)
      if (undo.value.length > 40) undo.value.shift()
    }
    lastTyping = input ? Date.now() : 0
    redo.value = []
    error.value = ''
  },
)
function restore(from: string[], to: string[]) {
  const json = from.pop()
  if (!json || !doc.value) return
  to.push(JSON.stringify(doc.value))
  restored = json
  lastTyping = 0
  doc.value = JSON.parse(json)
  if (!current.value) selected.value = 'start'
  error.value = ''
}
onBeforeUnmount(() => abort.abort())
onMounted(async () => {
  try {
    if (dialog.id) record.value = await flows.api!.get(dialog.id, abort.signal)
    const initial = record.value?.definition ??
      dialog.seed ?? { name: 'New workflow', description: '', steps: [] }
    original.value = JSON.stringify(initial)
    doc.value = JSON.parse(original.value)
  } catch (e) {
    error.value = getErrorMessage(e, 'Could not load workflow.')
  }
})
function relink(event: Event) {
  const id = (event.target as HTMLSelectElement).value
  const p = doc.value!.steps.find((s) => s.id === id)
  current.value!.from = id ? { step: id, port: p?.kind === 'branch' ? 'yes' : 'next' } : undefined
  error.value = ''
}
function remove() {
  const steps = doc.value!.steps
  const id = current.value!.id
  for (const child of steps) if (child.from?.step === id) child.from = undefined
  steps.splice(steps.indexOf(current.value!), 1)
  selected.value = 'start'
  error.value = ''
}
function askAgent() {
  if (dirty.value || dialog.picked || agent.loading) return
  flows.edit = undefined
  agent.askWorkflow(record.value?.id, doc.value?.name)
}
function close() {
  if (working.value) return
  if (doc.value && dirty.value)
    return confirm.require({
      header: 'Discard workflow changes?',
      message: 'Your unsaved edits will be lost.',
      acceptLabel: 'Discard',
      rejectLabel: 'Keep editing',
      accept: () => (flows.edit = undefined),
    })
  flows.edit = undefined
}
function removeFlow() {
  const entry = record.value
  if (!entry || working.value) return
  confirm.require({
    header: 'Delete workflow?',
    message:
      'Buttons linked to “' + entry.definition.name + '” will stop working. This cannot be undone.',
    acceptLabel: 'Delete',
    rejectLabel: 'Cancel',
    accept: async () => {
      if (abort.signal.aborted) return
      working.value = true
      try {
        await flows.api!.remove(entry)
        if (!abort.signal.aborted) flows.edit = undefined
      } catch (e) {
        error.value = getErrorMessage(e, 'Could not delete workflow.')
      } finally {
        working.value = false
      }
    },
  })
}
async function submit(save: boolean) {
  if (!doc.value || working.value) return
  error.value = ''
  try {
    const plan = flows.prepare(doc.value)
    if (!save) {
      flows.run = { definition: plan.workflow }
      return
    }
    working.value = true
    const entry = await flows.api!.save(plan, record.value)
    if (abort.signal.aborted) return
    toast.add({ severity: 'success', summary: 'Workflow saved', life: 1800 })
    flows.edit = undefined
    dialog.picked?.(entry)
  } catch (e) {
    error.value = getErrorMessage(e, 'Could not save workflow.')
  } finally {
    working.value = false
  }
}
</script>
<template>
  <!-- Scaling the dialog while opening changes the handle positions measured by Vue Flow. -->
  <Dialog
    modal
    visible
    maximizable
    class="workflow-dialog"
    :draggable="false"
    :closable="!working"
    :style="{ transform: 'none', width: '96vw', height: '92vh', maxHeight: '96vh' }"
    :pt="{
      header: { class: '!px-5 !py-3 border-b app-border' },
      content: { class: '!p-0 flex flex-col min-h-0 flex-1' },
      footer: { class: '!p-3 border-t app-border' },
    }"
    @update:visible="close"
  >
    <template #header>
      <div class="workflow-title flex items-center gap-2 font-semibold text-sm min-w-0">
        <i class="ti ti-automation text-lg text-primary-500" />
        <input
          v-if="doc"
          v-model="doc.name"
          aria-label="Workflow name"
          maxlength="120"
          placeholder="Workflow name"
          class="min-w-0 w-48 text-sm rounded-md px-2 py-1 hover:bg-neutral-500/10 focus:bg-neutral-500/10"
        />
        <span
          v-if="dirty && doc"
          class="rounded-full bg-primary-500/10 text-primary-500 text-[11px] px-2 py-0.5"
          >Unsaved</span
        >
        <div class="if-ui flex items-center ml-2">
          <button
            class="if-icon"
            aria-label="Undo change"
            title="Undo change"
            :disabled="working || !undo.length"
            @click="restore(undo, redo)"
          >
            <i class="ti ti-arrow-back-up" />
          </button>
          <button
            class="if-icon"
            aria-label="Redo change"
            title="Redo change"
            :disabled="working || !redo.length"
            @click="restore(redo, undo)"
          >
            <i class="ti ti-arrow-forward-up" />
          </button>
        </div>
      </div>
    </template>
    <div v-if="doc" :inert="working" class="if-ui shell app-bg">
      <WorkflowCanvas ref="canvas" v-model="selected" v-model:doc="doc" @error="error = $event" />
      <section class="min-w-0 overflow-auto px-5 pb-6 border-l app-border" :key="selected">
        <template v-if="current">
          <div
            class="sticky top-0 app-bg z-10 flex items-center gap-1 py-3 border-b app-border mb-4"
          >
            <i class="ti text-primary-500 text-xl mr-1" :class="'ti-' + icons[current.kind]" />
            <strong class="mr-auto truncate">{{ kindNames[current.kind] }}</strong>
            <button
              class="if-icon"
              title="Duplicate block"
              aria-label="Duplicate block"
              :disabled="doc.steps.length >= maxSteps"
              @click="canvas?.duplicate()"
            >
              <i class="ti ti-copy" />
            </button>
            <button class="if-icon" title="Remove block" aria-label="Remove block" @click="remove">
              <i class="ti ti-trash" />
            </button>
          </div>
          <div class="if-fields mb-4">
            <label
              >Incoming connection
              <select
                :value="current.from?.step ?? ''"
                aria-label="Incoming connection"
                @change="relink"
              >
                <option value="">Disconnected</option>
                <option value="start">On demand</option>
                <option v-for="p in possible" :key="p.id" :value="p.id">{{ p.name }}</option>
              </select>
            </label>
            <label v-if="current.from && current.from.port !== 'next'"
              >Path
              <select v-model="current.from.port">
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </label>
          </div>
          <StepEditor v-model="doc.steps[index]" :previous="previous" />
        </template>
        <div v-else class="if-fields pt-5">
          <strong class="flex items-center gap-2"
            ><i class="ti ti-bolt text-primary-500 text-lg" />On demand</strong
          >
          <p>
            Run from the workspace or an interface button. Buttons can pass values from the current
            row.
          </p>
          <button
            v-if="agent.available && agentPrefs.workflows && !dialog.picked && !dialog.seed"
            :title="dirty ? 'Save changes before editing with the agent' : undefined"
            :disabled="agent.loading || dirty"
            class="if-btn"
            @click="askAgent"
          >
            <i class="ti ti-sparkles text-primary-500" />{{
              record ? 'Edit with agent' : 'Build with agent'
            }}
          </button>
          <label
            >Description<textarea
              v-model="doc.description"
              rows="3"
              maxlength="2000"
              placeholder="What does this workflow do?"
              aria-label="Workflow description"
            />
          </label>
          <div class="border app-border rounded-xl p-4 text-xs leading-relaxed">
            <strong>Building a workflow</strong>
            <p class="mt-2">
              Drag blocks onto the canvas. Drag from an output on the right to an input on the left
              to connect them.
            </p>
            <p class="mt-2">
              Or select a block and click a tool to append the next block automatically.
            </p>
            <p class="mt-2">
              Choose <b>Blocks</b> for all actions. With <b>Set variable</b>, name a value once and
              reference it downstream as <code>:id</code> in SQL or <code v-text="'{{id}}'" /> in
              text and JSON.
            </p>
          </div>
          <h4>Blocks · {{ doc.steps.length }} / {{ maxSteps }}</h4>
          <button v-for="s in doc.steps" :key="s.id" class="step-link" @click="selected = s.id">
            <i class="ti text-base" :class="'ti-' + icons[s.kind]" />
            <span class="truncate">{{ s.name || kindNames[s.kind] }}</span>
            <i v-if="!s.from" class="ti ti-plug-off ml-auto text-amber-500" title="Disconnected" />
          </button>
        </div>
      </section>
    </div>
    <p v-else-if="!error" class="p-4 text-sm">Loading workflow…</p>
    <template #footer>
      <div class="if-ui w-full">
        <p v-if="error" role="alert" class="text-red-500 px-2 pb-2 break-words">{{ error }}</p>
        <div class="flex items-center flex-wrap gap-2">
          <button
            v-if="record"
            class="if-icon text-red-500"
            aria-label="Delete workflow"
            title="Delete workflow"
            :disabled="working"
            @click="removeFlow"
          >
            <i class="ti ti-trash" />
          </button>
          <small class="flex-1 min-w-32"
            >Shared with project members who have the required datasource access. Avoid
            secrets.</small
          >
          <button class="if-btn" :disabled="!doc?.steps.length || working" @click="submit(false)">
            <i class="ti ti-player-play" />Review & run
          </button>
          <button
            class="if-btn if-primary"
            :disabled="!doc?.steps.length || working"
            @click="submit(true)"
          >
            {{ dialog.picked ? 'Save & link' : 'Save workflow' }}
          </button>
        </div>
      </div>
    </template>
  </Dialog>
</template>
<style scoped>
.shell {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(315px, 31vw, 390px);
  flex: 1;
  min-height: 0;
}
.step-link {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  padding: 7px 10px;
  text-align: left;
  border-radius: 8px;
}
.step-link:hover {
  background: var(--if-hover);
}
@media (max-width: 760px) {
  .shell {
    grid-template-columns: 1fr;
    grid-template-rows: minmax(200px, 50%) minmax(0, 1fr);
  }
  section {
    border-top: 1px solid var(--app-border-color);
  }
}
@media (max-width: 540px) {
  .mobile .shell {
    grid-template-columns: minmax(0, 1fr);
    min-height: 23rem;
  }
  .mobile .if-ui small {
    flex-basis: 100%;
  }
}
</style>
