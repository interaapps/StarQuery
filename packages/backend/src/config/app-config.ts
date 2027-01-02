import path from 'node:path'

export type AppMode = 'local' | 'hosted'
export type MetaStoreDriver = 'sqlite' | 'mysql'

export type AppConfig = {
  releaseVersion?: string
  updateChecks?: boolean
  sqlAdmin?: boolean
  port: number
  host: string
  publicUrl?: string
  corsAllowedOrigins: string[]
  httpPrivateOrigins?: string[]
  frontendDistPath?: string
  serverName: string
  mode: AppMode
  requestBodyLimit: string
  auth: {
    enabled: boolean
    sessionTtlHours: number
    apiKeyTtlDays: number
    rateLimitWindowMs: number
    rateLimitMaxAttempts: number
    oidcStateTtlMinutes: number
    seedAdmin?: {
      email: string
      password: string
      name: string
    }
    openId?: {
      issuer: string
      clientId: string
      clientSecret?: string
      scopes: string
    }
  }
  metaStore: {
    driver: MetaStoreDriver
    sqlitePath: string
    mysql: {
      host: string
      port: number
      user: string
      password: string
      database: string
      tlsMode?: 'disable' | 'require' | 'verify-full'
    }
  }
  bootstrapConfigPath?: string
}

export function requestLimitBytes(value: string) {
  const match = /^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)?$/i.exec(value.trim())
  if (!match) throw new Error('Invalid STARQUERY_REQUEST_BODY_LIMIT. Use a size such as 100mb.')
  const units = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 }
  const unit = (match[2] ?? 'b').toLowerCase() as keyof typeof units
  const bytes = Math.floor(Number(match[1]) * units[unit])
  if (!Number.isSafeInteger(bytes) || bytes < 1) throw new Error('Invalid STARQUERY_REQUEST_BODY_LIMIT')
  return bytes
}

