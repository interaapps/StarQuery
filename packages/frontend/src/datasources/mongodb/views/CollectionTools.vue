<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import Select from 'primevue/select'
import JsonEditor from '@/components/editors/JsonEditor.vue'
import JsonTree from '@/components/analysis/JsonTree.vue'
import { createBackendClient } from '@/services/backend-api'
import { getErrorMessage } from '@/services/error-message'
import type { DataSourceBrowserTabData } from '@/types/datasources'
import { useToast } from 'primevue/usetoast'
const toast = useToast()
const props = defineProps<{
  data: DataSourceBrowserTabData
  database: string
  collection: string
  documents: { value: Record<string, unknown> }[]
}>()
const client = createBackendClient(props.data.serverUrl)
const url =
  '/api/projects/' + props.data.projectId + '/sources/' + props.data.sourceId + '/mongodb/query'
const visible = ref(false),
  mode = ref('Pipeline'),
  error = ref(''),
  busy = ref(false),
  live = ref(false)
const modes = ['Pipeline', 'Schema', 'Changes']
const examples: Record<string, string> = {
  $match: '{}',
  $group: '{"_id": "$status", "count": {"$sum": 1}}',
  $sort: '{"count": -1}',
  $project: '{"_id": 1}',
  $limit: '10',
  $skip: '0',
  $unwind: '"$items"',
  $count: '"count"',
  $lookup: '{"from":"customers","localField":"customerId","foreignField":"_id","as":"customer"}',
  $set: '{}',
  $sample: '{"size": 20}',
  $unset: '"field"',
}
const stages = ref([{ op: '$match', body: '{}' }])
const selected = ref(0)
const stage = computed(() => stages.value[selected.value])
const output = ref<unknown[]>([])
const events = ref<unknown[]>([])
const schema = computed(() => {
  const fields = new Map<string, { count: number; types: Set<string> }>()
  function visit(doc: Record<string, unknown>, prefix = '', depth = 0) {
    for (const [key, value] of Object.entries(doc)) {
      const path = prefix + key
      const field = fields.get(path) ?? { count: 0, types: new Set<string>() }
      const tag = value && typeof value === 'object' ? Object.keys(value)[0] : ''
      const type =
        value === null
          ? 'null'
          : Array.isArray(value)
            ? 'array'
            : tag?.startsWith('$')
              ? tag.slice(1)
              : typeof value
      field.count++
      field.types.add(type)
      fields.set(path, field)
      if (type === 'object' && depth < 6)
        visit(value as Record<string, unknown>, path + '.', depth + 1)
    }
  }
  props.documents.forEach((d) => visit(d.value))
  return [...fields].map(([path, f]) => ({
    path,
    types: [...f.types].join(' · '),
    frequency: Math.round((100 * f.count) / props.documents.length),
  }))
})
let controller: AbortController | undefined
function stop() {
  controller?.abort()
  live.value = false
  busy.value = false
}
function change(index: number) {
  selected.value = index
  output.value = []
  error.value = ''
}
function add() {
  stages.value.push({ op: '$limit', body: '10' })
  change(stages.value.length - 1)
}
function remove() {
  stages.value.splice(selected.value, 1)
  change(Math.max(0, selected.value - 1))
}
function move(by: number) {
  const i = selected.value
  stages.value.splice(i + by, 0, ...stages.value.splice(i, 1))
  change(i + by)
}
async function copyPipeline() {
  try {
    const pipeline = stages.value.map((s) => ({ [s.op]: JSON.parse(s.body) }))
    await navigator.clipboard.writeText(JSON.stringify(pipeline, null, 2))
    toast.add({ severity: 'success', summary: 'Pipeline copied', life: 1500 })
  } catch (e) {
    error.value = getErrorMessage(e, 'Could not copy pipeline')
  }
}
function update() {
  stage.value.body = examples[stage.value.op]
}
watch([visible, mode], () => {
  stop()
  error.value = ''
})
watch(
  [stages, selected],
  () => {
    if (!live.value) stop()
    output.value = []
  },
  { deep: true },
)
onBeforeUnmount(stop)
async function run(changes = false) {
  stop()
  const request = (controller = new AbortController())
  busy.value = true
  live.value = changes
  error.value = ''
  if (changes) events.value = []
  else output.value = []
  try {
    const target = { database: props.database, collection: props.collection }
    if (!changes) {
      const pipeline = stages.value
        .slice(0, selected.value + 1)
        .map((s) => ({ [s.op]: JSON.parse(s.body) }))
      const { data } = await client.post(
        url,
        { ...target, mode: 'pipeline', pipeline },
        { signal: request.signal },
      )
      if (!request.signal.aborted) output.value = data.documents
    } else {
      let token: unknown
      while (!request.signal.aborted) {
        const { data } = await client.post(
          url,
          { ...target, mode: 'changes', token },
          { signal: request.signal },
        )
        if (request.signal.aborted) break
        token = data.token
        events.value = [...data.events.reverse(), ...events.value].slice(0, 100)
        if (!data.events.length) await new Promise((r) => setTimeout(r, 350))
      }
    }
  } catch (e) {
    if (!request.signal.aborted) error.value = getErrorMessage(e, 'Could not load collection data')
  } finally {
    if (controller === request) stop()
  }
}
</script>
<template>
  <Button
    size="small"
    text
    severity="secondary"
    icon="ti ti-adjustments"
    label="Collection tools"
    @click="visible = true"
  />
  <Dialog
    v-model:visible="visible"
    modal
    :header="database + '.' + collection"
    class="w-[52rem] max-w-[94vw]"
  >
    <div class="flex gap-2 mb-4 border-b app-border pb-2">
      <Button
        v-for="m in modes"
        :key="m"
        size="small"
        :text="mode !== m"
        :severity="mode === m ? 'primary' : 'secondary'"
        :label="m"
        @click="mode = m"
      />
    </div>
    <div v-if="mode === 'Pipeline'" class="collection-pipeline grid grid-cols-[10rem_1fr] gap-4">
      <div class="flex flex-col gap-1 max-h-60 overflow-auto">
        <Button
          v-for="(s, i) in stages"
          :key="i"
          size="small"
          :text="selected !== i"
          severity="secondary"
          :label="i + 1 + ' · ' + s.op"
          @click="change(i)"
        />
        <Button
          text
          size="small"
          icon="ti ti-plus"
          label="Add stage"
          :disabled="stages.length >= 40"
          @click="add"
        /><Button
          text
          severity="secondary"
          size="small"
          label="Copy pipeline"
          icon="ti ti-copy"
          @click="copyPipeline"
        />
      </div>
      <div class="min-w-0 space-y-2">
        <div class="flex gap-1 items-center">
          <Select
            size="small"
            v-model="stage.op"
            :options="Object.keys(examples)"
            @change="update"
          />
          <Button
            text
            icon="ti ti-arrow-up"
            aria-label="Move up"
            severity="secondary"
            :disabled="!selected"
            @click="move(-1)"
          />
          <Button
            text
            icon="ti ti-arrow-down"
            aria-label="Move down"
            severity="secondary"
            :disabled="selected === stages.length - 1"
            @click="move(1)"
          />
          <Button
            text
            icon="ti ti-trash"
            severity="secondary"
            aria-label="Remove stage"
            :disabled="stages.length === 1"
            @click="remove"
          />
          <Button
            class="ml-auto"
            size="small"
            :label="'Preview through ' + (selected + 1)"
            :loading="busy"
            @click="run()"
          />
        </div>
        <JsonEditor v-model="stage.body" height="140px" @submit="run()" />
        <p class="text-xs opacity-60">{{ output.length }} documents · preview limited to 50</p>
      </div>
    </div>
    <div v-if="mode === 'Schema'" class="text-xs">
      <p class="opacity-60 mb-2">
        Field frequency across {{ documents.length }} documents on the current page
      </p>
      <div
        v-for="field in schema"
        :key="field.path"
        class="grid grid-cols-[1fr_1fr_4rem] border-b app-border py-2 gap-3"
      >
        <code class="break-all">{{ field.path }}</code
        ><span>{{ field.types }}</span
        ><span class="text-right">{{ field.frequency }}%</span>
      </div>
    </div>
    <div v-if="mode === 'Changes'" class="flex items-center gap-4">
      <Button
        size="small"
        :label="live ? 'Stop listening' : 'Watch changes'"
        :icon="live ? 'ti ti-player-stop' : 'ti ti-activity'"
        @click="live ? stop() : run(true)"
      />
      <span class="text-xs opacity-65"
        >Latest 100 events · requires a replica set or sharded cluster</span
      >
    </div>
    <p v-if="error" class="text-red-500 text-sm mt-3">{{ error }}</p>
    <div v-if="mode !== 'Schema'" class="max-h-[36vh] overflow-auto mono text-xs mt-3">
      <div
        v-for="(doc, i) in mode === 'Changes' ? events : output"
        :key="i"
        class="border-t app-border py-2"
      >
        <JsonTree :value="doc" />
      </div>
    </div>
  </Dialog>
</template>
