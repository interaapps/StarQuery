<script lang="ts" setup>
import { computed, ref } from 'vue'
import { useMobileLayout } from '@/composables/useMobileLayout'
import Button from 'primevue/button'
import Menu from 'primevue/menu'
import { canCreateInterface, openInterface } from '@/components/interfaces/navigation'
import { useOpenCommandPalette } from '@/services/workspace-actions'
import { useWorkflows } from '@/components/workflows/workspace'
import WorkflowSidebar from '@/components/workflows/WorkflowSidebar.vue'
import InterfaceSidebar from '@/components/interfaces/InterfaceSidebar.vue'
import ResizeKnob from '@/components/ResizeKnob.vue'
import SidebarResourceSource from '@/components/sidebar/SidebarResourceSource.vue'
import SidebarSQLSource from '@/components/sidebar/SidebarSQLSource.vue'
import CreateDataSourceDialog from '@/components/sidebar/CreateDataSourceDialog.vue'
import { isSqlDataSource } from '@/datasources/registry'
import { getErrorMessage } from '@/services/error-message'
import { dataSourceConfigPermissionTargets } from '@/services/permissions'
import { useAuthStore } from '@/stores/auth-store.ts'
import { useToast } from 'primevue/usetoast'
import { useWorkspaceStore } from '@/stores/workspace-store.ts'
import type { DataSourceType } from '@/types/sql'
import type { DataSourceRecord } from '@/types/workspace'

defineProps<{ canCreateProject: boolean }>()
defineEmits<{ createProject: [] }>()
const { mobile } = useMobileLayout()
const flows = useWorkflows()
const palette = useOpenCommandPalette()
const shortcut = /Mac/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'
const sidebarWidth = defineModel<number>('sidebarWidth')
const workspaceStore = useWorkspaceStore()
const authStore = useAuthStore()
const toast = useToast()

const createDialogVisible = ref(false)
const editDialogVisible = ref(false)
const editingSource = ref<DataSourceRecord | null>(null)
const canCreateDataSource = computed(() =>
  workspaceStore.currentProjectId
    ? authStore.hasPermission(
        dataSourceConfigPermissionTargets(workspaceStore.currentProjectId, '*'),
      )
    : false,
)

const addMenu = ref<InstanceType<typeof Menu>>()
const createItems = computed(() => [
  ...(canCreateDataSource.value
    ? [
        {
          label: 'Add datasource',
          icon: 'ti ti-database-plus',
          command: () => {
            createDialogVisible.value = true
          },
        },
      ]
    : []),
  ...(flows.canEdit
    ? [
        {
          label: 'New workflow',
          icon: 'ti ti-automation',
          command: () => {
            flows.edit = {}
          },
        },
      ]
    : []),
  ...(canCreateInterface()
    ? [{ label: 'New interface', icon: 'ti ti-layout-dashboard', command: () => openInterface() }]
    : []),
])
function add(event: MouseEvent) {
  const items = createItems.value
  if (items.length === 1) items[0].command()
  else addMenu.value?.toggle(event)
}

const openEditDialog = (source: DataSourceRecord) => {
  editingSource.value = source
  editDialogVisible.value = true
}

const createDataSource = async (payload: {
  name: string
  type: DataSourceType
  config: Record<string, unknown>
}) => {
  try {
    await workspaceStore.createDataSource(payload)
    createDialogVisible.value = false
    toast.add({
      severity: 'success',
      summary: 'Datasource created',
      detail: `${payload.name} is ready`,
      life: 2200,
    })
  } catch (error) {
    toast.add({
      severity: 'error',
      summary: 'Datasource creation failed',
      detail: getErrorMessage(error, 'The datasource could not be created'),
      life: 3200,
    })
  }
}

const updateDataSource = async (
  sourceId: string,
  payload: {
    name: string
    type: DataSourceType
    config: Record<string, unknown>
  },
) => {
  try {
    await workspaceStore.updateDataSource(sourceId, payload)
    toast.add({
      severity: 'success',
      summary: 'Datasource updated',
      detail: `${payload.name} was saved`,
      life: 2200,
    })
    editDialogVisible.value = false
    editingSource.value = null
  } catch (error) {
    toast.add({
      severity: 'error',
      summary: 'Datasource update failed',
      detail: getErrorMessage(error, 'The datasource could not be updated'),
      life: 3200,
    })
  }
}
</script>

