import { isDeepStrictEqual } from 'node:util'
import { isEnabledAdmin } from '../auth/admin-access.ts'
import { adminRepository } from './repositories/admin-repository.ts'
import { createPasswordHash, verifyPasswordHash } from '../auth/passwords.ts'
import { projectDataSourcePermissionTargets, projectPermissionTargets } from '../auth/permissions.ts'
import { hashAuthToken } from '../auth/tokens.ts'
import { BootstrapError, type BootstrapConfig } from '../bootstrap/load-bootstrap-config.ts'
import type { AppConfig } from '../config/app-config.ts'
import { buildProjectAccessPermissions } from '../routes/project-user-access.ts'
import type { MetaDatabaseConnection } from './connection.ts'
import { ensureDefaultMetaContent } from './default-content.ts'
import { createAuthToken, deleteAuthToken, getAuthTokenByHash, listAuthTokens } from './repositories/auth-repository.ts'
import { createDataSource, listDataSources, updateDataSource } from './repositories/data-sources-repository.ts'
import { createProject, listProjects, updateProject } from './repositories/projects-repository.ts'
import {
  createRole,
  createUser,
  getUserByEmail,
  listRoles,
  countUsers,
  listUserRoleIds,
  setUserRoleIds,
  updateRole,
  updateUser,
} from './repositories/users-repository.ts'
import { normalizeDateTimeForDriver, normalizeStoredDateTimeToIso, toSlug } from './utils.ts'

type BootstrapUser = NonNullable<BootstrapConfig['users']>[number]
type Connection = MetaDatabaseConnection

async function applyProjects(db: Connection, projects: BootstrapConfig['projects'] = []) {
  const bySlug = new Map((await listProjects(db)).map((project) => [project.slug, project]))
  const sources = new Map<string, Map<string, string>>()
  for (const [position, entry] of projects.entries()) {
    const slug = entry.slug ?? toSlug(entry.name)
    const { name, description = null } = entry
    const existing = bySlug.get(slug)
    const input = { name, slug, description, position }
    const project = existing ?? (await createProject(db, input))
    if (
      existing &&
      (existing.name !== name || existing.description !== description || existing.position !== position)
    ) {
      await updateProject(db, existing.id, input)
    }
    bySlug.set(slug, project)
    if (!entry.dataSources?.length) continue

    const current = new Map((await listDataSources(db, project.id)).map((source) => [source.name, source]))
    for (const [index, source] of entry.dataSources.entries()) {
      // Normalize away undefined optional fields, as the JSON column does.
      const config = JSON.parse(JSON.stringify(source.config))
      const position = source.position ?? index
      const previous = current.get(source.name)
      if (!previous) {
        current.set(source.name, await createDataSource(db, { ...source, projectId: project.id, config, position }))
      } else if (
        previous.type !== source.type ||
        previous.position !== position ||
        !isDeepStrictEqual(previous.config, config)
      ) {
        await updateDataSource(db, previous.id, { type: source.type, config, position })
      }
    }
    sources.set(slug, new Map([...current].map(([name, source]) => [name, source.id])))
  }

  return async (entry: Pick<BootstrapUser, 'permissions' | 'access'>, path: string) => {
    const permissions = [...(entry.permissions ?? [])]
    for (const [index, grant] of (entry.access ?? []).entries()) {
      const project = bySlug.get(grant.project)
      if (!project) throw new BootstrapError(`${path}.access[${index}]: unknown project slug`)
      if (!grant.dataSource) {
        permissions.push(...buildProjectAccessPermissions(project.id, grant.level))
        continue
      }
      if (!sources.has(project.slug)) {
        const list = await listDataSources(db, project.id)
        sources.set(project.slug, new Map(list.map((source) => [source.name, source.id])))
      }
      const sourceId = sources.get(project.slug)?.get(grant.dataSource)
      if (!sourceId) throw new BootstrapError(`${path}.access[${index}]: unknown datasource in project`)
      permissions.push(
        ...projectPermissionTargets(project.id, 'view', 'read').slice(-1),
        ...projectDataSourcePermissionTargets(project.id, sourceId, grant.level).slice(-1),
      )
    }
    return [...new Set(permissions)]
  }
}

