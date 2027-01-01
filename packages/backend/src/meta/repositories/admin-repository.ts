import { and, asc, count, desc, eq, gt, inArray, isNull, lte, notInArray, or, sql, type SQL } from 'drizzle-orm'
import { mapDataSourceRow } from './data-sources-repository.ts'
import { nowForDriver } from '../utils.ts'
import type { MetaRepositoryContext } from './context.ts'
import { mapAuthTokenRow } from './auth-repository.ts'
import { mapRoleRow, mapUserRow } from './users-repository.ts'
import type { AuthTokenRecord, RoleRecord, UserRecord, UserWithRolesRecord } from '../types.ts'

export type AdminQuery = { q: string; filter: string; page: number; size: number; roleId?: string }

// instr treats % and _ literally on both SQLite and MySQL.
function search(q: string, ...columns: SQL[]) {
  if (!q) return undefined
  return or(...columns.map((column) => sql`instr(lower(${column}), lower(${q})) > 0`))
}

export function adminRepository(context: MetaRepositoryContext) {
  const {
    db,
    schema: { users, roles, userRoles, authTokens, projects, dataSources },
  } = context
  const isKey = eq(authTokens.kind, 'api_key')

  async function total(table: unknown, where?: SQL) {
    const [row] = await db.select({ n: count() }).from(table).where(where)
    return Number(row.n)
  }

  async function withRoles(records: UserRecord[], all = false): Promise<UserWithRolesRecord[]> {
    if (!records.length) return []
    const links = await db
      .select({ userId: userRoles.userId, role: roles })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(
        all
          ? undefined
          : inArray(
              userRoles.userId,
              records.map((user) => user.id),
            ),
      )
      .orderBy(asc(roles.name))
    const assigned = new Map<string, RoleRecord[]>()
    for (const link of links) {
      const entries = assigned.get(link.userId) ?? []
      entries.push(mapRoleRow(link.role))
      assigned.set(link.userId, entries)
    }
    return records.map((user) => {
      const entries = assigned.get(user.id) ?? []
      return { ...user, roles: entries, roleIds: entries.map((role) => role.id) }
    })
  }

  return {
    withRoles,
    // Check access changes in bounded batches, stopping at the first remaining administrator.
    async someUser(matches: (user: UserWithRolesRecord) => boolean) {
      let after: string | undefined
      const size = 100
      while (true) {
        const batch: UserRecord[] = (
          await db
            .select()
            .from(users)
            .where(after ? gt(users.id, after) : undefined)
            .orderBy(asc(users.id))
            .limit(size)
        ).map(mapUserRow)
        if ((await withRoles(batch)).some(matches)) return true
        if (batch.length < size) return false
        after = batch[batch.length - 1].id
      }
    },
    async legacyResources() {
      const [sources, keys] = await Promise.all([
        db.select().from(dataSources).orderBy(asc(dataSources.position), asc(dataSources.name)),
        db.select().from(authTokens).where(isKey).orderBy(desc(authTokens.createdAt)),
      ])
      return { sources: sources.map(mapDataSourceRow), keys: keys.map(mapAuthTokenRow) }
    },
    async summary() {
      const [userCount, roleCount, keyCount] = await Promise.all([total(users), total(roles), total(authTokens, isKey)])
      return { users: userCount, roles: roleCount, apiKeys: keyCount }
    },
    async options() {
      const [roleList, projectList, sourceList] = await Promise.all([
        db.select({ id: roles.id, name: roles.name, slug: roles.slug }).from(roles).orderBy(asc(roles.name)),
        db.select({ id: projects.id, name: projects.name }).from(projects).orderBy(asc(projects.name)),
        db
          .select({ id: dataSources.id, projectId: dataSources.projectId, name: dataSources.name })
          .from(dataSources)
          .orderBy(asc(dataSources.name)),
      ])
      return { roles: roleList, projects: projectList, dataSources: sourceList }
    },
    async users({ q, filter, page, size, roleId }: AdminQuery) {
      const where = and(
        search(q, users.email, users.name),
        filter === 'active' ? eq(users.disabled, false) : filter === 'disabled' ? eq(users.disabled, true) : undefined,
        filter === 'openid' || filter === 'local' ? eq(users.authProvider, filter) : undefined,
        roleId
          ? inArray(users.id, db.select({ id: userRoles.userId }).from(userRoles).where(eq(userRoles.roleId, roleId)))
          : undefined,
      )
      const rows = await db
        .select()
        .from(users)
        .where(where)
        .orderBy(asc(users.name), asc(users.email))
        .limit(size)
        .offset((page - 1) * size)
      const records = await withRoles(rows.map(mapUserRow))
      return { records, total: await total(users, where) }
    },
    async roles({ q, filter, page, size }: AdminQuery) {
      const assigned = db.select({ id: userRoles.roleId }).from(userRoles)
      const where = and(
        search(q, roles.name, roles.slug, roles.description, roles.permissionsJson),
        filter === 'assigned'
          ? inArray(roles.id, assigned)
          : filter === 'unused'
            ? notInArray(roles.id, assigned)
            : undefined,
      )
      const rows = await db
        .select()
        .from(roles)
        .where(where)
        .orderBy(asc(roles.name), asc(roles.slug))
        .limit(size)
        .offset((page - 1) * size)
      const entries: RoleRecord[] = rows.map(mapRoleRow)
      const counts = entries.length
        ? await db
            .select({ id: userRoles.roleId, n: count() })
            .from(userRoles)
            .where(
              inArray(
                userRoles.roleId,
                entries.map((role) => role.id),
              ),
            )
            .groupBy(userRoles.roleId)
        : []
      const byId = new Map(counts.map((row) => [row.id, Number(row.n)]))
      return {
        records: entries.map((role) => ({ ...role, members: byId.get(role.id) ?? 0 })),
        total: await total(roles, where),
      }
    },
    async apiKeys({ q, filter, page, size }: AdminQuery) {
      const now = nowForDriver(context.driver)
      const where = and(
        isKey,
        search(q, authTokens.name, authTokens.tokenPrefix, users.name, users.email),
        filter === 'expired' ? lte(authTokens.expiresAt, now) : undefined,
        filter === 'active'
          ? and(eq(users.disabled, false), or(isNull(authTokens.expiresAt), gt(authTokens.expiresAt, now)))
          : undefined,
        filter === 'permanent' ? isNull(authTokens.expiresAt) : undefined,
      )
      const owner = eq(users.id, authTokens.userId)
      const rows = await db
        .select({ token: authTokens, email: users.email, disabled: users.disabled })
        .from(authTokens)
        .innerJoin(users, owner)
        .where(where)
        .orderBy(desc(authTokens.createdAt), asc(authTokens.id))
        .limit(size)
        .offset((page - 1) * size)
      const [row] = await db.select({ n: count() }).from(authTokens).innerJoin(users, owner).where(where)
      const records: { token: AuthTokenRecord; email: string; disabled: boolean }[] = rows.map((entry) => ({
        token: mapAuthTokenRow(entry.token),
        email: entry.email,
        disabled: Boolean(entry.disabled),
      }))
      return { records, total: Number(row.n) }
    },
  }
}
