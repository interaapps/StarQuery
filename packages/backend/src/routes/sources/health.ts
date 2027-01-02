import type { Express } from 'express'
import type { AppContext } from '../../app-context.ts'
import type { AuthenticatedRequest } from '../../auth/request.ts'
import { requirePermission } from '../../auth/middleware.ts'
import { dataSourceReadPermissionTargets } from '../../auth/permissions.ts'
import { isSqlDataSourceType } from '../../datasources/registry.ts'
import { withSqlAdapter } from '../../datasources/shared-sql/adapter.ts'
import { withResourceAdapter } from '../../datasources/shared-resource/adapter.ts'
import { RedisResourceAdapter } from '../../datasources/redis/adapter.ts'
import { requireSource } from './shared.ts'

export function registerHealthRoute(app: Express, context: AppContext) {
  app.get('/api/projects/:projectId/sources/:sourceId/health', async (req, res) => {
    const source = await requireSource(context, req.params.projectId, req.params.sourceId, res)
    if (
      !source ||
      !requirePermission(
        req as AuthenticatedRequest,
        res,
        dataSourceReadPermissionTargets(source.projectId, source.id),
      )
    )
      return
    res.set('Cache-Control', 'no-store')
    // An HTTP definition doesn't have a safe, universal probe endpoint.
    if (source.type === 'http') return res.json({ status: 'unsupported' })
    const start = performance.now()
    try {
      if (isSqlDataSourceType(source.type)) {
        const sql =
          source.type === 'oracle'
            ? 'SELECT 1 FROM dual'
            : source.type === 'cassandra'
              ? 'SELECT key FROM system.local'
              : 'SELECT 1'
        await withSqlAdapter(source, context, (adapter) => adapter.execute(sql))
      } else {
        await withResourceAdapter(source, context, async (adapter) => {
          if (adapter instanceof RedisResourceAdapter) await adapter.executeCommand(['PING'])
          else await adapter.list('', { limit: 1 })
        })
      }
      res.json({ status: 'online', latencyMs: Math.round(performance.now() - start) })
    } catch {
      res.status(503).json({ status: 'failed' })
    }
  })
}
