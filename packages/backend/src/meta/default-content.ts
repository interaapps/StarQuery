import { createPasswordHash, verifyPasswordHash } from '../auth/passwords.ts'
import type { AppConfig } from '../config/app-config.ts'
import type { MetaDatabaseConnection } from './connection.ts'
import { createProject, listProjects } from './repositories/projects-repository.ts'
import {
  createRole,
  createUser,
  getRoleBySlug,
  getUserByEmail,
  listUserRoleIds,
  setUserRoleIds,
  updateUser,
} from './repositories/users-repository.ts'

async function ensureAdminRole(connection: MetaDatabaseConnection) {
  const existing = await getRoleBySlug(connection, 'admin')
  if (existing) {
    return existing
  }

  return createRole(connection, {
    slug: 'admin',
    name: 'Admin',
    description: 'Full access to StarQuery.',
    permissions: ['*'],
  })
}

async function ensureSeedAdminUser(config: AppConfig, connection: MetaDatabaseConnection) {
  const seedAdmin = config.auth.seedAdmin
  if (!seedAdmin) {
    return
  }

  const email = seedAdmin.email.trim().toLowerCase()
  if (!email) {
    return
  }

  const adminRole = await ensureAdminRole(connection)
  const existing = await getUserByEmail(connection, email)

  if (!existing) {
    const password = createPasswordHash(seedAdmin.password)
    const user = await createUser(connection, {
      email,
      name: seedAdmin.name.trim() || 'Admin',
      passwordHash: password.hash,
      passwordSalt: password.salt,
      permissions: [],
    })

    await setUserRoleIds(connection, user.id, [adminRole.id])
    return
  }

  const roleIds = await listUserRoleIds(connection, existing.id)
  const name = seedAdmin.name.trim() || existing.name
  const unchanged =
    existing.passwordSalt &&
    existing.passwordHash &&
    verifyPasswordHash(seedAdmin.password, existing.passwordSalt, existing.passwordHash)
  if (!unchanged || existing.disabled || name !== existing.name) {
    const password = unchanged ? null : createPasswordHash(seedAdmin.password)
    await updateUser(connection, existing.id, {
      name,
      passwordHash: password?.hash,
      passwordSalt: password?.salt,
      disabled: false,
    })
  }
  if (!roleIds.includes(adminRole.id)) await setUserRoleIds(connection, existing.id, [...roleIds, adminRole.id])
}

async function ensureDefaultProject(connection: MetaDatabaseConnection) {
  const projects = await listProjects(connection)
  if (projects.length > 0) {
    return
  }

  await createProject(connection, {
    name: 'Default',
    slug: 'default',
    description: 'Default workspace',
    position: 0,
  })
}

export async function ensureDefaultMetaContent(
  config: AppConfig,
  connection: MetaDatabaseConnection,
  defaultProject: boolean,
) {
  await ensureAdminRole(connection)
  await ensureSeedAdminUser(config, connection)
  if (defaultProject) await ensureDefaultProject(connection)
}
