<script setup lang="ts">
import { ref, watch } from 'vue'
import { useAgentStore } from '@/stores/agent-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { createBackendClient } from '@/services/backend-api'
import { sourceContext } from '@/services/workspace-actions'
import { schemaAttachment } from '@/services/agent-context'
import { supportsTableBrowser } from '@/datasources/registry'
import type { SQLTableDetails } from '@/types/sql'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import Select from 'primevue/select'

const agent = useAgentStore()
const workspace = useWorkspaceStore()
const visible = ref(false)
const tables = ref<string[]>([])
const name = ref('')
const busy = ref(false)
const failure = ref('')
let request: AbortController | undefined

watch([visible, () => agent.sourceId], async ([show], _, cleanup) => {
  tables.value = []
  name.value = ''
  failure.value = ''
  const source = agent.source
  const data = source && sourceContext(source)
  if (!show || !data) return
  const controller = (request = new AbortController())
  cleanup(() => controller.abort())
  busy.value = true
  try {
    const reply = await createBackendClient(data.serverUrl).get<{ name: string }[]>(
      '/api/projects/' + data.projectId + '/sources/' + data.sourceId + '/tables',
      { signal: controller.signal },
    )
    if (!controller.signal.aborted) tables.value = reply.data.map((t) => t.name)
  } catch {
    if (!controller.signal.aborted) failure.value = 'Could not load tables.'
  } finally {
    if (!controller.signal.aborted) busy.value = false
  }
})

async function add() {
  const data = agent.source && sourceContext(agent.source)
  const signal = request?.signal
  if (!data || !signal || !name.value || busy.value) return
  busy.value = true
  try {
    const details = await createBackendClient(data.serverUrl).get<SQLTableDetails>(
      '/api/projects/' +
        data.projectId +
        '/sources/' +
        data.sourceId +
        '/tables/' +
        encodeURIComponent(name.value),
      { signal },
    )
    if (signal.aborted) return
    agent.add(data, schemaAttachment(details.data))
    visible.value = false
  } catch {
    if (!signal.aborted) failure.value = 'Could not load the schema.'
  } finally {
    if (!signal.aborted) busy.value = false
  }
}
</script>
<template>
  <Button
    v-if="agent.source && supportsTableBrowser(agent.source.type, workspace.serverInfo)"
    icon="ti ti-paperclip"
    severity="secondary"
    text
    size="small"
    aria-label="Attach schema"
    v-tooltip.top="'Attach table schema'"
    @click="visible = true"
  />
  <Dialog v-model:visible="visible" modal header="Attach table schema" class="w-96 max-w-[94vw]">
    <p class="mb-3 text-xs opacity-70">
      Share column names, data types and primary keys from {{ agent.source?.name }}. No rows will be
      included.
    </p>
    <Select
      filter
      class="w-full"
      v-model="name"
      :options="tables"
      aria-label="Table name"
      placeholder="Choose a table"
      :disabled="busy"
      :loading="busy"
    />
    <p v-if="failure" role="alert" class="mt-2 text-sm text-red-500">{{ failure }}</p>
    <template #footer
      ><Button size="small" label="Attach" :disabled="!name || busy" @click="add"
    /></template>
  </Dialog>
</template>
