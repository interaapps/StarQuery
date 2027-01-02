<script setup lang="ts">
import EndpointSelect from '@/datasources/http/EndpointSelect.vue'
import { isRead, httpInputs, type HttpConfig } from '../../../../types/http.mts'
import { computed, ref } from 'vue'
import Dialog from 'primevue/dialog'
import { uid, type Widget } from '../interfaces/model'
import { useWorkflows, makeStep, makeHttpStep } from './workspace'
import { parameterNames, rowAction, type RowAction } from '../../../../types/workflows.mts'
import WorkflowPicker from './WorkflowPicker.vue'
import SqlBlock from './SqlBlock.vue'
import InputMapping from './InputMapping.vue'
const props = defineProps<{ item: Widget; fields: string[] }>()
const actions = defineModel<RowAction[]>()
const flows = useWorkflows()
const draft = ref<RowAction>()
const error = ref('')
const sources = computed(() => flows.sources.filter((s) => flows.accepts('sql', s)))
const source = computed(() => sources.value.find((s) => s.id === draft.value?.source))
const apis = computed(() => flows.sources.filter((s) => s.type === 'http'))
const api = computed(() => apis.value.find((s) => s.id === draft.value?.source))
const http = computed(() => api.value?.config as HttpConfig | undefined)
const endpoints = computed(
  () =>
    http.value?.endpoints.filter(
      (ep) => isRead(ep.method) || (api.value && flows.accepts('httpWrite', api.value)),
    ) ?? [],
)
const endpoint = computed(() => endpoints.value.find((ep) => ep.id === draft.value?.endpointId))
const variables = computed(() =>
  http.value && endpoint.value ? httpInputs(http.value, endpoint.value) : [],
)
const params = computed(() => parameterNames(draft.value?.sql ?? '', source.value?.type ?? ''))
function edit(action?: RowAction) {
  error.value = ''
  draft.value = action
    ? JSON.parse(JSON.stringify(action))
    : {
        id: uid(),
        kind: 'sql',
        label: 'Run action',
        style: 'default',
        source:
          sources.value.find((s) => s.id === props.item.source)?.id ?? sources.value[0]?.id ?? '',
        sql: '',
      }
}
function setKind(kind: RowAction['kind']) {
  if (!draft.value || draft.value.kind === kind) return
  draft.value.kind = kind
  if (kind === 'http') draft.value.source = apis.value[0]?.id
  if (kind === 'sql') draft.value.source = sources.value[0]?.id
  draft.value.columns = {}
  error.value = ''
}
function changeApi() {
  if (!draft.value) return
  draft.value.endpointId = undefined
  draft.value.columns = {}
}
function convert() {
  const a = draft.value!
  flows.edit = {
    seed: { name: a.label, description: '', steps: [makeStep('sql', a.source, a.sql)] },
    picked: (entry) => {
      a.kind = 'workflow'
      a.workflowId = entry.id
    },
  }
}
function moveUp(i: number) {
  if (!actions.value || i < 1) return
  const items = [...actions.value]
  items.splice(i - 1, 0, ...items.splice(i, 1))
  actions.value = items
}
function apply() {
  const a = draft.value!
  try {
    if (a.kind === 'sql') {
      if (!source.value) throw new Error('Choose a SQL datasource with write access.')
      flows.prepare({ name: a.label, description: '', steps: [makeStep('sql', a.source, a.sql)] })
    } else if (a.kind === 'http') {
      flows.prepare({
        name: a.label,
        description: '',
        steps: [makeHttpStep(api.value, a.endpointId, {}, a.columns)],
      })
    } else if (!flows.list.some((s) => s.id === a.workflowId)) throw new Error('Choose a workflow.')
    const action = rowAction.parse({
      ...a,
      label: a.label.trim(),
      source: a.kind === 'workflow' ? undefined : a.source,
      endpointId: a.kind === 'http' ? a.endpointId : undefined,
      workflowId: a.kind === 'workflow' ? a.workflowId : undefined,
      sql: a.kind === 'sql' ? a.sql : undefined,
    })
    const list = actions.value ?? []
    const index = list.findIndex((x) => x.id === action.id)
    actions.value =
      index < 0 ? [...list, action] : list.map((x) => (x.id === action.id ? action : x))
    draft.value = undefined
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Check the action.'
  }
}
</script>
<template>
  <h4>{{ item.kind === 'table' ? 'Row' : 'Card' }} buttons</h4>
  <div v-for="(a, i) in actions" :key="a.id" class="flex items-center gap-1">
    <button class="if-btn !justify-start flex-1 min-w-0" @click="edit(a)">
      <i
        v-if="a.kind !== 'http'"
        class="ti"
        :class="a.kind === 'sql' ? 'ti-file-type-sql' : 'ti-automation'"
      /><span class="truncate">{{ a.label }}</span>
    </button>
    <button v-if="i > 0" aria-label="Move action up" class="if-icon" @click="moveUp(i)">
      <i class="ti ti-arrow-up" />
    </button>
    <button
      class="if-icon"
      aria-label="Remove action"
      @click="actions = actions?.filter((x) => x.id !== a.id)"
    >
      <i class="ti ti-trash" />
    </button>
  </div>
  <button class="if-btn" :disabled="(actions?.length ?? 0) >= 12" @click="edit()">
    <i class="ti ti-plus" />Add action button
  </button>
  <Dialog
    modal
    :visible="!!draft"
    :draggable="false"
    header="Action button"
    class="w-[36rem] max-w-[94vw]"
    @update:visible="draft = undefined"
  >
    <div v-if="draft" class="if-ui if-fields">
      <div class="if-pair">
        <label
          >Button label<input v-model="draft.label" aria-label="Button label" maxlength="120"
        /></label>
        <label
          >Style<select v-model="draft.style">
            <option value="default">Default</option>
            <option value="primary">Primary</option>
            <option value="danger">Danger</option>
          </select></label
        >
      </div>
      <div class="grid grid-cols-3 gap-2 border-y app-border py-3">
        <button
          v-for="k in ['sql', 'http', 'workflow'] as const"
          :key="k"
          class="if-btn"
          :aria-pressed="draft.kind === k"
          :class="{ chosen: draft.kind === k }"
          @click="setKind(k)"
        >
          <i
            v-if="k !== 'http'"
            class="ti"
            :class="k === 'sql' ? 'ti-file-type-sql' : 'ti-automation'"
          />{{ k === 'http' ? 'HTTP' : k === 'sql' ? 'SQL script' : 'Workflow' }}
        </button>
      </div>
      <template v-if="draft.kind === 'sql'">
        <label
          >Run on<select v-model="draft.source" aria-label="Action datasource">
            <option value="">Choose datasource…</option>
            <option v-for="s in sources" :key="s.id" :value="s.id">
              {{ s.name }} · {{ s.type }}
            </option>
          </select></label
        >
        <SqlBlock
          :model-value="draft.sql ?? ''"
          :source="source"
          @update:model-value="draft.sql = $event"
        />
        <InputMapping v-model="draft.columns" :fields="fields" :inputs="params" />
        <button
          v-if="flows.canEdit && draft.sql?.trim()"
          class="if-btn justify-self-start"
          @click="convert"
        >
          <i class="ti ti-automation" />Save as workflow
        </button>
      </template>
      <template v-else-if="draft.kind === 'http'">
        <label
          >HTTP datasource<select v-model="draft.source" @change="changeApi">
            <option v-for="s in apis" :key="s.id" :value="s.id">{{ s.name }}</option>
          </select></label
        >
        <label
          >Endpoint<EndpointSelect v-model="draft.endpointId" :endpoints="endpoints" @change="draft.columns = {}" /></label
        >
        <InputMapping
          v-if="http && endpoint"
          v-model="draft.columns"
          :fields="fields"
          :inputs="variables.map((v) => v.name)"
          :optional="variables.filter((v) => v.optional || v.value).map((v) => v.name)"
        />
      </template>
      <WorkflowPicker
        v-else
        v-model="draft.workflowId"
        v-model:columns="draft.columns"
        row
        :fields="fields"
      />
      <label
        >Confirmation message<input v-model="draft.confirm" placeholder="Optional" maxlength="1024"
      /></label>
      <small
        >Available in preview and published interfaces. SQL requires write access and review.</small
      >
      <p v-if="error" role="alert" class="text-red-500">{{ error }}</p>
    </div>
    <template #footer
      ><div class="if-ui flex gap-2">
        <button class="if-btn" @click="draft = undefined">Cancel</button>
        <button class="if-btn if-primary" :disabled="!draft?.label.trim()" @click="apply">
          Apply button
        </button>
      </div></template
    >
  </Dialog>
</template>
