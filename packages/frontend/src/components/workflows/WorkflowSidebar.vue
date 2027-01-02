<script setup lang="ts">
import { useCopyLink } from '@/services/link-actions'
import { useWorkspaceStore } from '@/stores/workspace-store'
const copy = useCopyLink(),
  ws = useWorkspaceStore()
import { ref } from 'vue'
import { useWorkflows } from './workspace'
import SidebarSourceSection from '../sidebar/source/SidebarSourceSection.vue'
const flows = useWorkflows(),
  expanded = ref(true)
</script>
<template>
  <SidebarSourceSection
    v-if="flows.list.length"
    name="Workflows"
    source-icon="automation"
    action-icon="ti ti-refresh"
    action-label="Refresh workflows"
    v-model:expanded="expanded"
    @toggle="expanded = !expanded"
    @action="flows.refresh"
  >
    <template #items>
      <button v-if="flows.error" class="text-xs opacity-70 text-left p-2" @click="flows.refresh">
        Workflows unavailable · Retry
      </button>
      <div
        v-for="item in flows.list"
        :key="item.id"
        class="flex items-center pl-1 gap-1 rounded-lg hover:bg-neutral-500/10"
      >
        <button
          class="flex items-center gap-2 min-w-0 flex-1 py-1.5 px-1 text-sm text-left cursor-pointer"
          :title="item.description || item.name"
          @click="flows.canEdit ? (flows.edit = { id: item.id }) : (flows.run = { id: item.id })"
        >
          <i class="ti ti-route opacity-60" /><span class="truncate">{{ item.name }}</span>
        </button>
        <button
          v-if="ws.currentProjectId"
          title="Copy StarQuery link"
          aria-label="Copy workflow link"
          class="ti ti-link p-1 opacity-65"
          @click="copy({ kind: 'workflow', project: ws.currentProjectId, name: item.id })"
        />
        <button
          :aria-label="'Run ' + item.name"
          title="Review and run"
          class="cursor-pointer rounded p-1.5 hover:text-primary-500 hover:bg-primary-500/10"
          @click="flows.run = { id: item.id }"
        >
          <i class="ti ti-player-play" />
        </button>
      </div>
    </template>
  </SidebarSourceSection>
</template>
