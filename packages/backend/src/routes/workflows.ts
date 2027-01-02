import {isLocal,writes} from '../../../types/flow-blocks.mts'
import { randomUUID } from 'node:crypto'
import type { Express, Response } from 'express'
import type { AppContext } from '../app-context.ts'
import { requireAuthenticated, requirePermission } from '../auth/middleware.ts'
import {
  dataSourceReadPermissionTargets,
  dataSourceWritePermissionTargets,
  hasAnyPermission,
  projectPermissionTargets,
} from '../auth/permissions.ts'
import type { AuthenticatedRequest } from '../auth/request.ts'
import { getDataSourceDefinition } from '../datasources/registry.ts'
import type { WorkflowRow } from '../meta/repositories/workflows.ts'
import { checkHttpStep, compileFlow, type Step, type Workflow, type Summary } from '../../../types/workflows.mts'
import { requireProject } from './sources/shared.ts'

// Project definitions only. Each execution uses the ordinary authenticated
// datasource endpoints, never the permissions or credentials of the author.
export function registerWorkflowRoutes(
  app: Express,
  context: AppContext,
  canView: (req: AuthenticatedRequest, id: string) => boolean,
) {
  const path = '/api/projects/:projectId/workflows'
  async function dispatch(req: AuthenticatedRequest, res: Response) {
    if (!requireAuthenticated(req, res)) return
    const { projectId, id } = req.params
    if (!canView(req, projectId)) return res.status(403).json({ error: 'Workspace access denied.' })
    if (!(await requireProject(context, projectId, res))) return
    const read = ['GET', 'HEAD'].includes(req.method)
    const manage = projectPermissionTargets(projectId, 'manage', 'write')
    if (!read && !requirePermission(req, res, manage)) return
    const repo = context.metaStore.workflows(projectId)
    const notFound = () => res.status(404).json({ error: 'Workflow is unavailable.' })
    const conflict = () => res.status(409).json({ error: 'Workflow changed. Reopen it before saving or deleting.' })
    const row = id ? await repo.get(id) : undefined
    if (id && !row) return notFound()
    if (row && !read && req.body?.revision !== row.revision) return conflict()
    if (row && req.method === 'DELETE')
      return (await repo.remove(row.id, row.revision)) ? res.sendStatus(204) : conflict()
    const allowed = (s: Step) =>
      isLocal(s.kind) ||
      hasAnyPermission(
        req.auth.permissions,
        (writes(s.kind) ? dataSourceWritePermissionTargets : dataSourceReadPermissionTargets)(projectId, s.source),
      )
    const detail = (r: WorkflowRow) => {
      const definition: Workflow = JSON.parse(r.definition)
      if (!definition.steps.every(allowed)) return
      return { id: r.id, revision: r.revision, definition }
    }
    if (read && row) {
      const result = detail(row)
      return result ? res.json(result) : notFound()
    }
    const sources = new Map((await context.metaStore.listDataSources(projectId)).map((s) => [s.id, s]))
    function check(s: Step) {
      const source = sources.get(s.source)
      if (!source || !allowed(s)) throw new Error('Choose an accessible datasource in this project.')
      const { kind, capabilities } = getDataSourceDefinition(source.type)
      if (
        s.kind === 'sql'
          ? kind !== 'sql'
          : s.kind === 'table'
            ? !capabilities.tableBrowser
            : !capabilities.resourceBrowser
      )
        throw new Error('The datasource does not support this step.')
      if (source.type === 'http') checkHttpStep(s, source.config)
      return source.type
    }
    if (read) {
      const list: Summary[] = []
      for (const r of await repo.list()) {
        const item = detail(r)
        if (!item) continue
        const { steps, name, description } = item.definition
        let inputs: string[] = []
        try {
          inputs = compileFlow(item.definition, check).inputs
        } catch {
          // Keep the workflow editable even when a referenced datasource was removed.
        }
        list.push({ id: r.id, revision: r.revision, name, description, count: steps.length, inputs })
      }
      return res.json(list.sort((a, b) => a.name.localeCompare(b.name)))
    }
    let definition: Workflow
    try {
      definition = compileFlow(req.body?.definition, check).workflow
    } catch (e) {
      return res.status(400).json({ error: e instanceof Error ? e.message : 'Invalid workflow.' })
    }
    const next = { id: id || randomUUID(), projectId, revision: randomUUID(), definition: JSON.stringify(definition) }
    if (Buffer.byteLength(next.definition) > 512 * 1024)
      return res.status(413).json({ error: 'Workflow exceeds 512 KiB.' })
    if (!row) await repo.insert(next)
    else if (!(await repo.replace(next, row.revision))) return conflict()
    return res.status(row ? 200 : 201).json(detail(next))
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
}
