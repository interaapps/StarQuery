import type { SQLNamespace } from '@codemirror/lang-sql'
import type { AxiosInstance } from 'axios'
import type { SQLTableDetails } from '@/types/sql'
import type { DataSourceRecord } from '@/types/workspace'
import { getDefaultSqlSchemaName } from '@/datasources/shared-sql/dialect'

export type SQLCompletionCatalog = {
  tables: SQLTableDetails[]
  schema?: SQLNamespace
  defaultSchema?: string
  defaultTable?: string
}

type CompletionSourceRecord = Pick<DataSourceRecord, 'type' | 'config' | 'name'>

function getColumnLabels(table: SQLTableDetails) {
  return table.columns.map((column) => column.name)
}

export function buildSqlCompletionCatalog(input: {
  source: CompletionSourceRecord
  tables: SQLTableDetails[]
  defaultTable?: string
}): SQLCompletionCatalog {
  if (!input.tables.length) {
    return {
      tables: input.tables,
      defaultSchema: getDefaultSqlSchemaName(input.source),
      defaultTable: input.defaultTable,
    }
  }

  const defaultSchema = getDefaultSqlSchemaName(input.source)
  const tableNamespace = Object.fromEntries(
    input.tables.map((table) => [table.name, getColumnLabels(table)]),
  )

  return {
    tables: input.tables,
    schema: {
      [defaultSchema]: tableNamespace,
    },
    defaultSchema,
    defaultTable: input.defaultTable,
  }
}

export async function loadSqlCompletionCatalog(input: {
  signal?: AbortSignal
  client: AxiosInstance
  projectId: string
  sourceId: string
  source: CompletionSourceRecord
  defaultTable?: string
}): Promise<SQLCompletionCatalog> {
  const tables = (
    await input.client.get(`/api/projects/${input.projectId}/sources/${input.sourceId}/tables`, {
      signal: input.signal,
    })
  ).data as Array<{ name: string }>

  if (!tables.length) {
    return buildSqlCompletionCatalog({
      source: input.source,
      tables: [],
      defaultTable: input.defaultTable,
    })
  }

  // Keep the entire table namespace, even when individual column lookups fail.
  const details: SQLTableDetails[] = tables.map(({ name }) => ({
    name,
    columns: [],
    primaryKeys: [],
  }))
  let next = 0
  async function worker() {
    while (next < details.length && !input.signal?.aborted) {
      const index = next++
      const table = details[index]
      try {
        const response = await input.client.get<SQLTableDetails>(
          `/api/projects/${input.projectId}/sources/${input.sourceId}/tables/${encodeURIComponent(table.name)}`,
          { signal: input.signal },
        )
        details[index] = response.data
      } catch {
        /* Leave table-only completions available. */
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))

  return buildSqlCompletionCatalog({
    source: input.source,
    tables: details,
    defaultTable: input.defaultTable,
  })
}
