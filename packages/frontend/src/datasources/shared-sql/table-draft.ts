import type { SQLTableColumn, SQLTableRowDraft } from '@/types/sql'

// Formatting a timestamp or coercing a BIGINT can turn it into another row's key.
export function tableDraft(
  id: string,
  row: Record<string, unknown>,
  columns: SQLTableColumn[],
  keys: string[],
  normalize: (column: SQLTableColumn, value: unknown) => unknown,
): SQLTableRowDraft {
  const values = Object.fromEntries(
    columns.map((column) => {
      const field = column.field
      return [field, keys.includes(field) ? row[field] : normalize(column, row[field])]
    }),
  )
  return { id, values, original: { ...values }, state: 'clean' }
}

export function numericInput(raw: unknown) {
  const number = Number(raw)
  if (!Number.isFinite(number) || (Number.isInteger(number) && !Number.isSafeInteger(number))) {
    return raw
  }
  return number
}
