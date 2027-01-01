<script setup lang="ts">
import { openInterface, canCreateInterface } from '@/components/interfaces/navigation'
import Dialog from 'primevue/dialog'
import { defineAsyncComponent, watch } from 'vue'
import { openSql } from '@/services/workspace-actions'
import { generate, operations } from '@/datasources/shared-sql/generate'
import { browseSchema } from '@/datasources/shared-sql/lookup-literal'
import { getErrorMessage } from '@/services/error-message'
import { confirmProduction } from '@/services/production'
import { openSource, sourceContext } from '@/services/workspace-actions'

import { computed, ref, useTemplateRef } from 'vue'
import ContextMenu, { type ContextMenuMethods } from 'primevue/contextmenu'
import { useConfirm } from 'primevue/useconfirm'
import { useToast } from 'primevue/usetoast'
import { savedSqlGroups } from '@/datasources/shared-sql/saved-sql'
import SavedSqlSidebar from '@/components/sidebar/SavedSqlSidebar.vue'
import SidebarSourceItemButton from '@/components/sidebar/source/SidebarSourceItemButton.vue'
import SidebarSourceSection from '@/components/sidebar/source/SidebarSourceSection.vue'
import CreateSQLTableDialog from '@/components/sources/database/CreateSQLTableDialog.vue'
import EditSQLTableDialog from '@/components/sources/database/EditSQLTableDialog.vue'
import {
  getRegisteredDataSourceDefinition,
  supportsSchemaEditor,
  supportsTableCreate,
  supportsTableBrowser,
} from '@/datasources/registry'
import {
  dataSourceConfigPermissionTargets,
  dataSourceReadPermissionTargets,
  dataSourceWritePermissionTargets,
} from '@/services/permissions'
import { useAuthStore } from '@/stores/auth-store.ts'
import { useTabsStore } from '@/stores/tabs-store.ts'
import { useWorkspaceStore } from '@/stores/workspace-store.ts'
import type { DataSourceRecord } from '@/types/workspace'
import type { SavedSql, SQLQueryTabData, SQLTableTabData } from '@/types/sql'
import { isSqlTableTab } from '@/types/tabs'

const props = defineProps<{
  source: DataSourceRecord
}>()

const emit = defineEmits<{
  editDatasource: []
}>()

const workspaceStore = useWorkspaceStore()
const authStore = useAuthStore()
const tabsStore = useTabsStore()
const confirm = useConfirm()
const toast = useToast()

const isExpanded = ref(false)
const isLoading = ref(false)
const tables = ref<Array<{ name: string }>>([])
const selectedTableName = ref<string | null>(null)
const createTableVisible = ref(false)
const editTableVisible = ref(false)

const sourceMenu = useTemplateRef<ContextMenuMethods>('sourceMenu')
const tableMenu = useTemplateRef<ContextMenuMethods>('tableMenu')

const sourceIcon = computed(
  () => getRegisteredDataSourceDefinition(props.source.type, workspaceStore.serverInfo).icon,
)
const canBrowseTables = computed(() =>
  supportsTableBrowser(props.source.type, workspaceStore.serverInfo),
)
const canQuerySource = computed(() =>
  workspaceStore.currentProjectId
    ? authStore.hasPermission(
        dataSourceReadPermissionTargets(workspaceStore.currentProjectId, props.source.id),
      )
    : false,
)
const canManageSource = computed(() =>
  workspaceStore.currentProjectId
    ? authStore.hasPermission(
        dataSourceConfigPermissionTargets(workspaceStore.currentProjectId, props.source.id),
      )
    : false,
)
const canWriteSource = computed(() =>
  workspaceStore.currentProjectId
    ? authStore.hasPermission(
        dataSourceWritePermissionTargets(workspaceStore.currentProjectId, props.source.id),
      )
    : false,
)
function createSavedSql(kind: SavedSql['kind']) {
  const data = sourceContext(props.source)
  if (!data || !canWriteSource.value) return
  tabsStore.openNewTab({
    id: tabsStore.createTransientTabId('database.sql.query'),
    name: kind === 'view' ? 'New virtual view' : 'New script',
    type: 'database.sql.query',
    data: { ...data, draftKind: kind, initialQuery: kind === 'view' ? 'SELECT * FROM ' : '' },
  })
}

