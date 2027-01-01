import type { Express } from 'express'
import bodyParser from 'body-parser'
import { requestLimitBytes } from '../../config/app-config.ts'
import type { AppContext } from '../../app-context.ts'
import type { AuthenticatedRequest } from '../../auth/request.ts'
import { requirePermission } from '../../auth/middleware.ts'
import { dataSourceReadPermissionTargets, dataSourceWritePermissionTargets } from '../../auth/permissions.ts'
import { resolveDataSourceRuntime } from '../shared/runtime.ts'
import { S3ResourceAdapter } from '../s3/adapter.ts'
import { sendSourceError } from '../../routes/source-route-errors.ts'
import { requireSource } from '../../routes/sources/shared.ts'

function getUploadContentType(req: { header(name: string): string | undefined }) {
  const headerValue = req.header('x-starquery-object-content-type') ?? req.header('content-type')
  if (!headerValue) {
    return null
  }

  const [contentType] = headerValue.split(';')
  return contentType?.trim() || null
}

export function registerObjectStorageSourceRoutes(app: Express, context: AppContext) {
  app.post('/api/projects/:projectId/sources/:sourceId/resources/versions', async (req, res) => {
    const source = await requireSource(context, req.params.projectId, req.params.sourceId, res)
    if (!source) return
    const restore = req.body?.action === 'restore'
    const targets = restore ? dataSourceWritePermissionTargets : dataSourceReadPermissionTargets
    if (!requirePermission(req, res, targets(source.projectId, source.id))) return
    const { path, versionId } = req.body ?? {}
    if (
      !['s3', 'minio'].includes(source.type) ||
      typeof path !== 'string' ||
      (restore && (typeof versionId !== 'string' || !versionId))
    ) {
      res.status(400).json({ error: 'Invalid object or version' })
      return
    }
    const resolved = await resolveDataSourceRuntime(source, context)
    const adapter = new S3ResourceAdapter(resolved.config as never)
    try {
      await adapter.connect()
      res.json(restore ? await adapter.restore(path, versionId) : await adapter.versions(path))
    } catch (error) {
      sendSourceError(res, error, 'Unable to access object versions')
    } finally {
      await adapter.close().catch(() => undefined)
      await resolved.cleanup().catch(() => undefined)
    }
  })
  app.get('/api/projects/:projectId/sources/:sourceId/resources/download', async (req, res) => {
    const authReq = req as AuthenticatedRequest
    const source = await requireSource(context, req.params.projectId, req.params.sourceId, res)
    if (!source) return

    if (source.type !== 's3' && source.type !== 'minio') {
      res.status(400).json({ error: 'This datasource does not support object downloads' })
      return
    }

    if (!requirePermission(authReq, res, dataSourceReadPermissionTargets(source.projectId, source.id))) {
      return
    }

    const resourcePath = typeof req.query.path === 'string' ? req.query.path : ''
    if (!resourcePath.trim()) {
      res.status(400).json({ error: 'path is required' })
      return
    }

    const resolved = await resolveDataSourceRuntime(source, context)
    const adapter = new S3ResourceAdapter(resolved.config as never)
    let released = false
    const release = async () => {
      if (released) {
        return
      }

      released = true
      await adapter.close().catch(() => undefined)
      await resolved.cleanup().catch(() => undefined)
    }

    try {
      await adapter.connect()
      const download = await adapter.downloadObject(
        resourcePath,
        typeof req.query.versionId === 'string' ? req.query.versionId : undefined,
      )
      if (req.query.preview === 'true' && (download.size === null || download.size > 8 * 1024 * 1024)) {
        download.stream.destroy()
        await release()
        res.status(413).json({ error: 'Preview too large' })
        return
      }
      res.setHeader('Content-Type', download.contentType)
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(download.fileName).replace(/%20/g, ' ')}"`,
      )
      if (typeof download.size === 'number') {
        res.setHeader('Content-Length', String(download.size))
      }

      download.stream.on('error', (error) => {
        if (!res.headersSent) {
          sendSourceError(res, error, 'The object could not be downloaded')
          return
        }

        res.destroy(error as Error)
      })
      res.once('close', () => download.stream.destroy())
      download.stream.pipe(res)
    } catch (error) {
      sendSourceError(res, error, 'The object could not be downloaded')
    } finally {
      res.once('finish', () => {
        void release()
      })
      res.once('close', () => {
        void release()
      })
    }
  })

  app.put(
    '/api/projects/:projectId/sources/:sourceId/resources/object',
    bodyParser.raw({
      type: () => true,
      limit: requestLimitBytes(context.config.requestBodyLimit),
    }),
    async (req, res) => {
      const authReq = req as AuthenticatedRequest
      const source = await requireSource(context, req.params.projectId, req.params.sourceId, res)
      if (!source) return

      if (source.type !== 's3' && source.type !== 'minio') {
        res.status(400).json({ error: 'This datasource does not support object uploads' })
        return
      }

      if (
        !requirePermission(authReq, res, dataSourceWritePermissionTargets(source.projectId, source.id))
      ) {
        return
      }

      const resourcePath = typeof req.query.path === 'string' ? req.query.path : ''
      if (!resourcePath.trim()) {
        res.status(400).json({ error: 'path is required' })
        return
      }

      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from([])
      const resolved = await resolveDataSourceRuntime(source, context)
      const adapter = new S3ResourceAdapter(resolved.config as never)

      try {
        await adapter.connect()
        const listing = await adapter.putObject(resourcePath, {
          body,
          contentType: getUploadContentType(req),
        })
        res.status(201).json(listing)
      } catch (error) {
        sendSourceError(res, error, 'The object could not be created')
      } finally {
        await adapter.close().catch(() => undefined)
        await resolved.cleanup().catch(() => undefined)
      }
    },
  )

  app.delete('/api/projects/:projectId/sources/:sourceId/resources', async (req, res) => {
    const authReq = req as AuthenticatedRequest
    const source = await requireSource(context, req.params.projectId, req.params.sourceId, res)
    if (!source) return

    if (source.type !== 's3' && source.type !== 'minio') {
      res.status(400).json({ error: 'This datasource does not support object deletion' })
      return
    }

    if (
      !requirePermission(authReq, res, dataSourceWritePermissionTargets(source.projectId, source.id))
    ) {
      return
    }

    const requestPaths = Array.isArray(req.body?.paths) ? req.body.paths : []
    const paths = requestPaths.filter((path): path is string => typeof path === 'string' && path.trim().length > 0)

    if (!paths.length) {
      res.status(400).json({ error: 'paths must contain at least one resource path' })
      return
    }

    const resolved = await resolveDataSourceRuntime(source, context)
    const adapter = new S3ResourceAdapter(resolved.config as never)

    try {
      await adapter.connect()
      res.json(await adapter.deletePaths(paths))
    } catch (error) {
      sendSourceError(res, error, 'The selected resources could not be deleted')
    } finally {
      await adapter.close().catch(() => undefined)
      await resolved.cleanup().catch(() => undefined)
    }
  })
}
