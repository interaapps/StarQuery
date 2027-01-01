import { computed, inject, provide, type ComputedRef, type InjectionKey } from 'vue'
import type { SQLQueryTabData, SQLTableTabData } from '@/types/sql'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { canAccess, sourceContext, openSource, openTable } from '@/services/workspace-actions'
import { supportsTableBrowser, supportsResourceBrowser } from '@/datasources/registry'
import { lookupFilter } from '@/datasources/shared-sql/relations'
import { sensitive } from '@/services/preferences'
import { relationKind, resolveRelation, type ColumnRelation } from './column-settings'

export const resourceTableKey: InjectionKey<ComputedRef<SQLTableTabData>> = Symbol('resource table')
const relationsKey: InjectionKey<ReturnType<typeof createRelations>> = Symbol('column relations')

export function provideColumnRelations(origin: () => SQLQueryTabData | undefined) {
  provide(relationsKey, createRelations(origin))
}

export function useColumnRelations() {
  const relations = inject(relationsKey)
  if (!relations) throw new Error('Missing table context')
  return relations
}

function createRelations(origin: () => SQLQueryTabData | undefined) {
  const workspace = useWorkspaceStore()
  const sources = computed(() => {
    const data = origin()
    if (
      data &&
      (data.serverId !== workspace.currentServer?.id ||
        data.projectId !== workspace.currentProjectId ||
        data.serverUrl !== workspace.currentServer.url)
    )
      return []
    return workspace.dataSources.filter(
      (s) =>
        s.projectId === workspace.currentProjectId &&
        (relationKind(s.type) === 'sql'
          ? supportsTableBrowser(s.type, workspace.serverInfo) && canAccess(s, true)
          : supportsResourceBrowser(s.type, workspace.serverInfo) && canAccess(s)),
    )
  })

  function findSource(link: ColumnRelation) {
    return sources.value.find((s) => s.id === link.sourceId && s.type === link.sourceType)
  }

  function openRelation(link: ColumnRelation, column: string, row: Record<string, unknown>) {
    const s = findSource(link)
    const data = s && sourceContext(s)
    if (!s || !data) throw new Error('The linked datasource is unavailable or access has changed.')
    const result = resolveRelation(link, column, row, sensitive)
    if (!result) throw new Error('This row does not have a usable link value.')
    if (relationKind(s.type) === 'sql') {
      openTable(data, result.path, lookupFilter(s.type, [link.field!], [result.value]))
    } else openSource(s, 'browse', result.path, result.filter)
  }
  return { sources, findSource, openRelation }
}
