import test from 'node:test'
import assert from 'node:assert/strict'
import { adminPermissionTargets, hasAnyPermission, permissionPatternMatches } from './permissions.ts'

test('global read grants cannot satisfy an unrestricted target or an admin write check', () => {
  assert.equal(permissionPatternMatches('*:read', '*'), false)
  assert.equal(hasAnyPermission(['*:read'], adminPermissionTargets('users', 'write')), false)
  assert.equal(hasAnyPermission(['*:read'], adminPermissionTargets('access', 'read')), true)
  assert.equal(hasAnyPermission(['*'], adminPermissionTargets('users', 'write')), true)
  assert.equal(hasAnyPermission(['admin.*:write'], adminPermissionTargets('roles', 'write')), true)
})
