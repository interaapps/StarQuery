import type { SQLSaveTableChangesInput, SQLTableDetails } from '../default-sql-adapter/DefaultSQLAdapter.ts'

export class TableEditConflict extends Error {}

// Only the current database schema can identify a row. A stale client may have
// loaded a different key, or supplied just one component of a composite key.
export function tableEditKeys(details: SQLTableDetails, input: SQLSaveTableChangesInput) {
  const keys = details.primaryKeys
  const { updatedRows = [], deletedRows = [], primaryKeys } = input
  if (!updatedRows.length && !deletedRows.length) return keys
  if (!keys.length) throw new TableEditConflict('A primary key is required to edit or delete existing rows.')
  if (
    primaryKeys !== undefined &&
    (!Array.isArray(primaryKeys) ||
      primaryKeys.length !== keys.length ||
      !keys.every((key) => primaryKeys.includes(key)))
  ) {
    throw new TableEditConflict('The primary key changed. Refresh the table before editing.')
  }

  function checkOriginal(row: Record<string, unknown>) {
    for (const key of keys) {
      const value = row?.[key]
      if (
        !row ||
        !Object.hasOwn(row, key) ||
        value == null ||
        !['number', 'string', 'boolean'].includes(typeof value) ||
        (typeof value === 'number' &&
          (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))))
      ) {
        throw new TableEditConflict('The original primary key is incomplete or cannot be represented exactly.')
      }
    }
  }

  for (const row of updatedRows) {
    checkOriginal(row.original)
    if (!Object.values(row.changes).some((value) => value !== undefined)) {
      throw new TableEditConflict('No changed columns supplied.')
    }
  }
  for (const row of deletedRows) checkOriginal(row)
  return keys
}

export function requireSingleRow(count: number | bigint | null | undefined) {
  if (count !== 1 && count !== 1n) {
    throw new TableEditConflict('Expected exactly one affected row. Refresh the table and review your changes.')
  }
}
