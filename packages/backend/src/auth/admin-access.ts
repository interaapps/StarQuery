import type { UserWithRolesRecord } from '../meta/types.ts'
import { adminPermissionTargets, hasAnyPermission } from './permissions.ts'

export function isEnabledAdmin(user: UserWithRolesRecord) {
  return (
    !user.disabled &&
    hasAnyPermission(
      [...user.permissions, ...user.roles.flatMap((role) => role.permissions)],
      adminPermissionTargets('access', 'read'),
    )
  )
}