const ObjectExplorer = defineAsyncComponent(
  () => import('@/datasources/shared-sql/views/ObjectExplorer.vue'),
)
const Administration = defineAsyncComponent(
  () => import('@/datasources/shared-sql/views/DatabaseAdministration.vue'),
)
const BackupRestore = defineAsyncComponent(
  () => import('@/datasources/shared-sql/views/BackupRestore.vue'),
)
const tool = ref('')
const toolContext = computed(() => sourceContext(props.source))
const names = computed(() => tables.value.map((t) => t.name))
const admin = ref(false)
const base = computed(
  () => '/api/projects/' + props.source.projectId + '/sources/' + props.source.id,
)
watch(
  () => [base.value, canWriteSource.value, authStore.currentUser?.id, props.source.type],
  async (_, __, cleanup) => {
    admin.value = false
    if (!canWriteSource.value || !['postgres', 'mysql'].includes(props.source.type)) return
    const controller = new AbortController()
    cleanup(() => controller.abort())
    try {
      const client = await workspaceStore.getClient()
      const { data } = await client.get(base.value + '/query/capabilities', {
        signal: controller.signal,
      })
      if (!controller.signal.aborted) admin.value = data.admin === true
    } catch {
      /* Hide tools if the backend cannot supply capabilities. */
    }
  },
  { immediate: true },
)
async function showTool(label: string) {
  try {
    await loadTables()
    tool.value = label
  } catch (e) {
    toast.add({
      severity: 'error',
      summary: getErrorMessage(e, 'Could not load tables'),
      life: 3000,
    })
  }
}
async function generateForTable(action: string) {
  const ctx = toolContext.value,
    table = selectedTableName.value
  if (!ctx || !table) return
  try {
    const client = await workspaceStore.getClient()
    const { data } = await client.get(base.value + '/tables/' + encodeURIComponent(table))
    const schema = browseSchema(props.source.type, props.source.config.schema)
    openSql(
      ctx,
      generate(action, props.source.type, table, data.columns, [], schema),
      action + ' · ' + table,
    )
  } catch (e) {
    toast.add({ severity: 'warn', summary: getErrorMessage(e, (e as Error).message), life: 4000 })
  }
}
const sourceMenuItems = computed(() => [
  {
    label: 'Run SQL',
    icon: 'ti ti-terminal-2',
    command: openQueryConsole,
    disabled: !canWriteSource.value,
  },
  ...savedSqlGroups.map((group) => ({
    label: group.create,
    icon: 'ti ' + group.icon,
    command: () => createSavedSql(group.kind),
    disabled: !canWriteSource.value,
  })),
  {
    label: 'Schema explorer',
    icon: 'ti ti-schema',
    command: () => openSource(props.source, 'schema'),
    disabled: !canBrowseTables.value || !canQuerySource.value,
  },
  ...(canWriteSource.value && canBrowseTables.value
    ? [
        {
          label: 'Database tools',
          icon: 'ti ti-tool',
          items: [
            {
              label: 'Object explorer',
              icon: 'ti ti-list-tree',
              command: () => showTool('Object explorer'),
            },
            ...(['postgres', 'mysql', 'mariadb', 'sqlite'].includes(props.source.type)
              ? [
                  {
                    label: 'Backup & restore',
                    icon: 'ti ti-database-export',
                    command: () => showTool('Backup & restore'),
                  },
                ]
              : []),
            ...(admin.value
              ? [
                  {
                    label: 'Administration',
                    icon: 'ti ti-lock',
                    command: () => showTool('Administration'),
                  },
                ]
              : []),
          ],
        },
      ]
    : []),
  {
    label: 'Edit datasource',
    icon: 'ti ti-settings-cog',
    command: () => emit('editDatasource'),
    disabled: !canManageSource.value,
  },
  ...(supportsTableCreate(props.source.type, workspaceStore.serverInfo)
    ? [
        {
          label: 'Create table',
          icon: 'ti ti-table-plus',
          command: () => (createTableVisible.value = true),
          disabled: !canWriteSource.value,
        },
      ]
    : []),
  ...(canBrowseTables.value
    ? [{ label: 'Refresh tables', icon: 'ti ti-refresh', command: loadTables }]
    : []),
  { separator: true },
  {
    label: 'Delete datasource',
    icon: 'ti ti-trash',
    command: deleteDatasource,
    disabled: !canManageSource.value,
  },
])
const tableMenuItems = computed(() => [
  ...(canQuerySource.value && canCreateInterface() ? [{
    label: 'Create interface',
    icon: 'ti ti-layout-dashboard',
    command: () => selectedTableName.value && openInterface(undefined, {
      source: props.source.id, table: selectedTableName.value,
    }),
  }] : []),
  {
    label: 'Open table',
    icon: 'ti ti-table',
    command: () => selectedTableName.value && openTable(selectedTableName.value),
    disabled: !canQuerySource.value,
  },
  ...(canWriteSource.value
    ? [
        {
          label: 'Generate SQL',
          icon: 'ti ti-code',
          items: operations
            .filter(
              (label) =>
                label !== 'UPSERT' ||
                ['mysql', 'mariadb', 'sqlite', 'postgres', 'duckdb', 'cockroachdb'].includes(
                  props.source.type,
                ),
            )
            .filter((label) => label !== 'TRUNCATE' || props.source.type !== 'sqlite')
            .map((label) => ({ label, command: () => generateForTable(label) })),
        },
      ]
    : []),
  ...(supportsSchemaEditor(props.source.type, workspaceStore.serverInfo)
    ? [
        {
          label: 'Edit table',
          icon: 'ti ti-edit',
          command: () => selectedTableName.value && (editTableVisible.value = true),
          disabled: !canWriteSource.value,
        },
        {
          label: 'Drop table',
          icon: 'ti ti-trash',
          command: () => selectedTableName.value && dropTable(selectedTableName.value),
          disabled: !canWriteSource.value,
        },
      ]
    : []),
])

