import type { InjectionKey } from 'vue'
import type { SQLQueryTabData, SQLTableDetails } from '@/types/sql'
import type { AgentAttachment } from '../../../types/agent.mts'
import { maxContextBytes, maxRows } from '../../../types/agent.mts'

export const agentSourceKey: InjectionKey<() => SQLQueryTabData> = Symbol('agent SQL source')

export function schemaAttachment(table: SQLTableDetails): AgentAttachment {
  return {
    kind: 'schema',
    table: table.name,
    columns: table.columns.map((c) => ({
      name: c.name,
      type: c.type ?? '',
      primaryKey: !!c.primaryKey || table.primaryKeys.includes(c.name),
    })),
  }
}

export function selectionAttachment(
  fields: string[],
  rowCount: number,
  get: (row: number, column: number) => unknown,
): AgentAttachment {
  if (rowCount > maxRows || fields.length > 100)
    throw new Error('Select up to 100 rows and 100 columns.')
  if (!rowCount || !fields.length || new Set(fields).size !== fields.length)
    throw new Error('Choose a range with unique column names.')
  const rows = Array.from({ length: rowCount }, (_, r) =>
    Object.fromEntries(fields.map((name, c) => [name, get(r, c)])),
  )
  return { kind: 'selection', columns: fields, rows }
}

export function attach(existing: AgentAttachment[], next: AgentAttachment): AgentAttachment[] {
  const values = existing.filter(
    (a) =>
      a.kind !== next.kind ||
      (a.kind === 'schema' && next.kind === 'schema' && a.table !== next.table),
  )
  const encoded = JSON.stringify([...values, next])
  if (values.length >= 10 || new TextEncoder().encode(encoded).length > maxContextBytes - 128)
    throw new Error('Choose less data. Maximum 10 attachments and 64 KiB per message.')
  return JSON.parse(encoded)
}

export function labelFor(a: AgentAttachment) {
  if (a.kind === 'schema') return a.table + ' · ' + a.columns.length + ' columns'
  if (a.kind === 'sql') return 'SQL · ' + a.text.length + ' chars'
  return a.rows.length + ' rows × ' + a.columns.length + ' columns'
}
