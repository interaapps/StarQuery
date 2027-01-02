import { z } from 'zod'
import type { DataSourceRecord } from '@/types/workspace'
import {
  columnRelations,
  columnScope,
  readSettings,
  relationError,
  relationKind,
  type ColumnRelation,
} from '@/components/table/column-settings'
import { browseSchema } from '@/datasources/shared-sql/lookup-literal'
import { canAccess, sourceContext } from './workspace-actions'
import { sensitive } from './preferences'
import { isRead, type HttpConfig } from '../../../types/http.mts'

const bodySchema = z.strictObject({
  sourceId: z.string().min(1),
  target: z.string().min(1).max(2048),
  field: z.string().min(1).optional(),
  objectId: z.boolean().optional(),
  valuePath: z.string().optional(),
})
export function planRelations(
  source: DataSourceRecord,
  user: string | undefined,
  a: Record<string, string>,
  sources: DataSourceRecord[],
  edit: boolean,
) {
  const data = sourceContext(source)
  if (!data || !a.table) throw new Error('Choose a table.')
  const key = columnScope(
    { ...data, tableName: a.table },
    user,
    browseSchema(source.type, source.config.schema),
  )
  const oldValue = localStorage.getItem(key)
  const settings = readSettings(key)
  const visible = (link: ColumnRelation) =>
    sources.some((s) => s.id === link.sourceId && s.type === link.sourceType) &&
    (!link.field || !sensitive(link.field))
  const existing = settings.flatMap((c) =>
    sensitive(c.field)
      ? []
      : columnRelations(c).flatMap((link, index) =>
          visible(link) ? [{ column: c.field, index, ...link }] : [],
        ),
  )
  if (!edit) return { existing }
  if (!a.column || sensitive(a.column) || !['add', 'replace', 'remove'].includes(a.action))
    throw new Error('Choose an unmasked column and a valid action.')
  const setting = settings.find((c) => c.field === a.column) ?? { field: a.column }
  const links = columnRelations(setting)
  const index = a.action === 'add' ? links.length : Number(a.index)
  if (a.action !== 'add' && (!Number.isInteger(index) || !links[index] || !visible(links[index])))
    throw new Error('Read current relations and specify an existing index.')
  const before = links[index]
  let target: DataSourceRecord | undefined
  if (a.action === 'remove') links.splice(index, 1)
  else {
    const body = bodySchema.parse(JSON.parse(a.body))
    target = sources.find((s) => s.id === body.sourceId)
    if (!target || !canAccess(target, relationKind(target.type) === 'sql'))
      throw new Error('Target unavailable.')
    if (
      target.type === 'http' &&
      !(target.config as HttpConfig).endpoints.some(
        (ep) => ep.id === body.target && isRead(ep.method),
      )
    )
      throw new Error('Select a read endpoint.')
    const link = { ...body, sourceType: target.type }
    const error = relationError(link)
    if (error || !visible(link)) throw new Error(error || 'Masked link.')
    links[index] = link
  }
  const [relation, ...additional] = links
  const newValue = JSON.stringify([
    ...settings.filter((c) => c.field !== a.column),
    { ...setting, relation, additional },
  ])
  return {
    existing,
    target,
    preview: {
      table: a.table,
      column: a.column,
      action: a.action,
      index,
      before,
      after: a.action === 'remove' ? undefined : links[index],
    },
    apply: () => {
      if (localStorage.getItem(key) !== oldValue)
        throw new Error('Column settings changed. Read them again.')
      localStorage.setItem(key, newValue)
      window.dispatchEvent(
        new StorageEvent('storage', { key, oldValue, newValue, storageArea: localStorage }),
      )
    },
  }
}
