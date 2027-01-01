import cors from 'cors'
import type { RequestHandler } from 'express'
import type { AppConfig } from '../config/app-config.ts'

function webOrigin(value: string) {
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) ? url.origin : null
  } catch {
    return null
  }
}

export function createOriginPolicy(config: AppConfig) {
  const local = config.mode === 'local'
  const origins = new Set(config.corsAllowedOrigins.map(webOrigin).filter(Boolean))
  if (!local && config.publicUrl) origins.add(webOrigin(config.publicUrl))
  const wildcard = !local && config.corsAllowedOrigins.includes('*')
  const desktop = local && config.corsAllowedOrigins.includes('file://')

  return (origin: string | undefined, host: string | undefined) => {
    if (local && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host ?? '')) return false
    if (origin === undefined || wildcard) return true
    if (desktop && origin === 'file://') return true
    if (!origin || webOrigin(origin) !== origin) return false
    return origins.has(origin) || (local && origin === webOrigin(`http://${host}`))
  }
}

export function createCorsMiddleware(config: AppConfig): RequestHandler {
  const allowed = createOriginPolicy(config)
  const allowOrigin = cors({ origin: true })

  return (req, res, next) => {
    if (allowed(req.headers.origin, req.headers.host)) {
      return allowOrigin(req, res, next)
    }

    // Omitting CORS headers alone still lets a browser submit a request.
    if (config.mode === 'local') {
      res.status(403).json({ error: 'Local server does not allow this host or origin' })
      return
    }

    next()
  }
}
