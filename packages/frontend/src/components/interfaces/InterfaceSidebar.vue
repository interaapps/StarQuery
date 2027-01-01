<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useAuthStore } from '@/stores/auth-store'
import { useTabsStore } from '@/stores/tabs-store'
import { createBackendClient } from '@/services/backend-api'
import { openInterface, useInterfaceChanges } from './navigation'
import type { Summary } from './model'
import SidebarSourceSection from '@/components/sidebar/source/SidebarSourceSection.vue'
const ws = useWorkspaceStore(),
  auth = useAuthStore(),
  tabs = useTabsStore()
const active = computed(() => tabs.tabs[tabs.currentTab])
const items = ref<Summary[]>([]),
  expanded = ref(true),
  failed = ref(false),
  version = ref(0)
useInterfaceChanges().on(() => {
  expanded.value = true
  version.value++
})
watch(
  () => [ws.currentServer?.url, ws.currentProjectId, auth.currentUser?.id, version.value],
  async (_, __, cleanup) => {
    const server = ws.currentServer,
      project = ws.currentProjectId
    items.value = []
    failed.value = false
    if (!server || !project) return
    const abort = new AbortController()
    cleanup(() => abort.abort())
    try {
      const { data } = await createBackendClient(server.url).get<Summary[]>(
        '/api/projects/' + project + '/interfaces',
        { signal: abort.signal },
      )
      if (!abort.signal.aborted) items.value = data.sort((a, b) => a.name.localeCompare(b.name))
    } catch {
      if (!abort.signal.aborted) failed.value = true
    }
  },
  { immediate: true },
)
</script>
<template>
  <SidebarSourceSection
    v-if="items.length || failed"
    name="Interfaces"
    source-icon="layout-dashboard"
    action-icon="ti ti-refresh"
    action-label="Refresh interfaces"
    v-model:expanded="expanded"
    @toggle="expanded = !expanded"
    @action="version++"
  >
    <template #items>
      <button v-if="failed" class="text-xs opacity-70 px-2" @click="version++">
        Interfaces unavailable · Retry
      </button>
      <button
        v-for="item in items"
        :key="item.id"
        class="w-full cursor-pointer text-sm text-left rounded-md px-2 py-1.5 truncate hover:bg-neutral-500/10"
        :class="{
          'text-primary-500 bg-primary-500/10':
            active?.type === 'interface' &&
            'entryId' in active.data &&
            active.data.entryId === item.id,
        }"
        @click="openInterface(item)"
      >
        <i class="ti mr-1 opacity-60" :class="item.published ? 'ti-app-window' : 'ti-pencil'" />
        {{ item.name }}
      </button>
    </template>
  </SidebarSourceSection>
</template>
