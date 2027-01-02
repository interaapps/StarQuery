import type { Express } from 'express'
import { z } from 'zod'
import { checkEndpoint, isRead, validName } from '../../../../types/http.mts'
import type { AppContext } from '../../app-context.ts'
import { requirePermission } from '../../auth/middleware.ts'
import {
  dataSourceReadPermissionTargets,
  dataSourceWritePermissionTargets,
} from '../../auth/permissions.ts'
import type { AuthenticatedRequest } from '../../auth/request.ts'
import { requireSource } from '../../routes/sources/shared.ts'
import { sendSourceError } from '../../routes/source-route-errors.ts'
import { httpDataSourceModule } from './index.ts'
import { executeHttp } from './request.ts'

const request = z.strictObject({
  endpointId: z.string().min(1).max(100),
  variables: z.record(z.string().refine(validName), z.json()).default({}),
  write: z.boolean().default(false),
  preview: z.boolean().default(false),
  limit: z.number().int().min(1).max(1000).default(100),
})
export function registerHttpSourceRoutes(app: Express, context: AppContext) {
  app.post('/api/projects/:projectId/sources/:sourceId/http/request', async (req, res) => {
    const source = await requireSource(context, req.params.projectId, req.params.sourceId, res)
    if (!source) return
    const auth = req as AuthenticatedRequest
    if (!requirePermission(auth, res, dataSourceReadPermissionTargets(source.projectId, source.id)))
      return
    if (Number(req.headers['content-length']) > 5 * 1024 * 1024)
      return res.status(413).json({ error: 'Request exceeds 5 MiB.' })
    const parsed = request.safeParse(req.body)
    if (!parsed.success || source.type !== 'http')
      return res.status(400).json({ error: 'Invalid HTTP request or datasource.' })
    const { endpointId, variables, write, preview, limit } = parsed.data
    const controller = new AbortController()
    res.on('close', () => controller.abort())
    try {
      const config = httpDataSourceModule.normalizeConfig(source.config)
      const endpoint = config.endpoints.find((ep) => ep.id === endpointId)
      if (!endpoint) return res.status(404).json({ error: 'HTTP endpoint not found.' })
      if (
        !isRead(endpoint.method) &&
        !requirePermission(auth, res, dataSourceWritePermissionTargets(source.projectId, source.id))
      )
        return
      // An edited endpoint cannot silently turn a widget refresh or a read block into a write.
      checkEndpoint(config, endpointId, write, variables)
      const publicOnly =
        context.config.mode === 'hosted' &&
        !context.config.httpPrivateOrigins?.includes(new URL(config.baseUrl).origin)
      const result = await executeHttp(
        config,
        endpoint,
        variables,
        publicOnly,
        controller.signal,
        limit,
      )
      if (preview) return res.json(result)
      const { status, rows, total, durationMs, error } = result
      if (error) return res.status(502).json({ error, status })
      res.json({ status, rows, total, durationMs })
    } catch (e) {
      if (!controller.signal.aborted) sendSourceError(res, e, 'HTTP request failed.')
    }
  })
}
