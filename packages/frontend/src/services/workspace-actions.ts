import { ref } from 'vue'
import { useEventBus } from '@vueuse/core'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useTabsStore } from '@/stores/tabs-store'
import { useAuthStore } from '@/stores/auth-store'
import { dataSourceReadPermissionTargets, dataSourceWritePermissionTargets } from './permissions'
import type { DataSourceRecord } from '@/types/workspace'
import type { SQLQueryTabData } from '@/types/sql'

export const useOpenCommandPalette = () => useEventBus<void>('open-command-palette')

export function canAccess(source: DataSourceRecord, write = false) {
  const targets = write ? dataSourceWritePermissionTargets : dataSourceReadPermissionTargets
  return useAuthStore().hasPermission(targets(source.projectId, source.id))
}

export function sourceContext(source: DataSourceRecord) {
  const workspace = useWorkspaceStore()
  const server = workspace.currentServer
  if (!server || workspace.currentProjectId !== source.projectId) return
  return {
    serverUrl: server.url,
    serverId: server.id,
    projectId: source.projectId,
    sourceId: source.id,
    sourceName: source.name,
    sourceType: source.type,
  }
}

export function openTable(data: SQLQueryTabData, tableName: string, whereClause?: string) {
  const tabs = useTabsStore()
  tabs.openNewTab({
    id: tabs.createTransientTabId('table'),
    type: 'database.sql.table',
    name: tableName,
    data: { ...data, tableName, whereClause, sortClause: undefined },
  })
}

export function openSource(
  source: DataSourceRecord,
  action: 'query' | 'schema' | 'browse',
  path?: string,
  initialFilter?: string,
) {
  const data = sourceContext(source)
  if (!data || !canAccess(source, action === 'query')) return
  const tabs = useTabsStore()
  const id = tabs.createTransientTabId(action)
  if (action === 'schema') {
    tabs.openNewTab({ id, type: 'database.sql.schema', name: 'Schema • ' + source.name, data })
  } else if (action === 'query') {
    tabs.openNewTab({ id, type: 'database.sql.query', name: 'SQL • ' + source.name, data })
  } else {
    const target = path ?? (source.type === 'mongodb' ? String(source.config.database ?? '') : '')
    tabs.openNewTab({
      id,
      type: 'datasource.resource.browser',
      name: target ? source.name + ' • ' + target : source.name,
      data: { ...data, path: target, initialFilter },
    })
  }
}

export function openSql(data: SQLQueryTabData, initialQuery: string, name?: string) {
  const tabs = useTabsStore()
  tabs.openNewTab({
    id: tabs.createTransientTabId('query'),
    type: 'database.sql.query',
    name: name ?? 'SQL • ' + data.sourceName,
    data: { ...data, savedSql: undefined, draftKind: undefined, initialQuery },
  })
}

export const zen = ref(false)
export const linkDialog = ref(false)
