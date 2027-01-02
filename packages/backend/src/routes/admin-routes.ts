import type { Express, Response } from 'express'
import type { AppContext } from '../app-context.ts'
import { isEnabledAdmin } from '../auth/admin-access.ts'
import { z } from 'zod'
import { adminPermissionTargets } from '../auth/permissions.ts'
import { createPasswordHash } from '../auth/passwords.ts'
import type { AuthenticatedRequest } from '../auth/request.ts'
import { serializeAuthToken, serializeRole, serializeUser } from '../auth/serializers.ts'
import { requireAdminAccess, requirePermission } from '../auth/middleware.ts'
import { createRawAuthToken } from '../auth/tokens.ts'
import type { UserWithRolesRecord } from '../meta/types.ts'
import { toSlug } from '../meta/utils.ts'
import { sanitizeDataSourceRecord } from '../datasources/shared/secrets.ts'
import { createUpdateCheck } from '../services/updates.ts'

const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  size: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(255).default(''),
  filter: z.string().max(32).default(''),
  roleId: z.string().max(36).optional(),
})

export function registerAdminRoutes(app: Express, context: AppContext) {
  const { metaStore } = context
  const updates = createUpdateCheck(context.config)
  app.get('/api/admin/updates', async (req, res) => {
    if (context.config.mode !== 'hosted') return res.sendStatus(404)
    if (!requireAdminAccess(req as AuthenticatedRequest, res)) return
    res.set('Cache-Control', 'no-store').json(await updates(req.query.refresh === 'true'))
  })

  async function adminRemains(res: Response, afterChange: (user: UserWithRolesRecord) => UserWithRolesRecord | null) {
    if (!context.config.auth.enabled) return true
    const remains = await metaStore.admin().someUser((user) => {
      const next = afterChange(user)
      return next && isEnabledAdmin(next)
    })
    if (!remains) res.status(400).json({ error: 'At least one enabled admin user must remain' })
    return remains
  }

  app.get('/api/admin/summary', async (req, res) => {
    if (!requireAdminAccess(req as AuthenticatedRequest, res)) return
    res.json({ ...(await metaStore.admin().summary()), bootstrap: metaStore.bootstrapSummary })
  })

  app.get('/api/admin/options', async (req, res) => {
    if (!requireAdminAccess(req as AuthenticatedRequest, res)) return
    res.json(await metaStore.admin().options())
  })

  for (const section of ['users', 'roles', 'api-keys'] as const) {
    app.get('/api/admin/' + section, async (req, res) => {
      if (!requireAdminAccess(req as AuthenticatedRequest, res)) return
      const query = pageQuery.safeParse(req.query)
      if (!query.success) {
        res.status(400).json({ error: 'Invalid search or page parameters' })
        return
      }
      const admin = metaStore.admin()
      if (section === 'users') {
        const { records, total } = await admin.users(query.data)
        res.json({
          total,
          records: records.map((user) => ({
            ...serializeUser(user),
            roles: user.roles.map(({ id, slug, name }) => ({ id, slug, name })),
          })),
        })
      } else if (section === 'roles') {
        res.json(await admin.roles(query.data))
      } else {
        const { records, total } = await admin.apiKeys(query.data)
        res.json({
          total,
          records: records.map(({ token, email, disabled }) => ({
            ...serializeAuthToken(token),
            email,
            disabled,
          })),
        })
      }
    })
  }

  // Kept for clients predating paged admin lists.
  app.get('/api/admin/bootstrap', async (req, res) => {
    const authReq = req as AuthenticatedRequest
    if (!requireAdminAccess(authReq, res)) return

    const [users, roles, projects] = await Promise.all([
      context.metaStore.listUsers(),
      context.metaStore.listRoles(),
      context.metaStore.listProjects(),
    ])

    const usersWithRoles = await metaStore.admin().withRoles(users, true)
    const { sources, keys } = await metaStore.admin().legacyResources()

    res.json({
      users: usersWithRoles.map(serializeUser),
      roles: roles.map((role) => serializeRole(role)),
      projects,
      dataSources: sources.map(sanitizeDataSourceRecord),
      apiKeys: keys.map(serializeAuthToken),
    })
  })

  app.post('/api/admin/roles', async (req, res) => {
    const authReq = req as AuthenticatedRequest
    if (!requirePermission(authReq, res, adminPermissionTargets('roles', 'write'))) return

    const { name, slug, description, permissions } = req.body as {
      name?: string
      slug?: string
      description?: string | null
      permissions?: string[]
    }

    if (!name?.trim()) {
      res.status(400).json({ error: 'Role name is required' })
      return
    }

    const roleSlug = toSlug(slug || name)
    if (!roleSlug || (await metaStore.getRoleBySlug(roleSlug))) {
      res.status(409).json({ error: 'Choose a unique, non-empty role slug.' })
      return
    }
    const role = await context.metaStore.createRole({
      name,
      slug,
      description: description ?? null,
      permissions: Array.isArray(permissions) ? permissions : [],
    })

    res.status(201).json(serializeRole(role))
  })

  app.put('/api/admin/roles/:roleId', async (req, res) => {
    const authReq = req as AuthenticatedRequest
    if (!requirePermission(authReq, res, adminPermissionTargets('roles', 'write'))) return

    const permissions = Array.isArray(req.body.permissions) ? req.body.permissions : undefined
    if (
      permissions &&
      !(await adminRemains(res, (user) => ({
        ...user,
        roles: user.roles.map((role) => (role.id === req.params.roleId ? { ...role, permissions } : role)),
      })))
    )
      return

    if (req.body.slug) {
      const slug = toSlug(req.body.slug)
      const other = await metaStore.getRoleBySlug(slug)
      if (!slug || (other && other.id !== req.params.roleId)) {
        res.status(409).json({ error: 'Choose a unique, non-empty role slug.' })
        return
      }
    }
    const role = await context.metaStore.updateRole(req.params.roleId, {
      name: req.body.name,
      slug: req.body.slug,
      description: req.body.description,
      permissions,
    })

    res.json(serializeRole(role))
  })

  app.delete('/api/admin/roles/:roleId', async (req, res) => {
    const authReq = req as AuthenticatedRequest
    if (!requirePermission(authReq, res, adminPermissionTargets('roles', 'write'))) return

    if (
      !(await adminRemains(res, (user) => ({
        ...user,
        roles: user.roles.filter((role) => role.id !== req.params.roleId),
      })))
    )
      return

    await context.metaStore.deleteRole(req.params.roleId)
    res.json({ ok: true })
  })

  app.post('/api/admin/users', async (req, res) => {
    const authReq = req as AuthenticatedRequest
    if (!requirePermission(authReq, res, adminPermissionTargets('users', 'write'))) return

    const { email, name, password, permissions, roleIds, disabled } = req.body as {
      email?: string
      name?: string
      password?: string
      permissions?: string[]
      roleIds?: string[]
      disabled?: boolean
    }

    if (!email?.trim() || !name?.trim() || !password || password.length < 8) {
      res.status(400).json({ error: 'email, name, and a password with at least 8 characters are required' })
      return
    }

    if (await metaStore.getUserByEmail(email.trim().toLowerCase())) {
      res.status(409).json({ error: 'A user with this email already exists.' })
      return
    }
    if (
      roleIds &&
      (new Set(roleIds).size !== roleIds.length || (await metaStore.getRolesByIds(roleIds)).length !== roleIds.length)
    ) {
      res.status(400).json({ error: 'Choose valid roles and remove duplicate assignments.' })
      return
    }
    const passwordResult = createPasswordHash(password)
    const user = await context.metaStore.createUser({
      email,
      name,
      disabled: disabled === true,
      passwordHash: passwordResult.hash,
      passwordSalt: passwordResult.salt,
      permissions: Array.isArray(permissions) ? permissions : [],
    })

    await context.metaStore.setUserRoleIds(user.id, Array.isArray(roleIds) ? roleIds : [])
    const created = await context.metaStore.getUserWithRoles(user.id)
    res.status(201).json(created ? serializeUser(created) : null)
  })

  app.put('/api/admin/users/:userId', async (req, res) => {
    const authReq = req as AuthenticatedRequest
    if (!requirePermission(authReq, res, adminPermissionTargets('users', 'write'))) return

    const { email, name, password, permissions, roleIds, disabled } = req.body as {
      email?: string
      name?: string
      password?: string
      permissions?: string[]
      roleIds?: string[]
      disabled?: boolean
    }

    if (password !== undefined && (typeof password !== 'string' || password.length < 8)) {
      res.status(400).json({ error: 'Passwords require at least 8 characters' })
      return
    }
    const passwordPatch = password ? createPasswordHash(password) : null

    const currentUser = await context.metaStore.getUserWithRoles(req.params.userId)
    if (!currentUser) {
      res.status(404).json({ error: 'User not found' })
      return
    }

    if (Array.isArray(roleIds) || permissions !== undefined || disabled !== undefined) {
      const nextRoles = Array.isArray(roleIds) ? await metaStore.getRolesByIds(roleIds) : currentUser.roles
      if (roleIds && (new Set(roleIds).size !== roleIds.length || nextRoles.length !== roleIds.length)) {
        res.status(400).json({ error: 'Choose valid roles and remove duplicate assignments.' })
        return
      }
      const nextPermissions = Array.isArray(permissions) ? permissions : currentUser.permissions
      const nextDisabled = disabled ?? currentUser.disabled

      const next = { ...currentUser, permissions: nextPermissions, disabled: nextDisabled, roles: nextRoles }
      if (!isEnabledAdmin(next) && !(await adminRemains(res, (user) => (user.id === currentUser.id ? null : user))))
        return
    }

    if (email && email !== currentUser.email) {
      const other = await metaStore.getUserByEmail(email.trim().toLowerCase())
      if (other && other.id !== currentUser.id) {
        res.status(409).json({ error: 'A user with this email already exists.' })
        return
      }
    }

    const user = await context.metaStore.updateUser(req.params.userId, {
      ...(email !== undefined ? { email } : {}),
      ...(name !== undefined ? { name } : {}),
      ...(permissions !== undefined ? { permissions } : {}),
      ...(disabled !== undefined ? { disabled } : {}),
      ...(passwordPatch
        ? {
            passwordHash: passwordPatch.hash,
            passwordSalt: passwordPatch.salt,
          }
        : {}),
    })

    if (Array.isArray(roleIds)) {
      await context.metaStore.setUserRoleIds(user.id, roleIds)
    }

    const updated = await context.metaStore.getUserWithRoles(user.id)
    res.json(updated ? serializeUser(updated) : null)
  })

  app.delete('/api/admin/users/:userId', async (req, res) => {
    const authReq = req as AuthenticatedRequest
    if (!requirePermission(authReq, res, adminPermissionTargets('users', 'write'))) return

    if (!(await adminRemains(res, (user) => (user.id === req.params.userId ? null : user)))) return

    await context.metaStore.deleteUser(req.params.userId)
    res.json({ ok: true })
  })

  app.post('/api/admin/users/:userId/api-keys', async (req, res) => {
    const authReq = req as AuthenticatedRequest
    if (!requirePermission(authReq, res, adminPermissionTargets('apiKeys', 'write'))) return

    const { name, expiresInDays } = req.body as {
      name?: string
      expiresInDays?: number
    }

    if (!name?.trim()) {
      res.status(400).json({ error: 'API key name is required' })
      return
    }

    const owner = await metaStore.getUserById(req.params.userId)
    if (!owner || owner.disabled) {
      res.status(400).json({ error: 'Choose an active owner for this key.' })
      return
    }
    const token = createRawAuthToken()
    const expiryDays =
      typeof expiresInDays === 'number' && Number.isFinite(expiresInDays)
        ? expiresInDays
        : context.config.auth.apiKeyTtlDays
    const expiresAt = expiryDays > 0 ? new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000).toISOString() : null

    const record = await context.metaStore.createAuthToken({
      userId: req.params.userId,
      kind: 'api_key',
      name: name.trim(),
      tokenPrefix: token.prefix,
      tokenHash: token.hash,
      storage: 'api',
      expiresAt,
    })

    res.status(201).json({
      ...serializeAuthToken(record),
      token: token.raw,
    })
  })

  app.delete('/api/admin/api-keys/:tokenId', async (req, res) => {
    const authReq = req as AuthenticatedRequest
    if (!requirePermission(authReq, res, adminPermissionTargets('apiKeys', 'write'))) return

    await context.metaStore.deleteAuthToken(req.params.tokenId)
    res.json({ ok: true })
  })
}
