import type { Response } from 'express'
import type { AppContext } from '../../app-context.ts'
import {
  dataSourceReadPermissionTargets,
  hasAnyPermission,
} from '../../auth/permissions.ts'
import type { AuthenticatedRequest } from '../../auth/request.ts'
import { isDataSourceAvailable } from '../../datasources/registry.ts'

export async function requireProject(context: AppContext, projectId: string, res: Response) {
  const project = await context.metaStore.getProjectById(projectId)
  if (!project) {
    res.status(404).json({ error: 'Project not found' })
    return null
  }

  return project
}

export async function requireSource(context: AppContext, projectId: string, sourceId: string, res: Response) {
  const source = await context.metaStore.getDataSource(sourceId)
  if (!source || source.projectId !== projectId || !isDataSourceAvailable(source.type, context.config.mode)) {
    res.status(404).json({ error: 'Datasource not found' })
    return null
  }

  return source
}

export function canViewSource(req: AuthenticatedRequest, projectId: string, sourceId: string) {
  return hasAnyPermission(req.auth.permissions, dataSourceReadPermissionTargets(projectId, sourceId))
}
