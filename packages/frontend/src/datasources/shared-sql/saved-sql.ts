import { useEventBus } from '@vueuse/core'
import type { SavedSql, SQLQueryTabData } from '@/types/sql'
import { createBackendClient } from '@/services/backend-api'

export const savedSqlGroups = [
  { kind: 'view', label: 'Virtual views', create: 'New virtual view', icon: 'ti-table-alias' },
  { kind: 'script', label: 'Scripts', create: 'New script', icon: 'ti-file-type-sql' },
] as const

export const useViewAction = () => useEventBus<{ tabId: string; run: boolean }>('sql-view-action')
export const useSavedSqlChanged = () => useEventBus<SQLQueryTabData>('saved-sql-changed')

export function sameSource(a: SQLQueryTabData, b: SQLQueryTabData) {
  return a.serverUrl === b.serverUrl && a.projectId === b.projectId && a.sourceId === b.sourceId
}

export function savedSqlApi(data: SQLQueryTabData) {
  const savedSqlChanged = useSavedSqlChanged()
  const client = createBackendClient(data.serverUrl)
  const path = `/api/projects/${data.projectId}/sources/${data.sourceId}/saved-sql`
  return {
    async list(signal: AbortSignal) {
      return (await client.get<Omit<SavedSql, 'query'>[]>(path, { signal })).data
    },
    async get(id: string, signal: AbortSignal) {
      return (await client.get<SavedSql>(path + '/' + id, { signal })).data
    },
    async save(input: Pick<SavedSql, 'name' | 'kind' | 'query'>, previous?: SavedSql) {
      const response = previous
        ? await client.put<SavedSql>(path + '/' + previous.id, {
            ...input,
            revision: previous.revision,
          })
        : await client.post<SavedSql>(path, input)
      savedSqlChanged.emit(data)
      return response.data
    },
    async remove(entry: SavedSql) {
      await client.delete(path + '/' + entry.id, { data: { revision: entry.revision } })
      savedSqlChanged.emit(data)
    },
  }
}
