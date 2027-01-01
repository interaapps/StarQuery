import { TableEditConflict } from '../adapters/database/sql/shared/table-edits.ts'
import { randomUUID } from 'node:crypto'
import type { Express, Response } from 'express'
import { z } from 'zod'
import type { AppContext } from '../app-context.ts'
import { getRequestAuth, requireAuthenticated, requirePermission } from '../auth/middleware.ts'
import { dataSourceReadPermissionTargets, hasAnyPermission, projectPermissionTargets } from '../auth/permissions.ts'
import type { AuthenticatedRequest } from '../auth/request.ts'
import type { InterfaceRow } from '../meta/repositories/interfaces.ts'
import { getDataSourceDefinition, isSqlDataSourceType } from '../datasources/registry.ts'
import { withSqlAdapter } from '../datasources/shared-sql/adapter.ts'
import { requireProject, requireSource } from './sources/shared.ts'
import { sendSourceError } from './source-route-errors.ts'
import { key, layout } from '../../../types/interfaces.mts'

const text = z.string()
const grants = z.record(key, z.enum(['viewer', 'operator', 'editor']))
const change = z.object({
  layout,
  publish: z.boolean(),
  access: grants.optional(),
})
type Layout = z.infer<typeof layout>
type Snapshot = { at: string; layout: Layout }
type Summary = Omit<InterfaceRow, 'draft' | 'history'>

function describe(row: Summary, userId: string | null) {
  const access: z.infer<typeof grants> = JSON.parse(row.access)
  if (row.ownerId === null && userId !== null) return
  const role = row.ownerId === userId ? 'owner' : userId && Object.hasOwn(access, userId) ? access[userId] : undefined
  const editing = role === 'owner' || role === 'editor'
  if (!role || (!editing && !row.publishedName)) return
  return {
    id: row.id,
    name: editing ? row.name : row.publishedName,
    role,
    revision: row.revision,
    published: !!row.publishedName,
    editing,
  }
}
function detail(row: InterfaceRow, userId: string | null) {
  const info = describe(row, userId)!
  const history: Snapshot[] = JSON.parse(row.history)
  return {
    ...info,
    layout: info.editing ? JSON.parse(row.draft) : history[0].layout,
    history: info.editing ? history : undefined,
    access: info.role === 'owner' ? JSON.parse(row.access) : undefined,
  }
}

// Operators may apply a published constant to one non-key column for any row in
// the designated table. Never accept table, field, SQL or new value from the caller.
async function applyAction(context: AppContext, req: AuthenticatedRequest, res: Response, row: InterfaceRow) {
  const input = z
    .object({
      button: key,
      original: z.record(text, z.union([text, z.number(), z.boolean()])),
    })
    .safeParse(req.body)
  if (!input.success) return res.status(400).json({ error: 'Invalid action or primary key.' })
  const [snapshot]: Snapshot[] = JSON.parse(row.history)
  const page = snapshot?.layout.pages.find((p) => p.widgets.some((w) => w.id === input.data.button))
  const button = page?.widgets.find((w) => w.id === input.data.button && w.kind === 'button' && w.action === 'set')
  const target = page?.widgets.find((w) => w.id === button?.target && w.mode === 'table' && w.kind === 'table')
  if (!button || !target || !button.field) return res.status(403).json({ error: 'Action unavailable.' })
  const source = await requireSource(context, row.projectId, target.source, res)
  if (!source || !requirePermission(req, res, dataSourceReadPermissionTargets(row.projectId, source.id))) return
  if (row.ownerId) {
    const owner = await context.metaStore.getUserWithRoles(row.ownerId)
    if (
      !owner ||
      owner.disabled ||
      !hasAnyPermission(
        [...owner.permissions, ...owner.roles.flatMap((r) => r.permissions)],
        projectPermissionTargets(row.projectId, 'manage', 'write'),
      )
    )
      return res.status(403).json({ error: 'Publisher no longer authorized.' })
  }
  if (!isSqlDataSourceType(source.type) || !getDataSourceDefinition(source.type).capabilities.dataEditor)
    return res.status(400).json({ error: 'Unsupported datasource.' })
  try {
    const result = await withSqlAdapter(source, context, async (adapter) => {
      const table = target.table
      const { primaryKeys, columns } = await adapter.getTableDetails(table)
      const original = input.data.original
      if (
        !primaryKeys.length ||
        primaryKeys.includes(button.field) ||
        !columns.some((c) => c.name === button.field && !c.autoIncrement) ||
        Object.keys(original).length !== primaryKeys.length ||
        !primaryKeys.every((k) => Object.hasOwn(original, k))
      )
        return
      return adapter.saveTableChanges({
        table,
        primaryKeys,
        updatedRows: [{ original, changes: { [button.field]: button.value } }],
      })
    })
    if (!result) return res.status(400).json({ error: 'Invalid field or primary key.' })
    return res.json(result)
  } catch (error) {
    sendSourceError(res, error, 'Could not apply action', error instanceof TableEditConflict ? 409 : 400)
  }
}

