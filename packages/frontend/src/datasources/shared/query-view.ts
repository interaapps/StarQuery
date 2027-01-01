export type GenericQueryResultTable = {
  id?: string | number
  title: string
  kind?: string | null
  columns: string[]
  rows: Record<string, unknown>[]
  pageId?: string
  pageSize?: number
  page?: number
  total?: number
  exportRows?: (signal?: AbortSignal) => Promise<Record<string, unknown>[]>
  exportFileBaseName: string
  exportTableName?: string
  height?: string
}
