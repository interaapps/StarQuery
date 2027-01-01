import type { DataSourceBrowserTabData } from '@/types/datasources'
import type { DataSourceQueryTabData } from '@/types/query-console'
import type { SQLQueryTabData, SQLTableTabData } from '@/types/sql'

export type InterfaceTab = Pick<SQLQueryTabData, 'serverId' | 'serverUrl' | 'projectId' | 'sourceName' | 'sourceId'> & {
  entryId?: string
  seed?: { source: string; table: string }
}

export type WorkspaceTabDataMap = {
  'agent.chat': Pick<SQLQueryTabData, 'serverId' | 'serverUrl' | 'projectId' | 'sourceName' | 'sourceId'>
  'interface': InterfaceTab
  'database.sql.schema': SQLQueryTabData
  'database.sql.query': SQLQueryTabData
  'database.sql.table': SQLTableTabData
  'datasource.query': DataSourceQueryTabData
  'datasource.resource.browser': DataSourceBrowserTabData
}

export type WorkspaceTabType = keyof WorkspaceTabDataMap

export type WorkspaceTab<TType extends WorkspaceTabType = WorkspaceTabType> = {
  id?: string
  name: string
  type: TType
  data: WorkspaceTabDataMap[TType]
  transaction?: boolean
  dirty?: boolean
  pinned?: boolean
  draftSql?: string
}

export function isSqlTableTab(tab: WorkspaceTab): tab is WorkspaceTab<'database.sql.table'> {
  return tab.type === 'database.sql.table'
}

export function isSqlQueryTab(tab: WorkspaceTab): tab is WorkspaceTab<'database.sql.query'> {
  return tab.type === 'database.sql.query'
}

export function isDataSourceQueryTab(tab: WorkspaceTab): tab is WorkspaceTab<'datasource.query'> {
  return tab.type === 'datasource.query'
}

export function isResourceBrowserTab(
  tab: WorkspaceTab,
): tab is WorkspaceTab<'datasource.resource.browser'> {
  return tab.type === 'datasource.resource.browser'
}
