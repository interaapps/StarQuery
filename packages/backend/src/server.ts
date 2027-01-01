import { once } from 'node:events'
import { createServer } from 'node:http'
import bodyParser from 'body-parser'
import express from 'express'
import { attachAuth, requireAuthenticated } from './auth/middleware.ts'
import { createCorsMiddleware } from './auth/cors.ts'
import type { AppContext } from './app-context.ts'
import { loadBootstrapConfig } from './bootstrap/load-bootstrap-config.ts'
import { resolveConfig, requestLimitBytes, type StartBackendServerOptions } from './config/app-config.ts'
import { SshTunnelManager } from './datasources/shared/ssh-tunnel-manager.ts'
import { MetaStore } from './meta/store.ts'
import { handleApiError } from './routes/api-errors.ts'
import { registerAdminRoutes } from './routes/admin-routes.ts'
import { registerAuthRoutes } from './routes/auth-routes.ts'
import { registerProjectRoutes } from './routes/projects-routes.ts'
import { registerServerRoutes } from './routes/server-routes.ts'
import { registerSourceRoutes } from './routes/source-routes.ts'
import { registerStaticFrontend } from './static-frontend.ts'

export type { StartBackendServerOptions } from './config/app-config.ts'

function createApp(context: AppContext, desktopToken?: string) {
  const { config } = context
  const bodyLimit = requestLimitBytes(config.requestBodyLimit)
  const app = express()
  app.disable('x-powered-by')
  app.use(createCorsMiddleware(config))
  if (desktopToken) {
    app.use((req, res, next) => {
      if (req.get('X-StarQuery-Desktop') !== desktopToken) {
        res.sendStatus(403)
        return
      }
      next()
    })
  }
  app.use('/api', attachAuth(context))

  registerServerRoutes(app, context)
  app.use('/api/auth', bodyParser.json({ limit: Math.min(16 * 1024, bodyLimit) }))
  registerAuthRoutes(app, context)

  // Authenticate before buffering large JSON bodies or opening datasource connections.
  app.use('/api', (req, res, next) => {
    if (requireAuthenticated(req, res)) next()
  })
  app.use('/api', bodyParser.json({ limit: bodyLimit }))
  registerAdminRoutes(app, context)
  registerProjectRoutes(app, context)
  registerSourceRoutes(app, context)
  app.use('/api', handleApiError)
  registerStaticFrontend(app, config)

  return app
}

export async function startBackendServer(
  overrides: StartBackendServerOptions & { desktopToken?: string } = {},
  env: NodeJS.ProcessEnv = process.env,
) {
  const { desktopToken, ...options } = overrides
  const config = resolveConfig(options, env)
  const metaStore = new MetaStore(config)
  const sshTunnelManager = new SshTunnelManager()
  const app = createApp({ config, metaStore, sshTunnelManager }, desktopToken)
  const server = createServer(app)

  try {
    await metaStore.initialize(loadBootstrapConfig(config, env))

    server.listen(config.port, config.host)
    await once(server, 'listening')
  } catch (error) {
    await metaStore.close()
    throw error
  }

  const address = server.address()
  const port = address && typeof address === 'object' ? address.port : config.port
  const host = config.host === '0.0.0.0' ? '127.0.0.1' : config.host
  let closed = false

  console.log(`starquery backend listening on ${config.host}:${port}`)

  return {
    app,
    server,
    metaStore,
    config: {
      ...config,
      port,
    },
    url: `http://${host === '::1' ? '[::1]' : host}:${port}`,
    close: async () => {
      if (closed) return
      closed = true
      try {
        await new Promise<void>((resolve, reject) => {
          server.close((error) => error ? reject(error) : resolve())
        })
      } finally {
        await app.locals.sqlSessions?.close()
        await Promise.all([sshTunnelManager.closeAll(), metaStore.close()])
      }
    },
  }
}