const loadTables = async () => {
  if (!workspaceStore.currentProjectId || !canBrowseTables.value) return

  isLoading.value = true
  try {
    const client = await workspaceStore.getClient()
    tables.value = (
      await client.get(
        `/api/projects/${workspaceStore.currentProjectId}/sources/${props.source.id}/tables`,
      )
    ).data
  } finally {
    isLoading.value = false
  }
}

const toggleExpanded = async () => {
  if (!canBrowseTables.value && !canWriteSource.value) {
    return
  }

  isExpanded.value = !isExpanded.value

  if (isExpanded.value) {
    await loadTables()
  }
}

const openTable = async (tableName: string) => {
  if (!canQuerySource.value || !canBrowseTables.value) return
  if (!workspaceStore.currentProjectId) return
  const currentServer = await workspaceStore.resolveCurrentServer()
  if (!currentServer) return

  const tabData: SQLTableTabData = {
    serverId: currentServer.id,
    serverUrl: currentServer.url,
    projectId: workspaceStore.currentProjectId,
    sourceId: props.source.id,
    sourceName: props.source.name,
    sourceType: props.source.type,
    tableName,
  }

  tabsStore.openNewTab({
    id: tabsStore.createTransientTabId(
      `database.sql.table:${tabData.serverId}:${tabData.projectId}:${tabData.sourceId}:${tableName}`,
    ),
    name: tableName,
    type: 'database.sql.table',
    data: tabData,
  })
}

const openQueryConsole = async () => {
  if (!canWriteSource.value) return
  if (!workspaceStore.currentProjectId) return
  const currentServer = await workspaceStore.resolveCurrentServer()
  if (!currentServer) return

  const tabData: SQLQueryTabData = {
    serverId: currentServer.id,
    serverUrl: currentServer.url,
    projectId: workspaceStore.currentProjectId,
    sourceId: props.source.id,
    sourceName: props.source.name,
    sourceType: props.source.type,
  }

  tabsStore.openNewTab({
    id: tabsStore.createTransientTabId(
      `database.sql.query:${tabData.serverId}:${tabData.projectId}:${tabData.sourceId}`,
    ),
    name: `SQL • ${props.source.name}`,
    type: 'database.sql.query',
    data: tabData,
  })
}