function positiveSetting(env: NodeJS.ProcessEnv, key: string, fallback: number) {
  const value = Number(env[key] ?? fallback)
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${key} must be a positive integer`)
  return value
}

function mysqlTlsMode(value: string | undefined) {
  if (value === undefined) return undefined
  if (value === 'disable' || value === 'require' || value === 'verify-full') return value
  throw new Error('STARQUERY_META_MYSQL_TLS must be disable, require or verify-full')
}

export function loadAppConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const mode = env.STARQUERY_MODE ?? 'hosted'
  if (mode !== 'hosted' && mode !== 'local') {
    throw new Error('STARQUERY_MODE must be hosted or local')
  }
  const metaDriver = env.STARQUERY_META_DRIVER ?? (mode === 'hosted' ? 'mysql' : 'sqlite')
  if (metaDriver !== 'mysql' && metaDriver !== 'sqlite') {
    throw new Error('STARQUERY_META_DRIVER must be mysql or sqlite')
  }
  const openIdIssuer = env.STARQUERY_AUTH_OPENID_ISSUER?.trim()
  const openIdClientId = env.STARQUERY_AUTH_OPENID_CLIENT_ID?.trim()
  const openIdClientSecret = env.STARQUERY_AUTH_OPENID_CLIENT_SECRET?.trim()
  const seedAdminEmail = env.STARQUERY_SEED_ADMIN_EMAIL?.trim()
  const seedAdminPassword = env.STARQUERY_SEED_ADMIN_PASSWORD?.trim()

  return {
    releaseVersion: env.STARQUERY_VERSION,
    updateChecks: !['false', '0', 'off', 'no'].includes(env.STARQUERY_UPDATE_CHECKS?.trim().toLowerCase() ?? ''),
    sqlAdmin: env.STARQUERY_SQL_ADMIN === 'true',
    port: Number(env.PORT ?? '3000'),
    host: env.HOST ?? '127.0.0.1',
    publicUrl: env.STARQUERY_PUBLIC_URL?.trim() || undefined,
    httpPrivateOrigins: (env.STARQUERY_HTTP_PRIVATE_ORIGINS ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => {
        const url = new URL(entry)
        if (
          !['http:', 'https:'].includes(url.protocol) ||
          url.username || url.password || url.pathname !== '/' || url.search || url.hash
        ) {
          throw new Error('STARQUERY_HTTP_PRIVATE_ORIGINS requires comma-separated HTTP(S) origins without paths.')
        }
        return url.origin
      }),
    corsAllowedOrigins: (env.STARQUERY_CORS_ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean),
    frontendDistPath:
      env.STARQUERY_FRONTEND_DIST_PATH?.trim() || path.resolve(process.cwd(), '..', 'frontend', 'dist'),
    serverName:
      env.STARQUERY_SERVER_NAME ?? (mode === 'hosted' ? 'Hosted Server' : 'Local Computer'),
    mode,
    requestBodyLimit: env.STARQUERY_REQUEST_BODY_LIMIT ?? '100mb',
    auth: {
      enabled: mode !== 'local',
      sessionTtlHours: Number(env.STARQUERY_AUTH_SESSION_TTL_HOURS ?? '720'),
      apiKeyTtlDays: Number(env.STARQUERY_AUTH_API_KEY_TTL_DAYS ?? '365'),
      rateLimitWindowMs: positiveSetting(env, 'STARQUERY_AUTH_RATE_LIMIT_WINDOW_MS', 600000),
      rateLimitMaxAttempts: positiveSetting(env, 'STARQUERY_AUTH_RATE_LIMIT_MAX_ATTEMPTS', 10),
      oidcStateTtlMinutes: positiveSetting(env, 'STARQUERY_AUTH_OIDC_STATE_TTL_MINUTES', 15),
      seedAdmin:
        seedAdminEmail && seedAdminPassword
          ? {
              email: seedAdminEmail,
              password: seedAdminPassword,
              name: env.STARQUERY_SEED_ADMIN_NAME?.trim() || 'Admin',
            }
          : undefined,
      openId:
        openIdIssuer && openIdClientId
          ? {
              issuer: openIdIssuer,
              clientId: openIdClientId,
              clientSecret: openIdClientSecret,
              scopes: env.STARQUERY_AUTH_OPENID_SCOPES?.trim() || 'openid profile email',
            }
          : undefined,
    },
    metaStore: {
      driver: metaDriver,
      sqlitePath:
        env.STARQUERY_META_SQLITE_PATH ??
        path.resolve(process.cwd(), '.starquery', 'starquery-meta.sqlite'),
      mysql: {
        tlsMode: mysqlTlsMode(env.STARQUERY_META_MYSQL_TLS),
        host: env.STARQUERY_META_MYSQL_HOST ?? '127.0.0.1',
        port: Number(env.STARQUERY_META_MYSQL_PORT ?? '3307'),
        user: env.STARQUERY_META_MYSQL_USER ?? 'starquery',
        password: env.STARQUERY_META_MYSQL_PASSWORD ?? 'starquery',
        database: env.STARQUERY_META_MYSQL_DATABASE ?? 'starquery',
      },
    },
    bootstrapConfigPath: env.STARQUERY_BOOTSTRAP_CONFIG_PATH,
  }
}

export type StartBackendServerOptions = Partial<Omit<AppConfig, 'metaStore' | 'auth'>> & {
  auth?: Partial<AppConfig['auth']>
  metaStore?: Partial<Omit<AppConfig['metaStore'], 'mysql'>> & {
    mysql?: Partial<AppConfig['metaStore']['mysql']>
  }
}

export function resolveConfig(overrides: StartBackendServerOptions, env: NodeJS.ProcessEnv): AppConfig {
  const config = loadAppConfig({ ...env, STARQUERY_MODE: overrides.mode ?? env.STARQUERY_MODE })
  const host = overrides.host ?? config.host
  if (config.mode === 'local' && !['127.0.0.1', 'localhost', '::1'].includes(host)) {
    throw new Error('Local mode requires a loopback HOST. Use hosted mode for network access.')
  }
  if (config.mode === 'hosted' && overrides.auth?.enabled === false) {
    throw new Error('Hosted mode requires authentication')
  }

  return {
    ...config,
    ...overrides,
    mode: config.mode,
    host,
    auth: {
      ...config.auth,
      ...overrides.auth,
      enabled: overrides.auth?.enabled ?? config.auth.enabled,
      seedAdmin: overrides.auth?.seedAdmin ?? config.auth.seedAdmin,
      openId: overrides.auth?.openId ?? config.auth.openId,
    },
    metaStore: {
      ...config.metaStore,
      ...overrides.metaStore,
      mysql: {
        ...config.metaStore.mysql,
        ...overrides.metaStore?.mysql,
      },
    },
  }
}