<template>
  <div
    class="source-explorer border-r app-border px-0.5 relative h-full min-h-0 flex flex-col sidenav-elements"
  >
    <div class="explorer-header region-drag flex h-9 shrink-0 items-center gap-0.5 px-1">
      <h1 v-if="mobile" class="flex-1 px-2 text-lg font-semibold">Explorer</h1>
      <span v-else class="min-w-0 flex-1 truncate px-1.5 text-sm opacity-45 select-none">
        {{ workspaceStore.currentProject?.name || 'No project selected' }}
      </span>
      <Button
        class="region-no-drag size-7 shrink-0 p-0"
        severity="secondary"
        text
        size="small"
        icon="ti ti-search text-base"
        aria-label="Command palette"
        v-tooltip.bottom="'Search (' + shortcut + ')'"
        @click="palette.emit()"
      />
      <Button
        icon="ti ti-plus text-lg"
        size="small"
        severity="secondary"
        text
        class="region-no-drag size-7 shrink-0 p-0"
        :aria-label="createItems.length === 1 ? createItems[0].label : 'Add to project'"
        v-tooltip.bottom="createItems.length === 1 ? createItems[0].label : 'Add to project'"
        :disabled="!workspaceStore.currentProject || !createItems.length"
        @click="add"
      />
      <Menu ref="addMenu" popup :model="createItems" class="text-sm" />
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto scrollbar-hidden flex flex-col gap-0 px-1 pb-2">
      <div
        v-if="workspaceStore.serverError"
        class="rounded-xl border border-amber-500/20 bg-amber-500/8 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
      >
        {{ workspaceStore.serverError }}
      </div>

      <SidebarSQLSource
        v-for="source of workspaceStore.dataSources.filter((source) =>
          isSqlDataSource(source.type, workspaceStore.serverInfo),
        )"
        :key="source.id"
        :source="source"
        @edit-datasource="openEditDialog(source)"
      />
      <SidebarResourceSource
        v-for="source of workspaceStore.dataSources.filter(
          (source) => !isSqlDataSource(source.type, workspaceStore.serverInfo),
        )"
        :key="source.id"
        :source="source"
        @edit-datasource="openEditDialog(source)"
      />
      <InterfaceSidebar v-if="workspaceStore.currentProject" />
      <WorkflowSidebar v-if="workspaceStore.currentProject" />
      <div
        v-if="mobile && workspaceStore.hydrated && !workspaceStore.serverError"
        class="explorer-empty m-auto flex-col items-center gap-3 px-5 text-center text-sm"
      >
        <i class="ti ti-database text-3xl opacity-50" />
        <template v-if="workspaceStore.currentProject">
          <p class="opacity-70">This workspace is empty.</p>
          <Button
            v-if="canCreateDataSource"
            icon="ti ti-plus"
            label="Add datasource"
            size="small"
            @click="createDialogVisible = true"
          />
        </template>
        <template v-else>
          <p class="opacity-70">No workspace available.</p>
          <Button
            v-if="canCreateProject && workspaceStore.currentServer"
            icon="ti ti-plus"
            label="Create workspace"
            size="small"
            @click="$emit('createProject')"
          />
        </template>
      </div>
    </div>

    <ResizeKnob
      v-if="!mobile"
      :min-width="230"
      :max-width="460"
      v-model:width="sidebarWidth"
      class="absolute right-[-0.3rem] top-0"
    />

    <CreateDataSourceDialog v-model:visible="createDialogVisible" @submit="createDataSource" />
    <CreateDataSourceDialog
      v-model:visible="editDialogVisible"
      :source="editingSource"
      @update:visible="
        (nextVisible) => {
          if (!nextVisible) editingSource = null
        }
      "
      @submit="(payload) => editingSource && updateDataSource(editingSource.id, payload)"
    />
  </div>
</template>