const deleteDatasource = async () => {
  if (!canManageSource.value) return
  confirm.require({
    header: 'Delete Datasource',
    message: `Delete datasource ${props.source.name}?`,
    acceptClass: 'p-button-danger',
    accept: async () => {
      await workspaceStore.deleteDataSource(props.source.id)
      tabsStore.closeTabsMatching((tab) => tab.data?.sourceId === props.source.id)
      toast.add({
        severity: 'success',
        summary: 'Datasource deleted',
        detail: `${props.source.name} has been removed`,
        life: 2000,
      })
    },
  })
}

const createTable = async (payload: { tableName: string }) => {
  if (!canWriteSource.value) return
  createTableVisible.value = false
  await loadTables()
  openTable(payload.tableName)
}

const dropTable = async (tableName: string) => {
  if (!canWriteSource.value) return
  if (!workspaceStore.currentProjectId) return

  confirm.require({
    header: 'Drop Table',
    message: `Drop table ${tableName}?`,
    acceptClass: 'p-button-danger',
    accept: async () => {
      const client = await workspaceStore.getClient()
      const data = sourceContext(props.source)
      if (!data || !(await confirmProduction(data, 'Drop table ' + tableName + '?'))) return
      await client.delete(
        `/api/projects/${workspaceStore.currentProjectId}/sources/${props.source.id}/tables/${tableName}`,
      )
      tabsStore.closeTabsMatching(
        (tab) =>
          isSqlTableTab(tab) &&
          tab.data.sourceId === props.source.id &&
          tab.data.tableName === tableName,
      )
      await loadTables()
      toast.add({
        severity: 'success',
        summary: 'Table dropped',
        detail: `${tableName} has been removed`,
        life: 2000,
      })
    },
  })
}

const onTableEdited = async () => {
  await loadTables()
}

const showSourceMenu = (event: MouseEvent) => {
  sourceMenu.value?.show(event)
}

const showTableMenu = (event: MouseEvent, tableName: string) => {
  selectedTableName.value = tableName
  tableMenu.value?.show(event)
}
</script>

<template>
  <SidebarSourceSection
    v-model:expanded="isExpanded"
    :loading="isLoading"
    :collapsible="canBrowseTables || canWriteSource"
    :source-icon="sourceIcon"
    :name="source.name"
    action-icon="ti ti-terminal-2"
    action-label="Open console"
    :action-disabled="!canWriteSource"
    @toggle="toggleExpanded"
    @action="openQueryConsole"
    @source-contextmenu="showSourceMenu"
  >
    <template #items>
      <SavedSqlSidebar v-if="canWriteSource" :source="source" @create="createSavedSql" />
      <SidebarSourceItemButton
        v-for="table of tables"
        :key="table.name"
        icon="ti ti-table"
        :label="table.name"
        :disabled="!canQuerySource"
        @click="openTable(table.name)"
        @contextmenu="showTableMenu($event, table.name)"
      />
    </template>

    <template #overlay>
      <Dialog
        v-if="toolContext && tool"
        :visible="!!tool"
        modal
        :header="tool + ' · ' + source.name"
        :class="tool === 'Backup & restore' ? 'w-[34rem] max-w-[94vw]' : 'w-[60rem] max-w-[94vw]'"
        @update:visible="tool = ''"
      >
        <ObjectExplorer
          v-if="tool === 'Object explorer'"
          :data="toolContext"
          :schema="source.config.schema"
          :tables="names"
          @close="tool = ''"
        />
        <BackupRestore
          v-if="tool === 'Backup & restore'"
          :data="toolContext"
          :tables="names"
          @close="tool = ''"
        />
        <Administration
          v-if="tool === 'Administration' && admin"
          :data="toolContext"
          :tables="names"
        />
      </Dialog>
      <ContextMenu ref="sourceMenu" :model="sourceMenuItems" />
      <ContextMenu ref="tableMenu" :model="tableMenuItems" />
      <CreateSQLTableDialog
        v-model:visible="createTableVisible"
        :source="source"
        @applied="createTable"
      />
      <EditSQLTableDialog
        v-model:visible="editTableVisible"
        :source="source"
        :table-name="selectedTableName"
        @applied="onTableEdited"
      />
    </template>
  </SidebarSourceSection>
</template>
