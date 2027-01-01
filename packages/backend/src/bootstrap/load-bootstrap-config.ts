import fs from 'node:fs'
import { z } from 'zod'
import type { AppConfig } from '../config/app-config.ts'
import { isDataSourceAvailable, isKnownDataSourceType } from '../datasources/definitions.ts'
import { normalizeDataSourceConfig } from '../datasources/config.ts'
import type { DataSourceType } from '../datasources/types.ts'
import { toSlug } from '../meta/utils.ts'

const name = z.string().trim().min(1).max(255)
const slug = name.transform(toSlug).pipe(name)
const named = { name, slug: slug.optional(), description: z.string().trim().nullable().optional() }
const grants = {
  permissions: z.array(z.string().trim().min(1)).optional(),
  access: z
    .array(
      z.strictObject({
        project: slug,
        dataSource: name.optional(),
        level: z.enum(['read', 'write']),
      }),
    )
    .optional(),
}
const source = z.strictObject({
  name,
  type: z.custom<DataSourceType>(isKnownDataSourceType, 'Unknown datasource type'),
  position: z.int().nonnegative().optional(),
  config: z.record(z.string(), z.unknown()),
})
const user = z
  .strictObject({
    name,
    email: name.toLowerCase().pipe(z.email()),
    password: z.string().min(8).optional(),
    initialPassword: z.string().min(8).optional(),
    disabled: z.boolean().optional(),
    roles: z.array(slug).optional(),
    apiKeys: z
      .array(
        z.strictObject({
          name,
          token: z
            .string()
            .regex(/^[A-Za-z0-9_-]{43,}$/, 'Expected a random base64url token of at least 43 characters'),
          expiresAt: z.iso.datetime().nullable(),
        }),
      )
      .optional(),
    ...grants,
  })
  .refine((entry) => !(entry.password && entry.initialPassword), 'Choose either password or initialPassword')

const schema = z.strictObject({
  projects: z.array(z.strictObject({ ...named, dataSources: z.array(source).optional() })).optional(),
  roles: z.array(z.strictObject({ ...named, ...grants })).optional(),
  users: z.array(user).optional(),
})

export type BootstrapConfig = z.infer<typeof schema>
export class BootstrapError extends Error {}

function resolveEnvironment(value: unknown, env: NodeJS.ProcessEnv, path: string): unknown {
  if (Array.isArray(value)) return value.map((item, i) => resolveEnvironment(item, env, `${path}[${i}]`))
  if (!value || typeof value !== 'object') return value
  if ('$env' in value) {
    const key = value.$env
    if (Object.keys(value).length !== 1 || typeof key !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      throw new BootstrapError(`${path}: expected { "$env": "VARIABLE_NAME" }`)
    }
    if (!Object.hasOwn(env, key) || !env[key]) throw new BootstrapError(`${path}: missing environment variable ${key}`)
    return env[key]
  }
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveEnvironment(v, env, `${path}.${k}`)]))
}

function unique<T>(path: string, entries: T[] = [], identify: (item: T) => string) {
  const seen = new Set<string>()
  entries.forEach((entry, i) => {
    const key = identify(entry)
    if (!key || seen.has(key)) throw new BootstrapError(`${path}[${i}]: empty or duplicate identifier`)
    seen.add(key)
  })
}

export function parseBootstrapConfig(input: unknown, mode: AppConfig['mode'], env: NodeJS.ProcessEnv) {
  const result = schema.safeParse(resolveEnvironment(input, env, 'bootstrap'))
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new BootstrapError(`bootstrap.${issue.path.join('.')}: ${issue.message}`)
  }
  const config = result.data
  unique('projects', config.projects, (p) => p.slug ?? toSlug(p.name))
  unique('roles', config.roles, (r) => r.slug ?? toSlug(r.name))
  unique('users', config.users, (u) => u.email)
  for (const [i, entry] of (config.users ?? []).entries()) {
    unique(`users[${i}].apiKeys`, entry.apiKeys, (key) => key.name)
  }
  for (const [i, project] of (config.projects ?? []).entries()) {
    const path = `projects[${i}].dataSources`
    unique(path, project.dataSources, (s) => s.name)
    for (const [j, entry] of (project.dataSources ?? []).entries()) {
      if (!isDataSourceAvailable(entry.type, mode)) {
        throw new BootstrapError(`${path}[${j}]: ${entry.type} is unavailable in ${mode} mode`)
      }
      try {
        entry.config = normalizeDataSourceConfig(entry.type, entry.config)
      } catch {
        throw new BootstrapError(`${path}[${j}].config: invalid ${entry.type} configuration`)
      }
    }
  }
  return config
}

export function loadBootstrapConfig(config: AppConfig, env: NodeJS.ProcessEnv = process.env): BootstrapConfig | null {
  if (!config.bootstrapConfigPath) return null
  const text = fs.readFileSync(config.bootstrapConfigPath, 'utf-8')
  let input: unknown
  try {
    input = JSON.parse(text)
  } catch {
    // JSON.parse can include credentials from the offending line in its error.
    throw new BootstrapError('The bootstrap file is not valid JSON')
  }
  return parseBootstrapConfig(input, config.mode, env)
}