export function registerInterfaceRoutes(
  app: Express,
  context: AppContext,
  canView: (req: AuthenticatedRequest, id: string) => boolean,
) {
  const path = '/api/projects/:projectId/interfaces'
  async function dispatch(req: AuthenticatedRequest, res: Response) {
    const { projectId, id } = req.params
    if (!requireAuthenticated(req, res)) return
    const auth = getRequestAuth(req)
    const userId = auth.kind === 'local' ? null : auth.user.id
    const forbidden = () => res.status(403).json({ error: 'Interface access denied.' })
    const conflict = () => res.status(409).json({ error: 'Interface changed. Reopen it or save a copy.' })
    if (!canView(req, projectId)) return forbidden()
    if (!(await requireProject(context, projectId, res))) return
    const repo = context.metaStore.interfaces(projectId)
    const read = req.method === 'GET' || req.method === 'HEAD'
    if (read && !id) return res.json((await repo.list()).map((r) => describe(r, userId)).filter(Boolean))
    const row = id ? await repo.get(id) : undefined
    const info = row && describe(row, userId)
    if (id && (!row || !info)) return res.status(404).json({ error: 'Interface not found.' })
    if (read && row) return res.json(detail(row, userId))
    if (row && req.body?.revision !== row.revision) return conflict()
    if (row && req.method === 'POST') {
      if (info?.role !== 'operator' && info?.role !== 'owner') return forbidden()
      return applyAction(context, req, res, row)
    }
    if (row && req.method === 'DELETE') {
      if (info?.role !== 'owner') return forbidden()
      return (await repo.remove(row.id, row.revision)) ? res.sendStatus(204) : conflict()
    }
    const input = change.safeParse(req.body)
    if (!input.success)
      return res.status(400).json({
        error: 'Invalid interface. Check page names, sizes and layout.',
      })
    const { layout, publish, access } = input.data
    if (info && (!info.editing || (info.role !== 'owner' && (publish || access)))) return forbidden()
    if (
      (!row || publish || access) &&
      !requirePermission(req, res, projectPermissionTargets(projectId, 'manage', 'write'))
    )
      return
    const draft = JSON.stringify(layout)
    if (Buffer.byteLength(draft) > 1024 * 1024 || Buffer.byteLength(JSON.stringify(access ?? {})) > 65536)
      return res.status(413).json({ error: 'Interface or access list too large.' })
    const history: Snapshot[] = row ? JSON.parse(row.history) : []
    if (publish) history.unshift({ at: new Date().toISOString(), layout })
    const next: InterfaceRow = {
      id: id || randomUUID(),
      projectId,
      ownerId: row ? row.ownerId : userId,
      revision: randomUUID(),
      name: layout.name,
      draft,
      publishedName: history[0]?.layout.name ?? null,
      history: JSON.stringify(history.slice(0, 8)),
      access: access ? JSON.stringify(access) : (row?.access ?? '{}'),
    }
    if (!row) await repo.insert(next)
    else if (!(await repo.replace(next, row.revision))) return conflict()
    return res.status(row ? 200 : 201).json(detail(next, userId))
  }
  async function handle(req: AuthenticatedRequest, res: Response) {
    await dispatch(req, res)
  }
  app.route(path).get(handle).post(handle)
  app
    .route(path + '/:id')
    .get(handle)
    .put(handle)
    .delete(handle)
  app.post(path + '/:id/actions', handle)
}
