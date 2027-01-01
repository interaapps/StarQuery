import { computed } from 'vue'
import { useStorage } from '@vueuse/core'
import type { SQLQueryTabData } from '@/types/sql'

export const preferences = useStorage(
  'starquery.preferences.v1',
  {
    masking: false,
    inline: true,
    history: true,
    pageSize: 50,
    fontSize: 13,
    sensitive:
      'email, e_mail, phone, mobile, password, passwd, secret, token, api_key, credit_card, card_number, iban, ssn',
  },
  undefined,
  { mergeDefaults: true },
)

const normalized = (value: string) => value.toLowerCase().replace(/[_\s-]/g, '')
const privateNames = computed(() =>
  preferences.value.sensitive.split(',').map(normalized).filter(Boolean),
)
export function sensitive(field: string) {
  if (!preferences.value.masking) return false
  const name = normalized(field)
  return privateNames.value.some((key) => name.includes(key))
}
export function displayRow(row: Record<string, unknown>) {
  if (!preferences.value.masking) return row
  return Object.fromEntries(
    Object.entries(row).map(([field, value]) => [
      field,
      value != null && sensitive(field) ? '••••••' : value,
    ]),
  )
}

export function accountScope(data: SQLQueryTabData, user?: string) {
  return JSON.stringify([
    data.serverUrl,
    data.serverId,
    user ?? 'local',
    data.projectId,
    data.sourceId,
  ])
}
export type HistoryEntry = {
  sql: string
  time: number
  ms: number
  status: 'Success' | 'Error' | 'Cancelled'
  scope: string
}
export const historyEntries = useStorage<HistoryEntry[]>('starquery.query-history.v1', [])
// Database error text can contain bound values. Keep it in the active tab only.
function historyRecord({ sql, time, ms, status, scope }: HistoryEntry): HistoryEntry {
  return { sql, time, ms, status, scope }
}

const stored = historyEntries.value
if (!Array.isArray(stored)) {
  historyEntries.value = []
} else if (stored.some((entry) => typeof entry?.sql !== 'string' || 'message' in entry)) {
  historyEntries.value = stored.filter((entry) => typeof entry?.sql === 'string').map(historyRecord)
}

export function remember(entry: HistoryEntry) {
  if (
    entry.sql.includes('Starquery table backup') ||
    !preferences.value.history ||
    preferences.value.masking ||
    entry.sql.length > 32000 ||
    /\b(password|identified\s+by|secret|access_token)\b/i.test(entry.sql)
  )
    return
  const entries = [historyRecord(entry), ...historyEntries.value]
  let length = 0
  historyEntries.value = entries
    .slice(0, 250)
    .filter((e) => (length += e.sql.length) < 600000)
}