async function applyApiKeys(db: Connection, userId: string, keys: BootstrapUser['apiKeys'], path: string) {
  if (!keys?.length) return
  const existing = await listAuthTokens(db, userId, 'api_key')
  for (const [i, key] of keys.entries()) {
    const matching = existing.filter((item) => item.name === key.name)
    const tokenHash = hashAuthToken(key.token)
    const token = await getAuthTokenByHash(db, tokenHash)
    if (matching.length > 1 || (token && token.id !== matching[0]?.id)) {
      throw new BootstrapError(`${path}.apiKeys[${i}]: ambiguous name or token already in use`)
    }
    const expiresAt = key.expiresAt
      ? normalizeStoredDateTimeToIso(normalizeDateTimeForDriver(key.expiresAt, db.driver))
      : null
    if (token && token.expiresAt === expiresAt) continue
    if (matching[0]) await deleteAuthToken(db, matching[0].id)
    if (expiresAt && Date.parse(expiresAt) <= Date.now()) continue
    await createAuthToken(db, {
      userId,
      name: key.name,
      kind: 'api_key',
      storage: 'api',
      tokenHash,
      tokenPrefix: key.token.slice(0, 12),
      expiresAt,
    })
  }
}

async function provision(db: Connection, config: BootstrapConfig) {
  const resolvePermissions = await applyProjects(db, config.projects)
  const roles = new Map((await listRoles(db)).map((role) => [role.slug, role]))
  for (const [index, entry] of (config.roles ?? []).entries()) {
    const slug = entry.slug ?? toSlug(entry.name)
    if (slug === 'admin') throw new BootstrapError(`roles[${index}]: admin is a built-in role`)
    const existing = roles.get(slug)
    const { name, description = null } = entry
    const permissions = await resolvePermissions(entry, `roles[${index}]`)
    const input = { name, slug, description, permissions }
    if (!existing) {
      roles.set(slug, await createRole(db, input))
    } else if (
      existing.name !== name ||
      existing.description !== description ||
      !isDeepStrictEqual(existing.permissions, permissions)
    ) {
      await updateRole(db, existing.id, input)
    }
  }

  for (const [index, entry] of (config.users ?? []).entries()) {
    const path = `users[${index}]`
    const { email, name, disabled } = entry
    const existing = await getUserByEmail(db, email)
    const password = entry.password ?? (!existing ? entry.initialPassword : undefined)
    const credentials =
      password &&
      !(
        existing?.passwordSalt &&
        existing.passwordHash &&
        verifyPasswordHash(password, existing.passwordSalt, existing.passwordHash)
      )
        ? createPasswordHash(password)
        : null
    const permissions = entry.permissions || entry.access ? await resolvePermissions(entry, path) : undefined
    const fields = {
      name,
      disabled,
      permissions,
      passwordHash: credentials?.hash,
      passwordSalt: credentials?.salt,
    }
    const user = existing ?? (await createUser(db, { email, ...fields }))
    if (
      existing &&
      (credentials ||
        name !== existing.name ||
        (disabled !== undefined && disabled !== existing.disabled) ||
        (permissions && !isDeepStrictEqual(permissions, existing.permissions)))
    ) {
      await updateUser(db, user.id, fields)
    }
    if (entry.roles) {
      const ids = entry.roles.map((slug, i) => {
        const role = roles.get(slug)
        if (!role) throw new BootstrapError(`${path}.roles[${i}]: unknown role slug`)
        return role.id
      })
      const desired = [...new Set(ids)].sort()
      if (!isDeepStrictEqual((await listUserRoleIds(db, user.id)).sort(), desired)) {
        await setUserRoleIds(db, user.id, desired)
      }
    }
    await applyApiKeys(db, user.id, entry.apiKeys, path)
  }
}

export async function initializeMetaContent(
  config: AppConfig,
  connection: Connection,
  bootstrap: BootstrapConfig | null,
) {
  try {
    await connection.db.transaction(async (db: Connection['db']) => {
      const tx = { ...connection, db }
      await ensureDefaultMetaContent(config, tx, !bootstrap?.projects?.length)
      if (!bootstrap) return
      await provision(tx, bootstrap)
      if (config.auth.enabled && (bootstrap.users?.length || bootstrap.roles?.length)) {
        const hasAdmin = await adminRepository(tx).someUser(
          (user) => isEnabledAdmin(user) && Boolean(user.passwordHash || config.auth.openId),
        )
        if (!hasAdmin && (await countUsers(tx))) {
          throw new BootstrapError('Bootstrap must leave an enabled admin with a password or OpenID sign-in')
        }
      }
    })
  } catch (error) {
    // Drizzle errors can contain the complete datasource configuration.
    if (!bootstrap || error instanceof BootstrapError) throw error
    throw new BootstrapError('Bootstrap failed while writing metadata. Check constraints and database connectivity.')
  }
}
