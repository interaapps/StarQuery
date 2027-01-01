export type AdminRoleRecord = {
  id: string
  slug: string
  name: string
  description: string | null
  permissions: string[]
  createdAt?: string
  updatedAt?: string
}

export type AdminUserRecord = {
  id: string
  email: string
  name: string
  authProvider: 'local' | 'openid'
  externalSubject?: string | null
  disabled: boolean
  permissions: string[]
  roleIds: string[]
  roles: Pick<AdminRoleRecord, 'id' | 'name' | 'slug'>[]
  createdAt?: string
  updatedAt?: string
}

export type AdminApiKeyRecord = {
  id: string
  userId: string
  kind: 'session' | 'api_key'
  name: string
  tokenPrefix: string
  storage: 'local' | 'session' | 'api'
  expiresAt: string | null
  lastUsedAt: string | null
  createdAt: string
}

export type AdminRecords = {
  users: AdminUserRecord
  roles: AdminRoleRecord & { members: number }
  'api-keys': AdminApiKeyRecord & { email: string; disabled: boolean }
}

export type AdminSection = keyof AdminRecords | 'bootstrap'
export type AdminSummary = {
  users: number
  roles: number
  apiKeys: number
  bootstrap: {
    projects: number
    dataSources: number
    roles: number
    users: number
    apiKeys: number
  } | null
}

export type AdminOptions = {
  roles: Pick<AdminRoleRecord, 'id' | 'name' | 'slug'>[]
  projects: { id: string; name: string }[]
  dataSources: { id: string; projectId: string; name: string }[]
}

export type PermissionTemplate = {
  label: string
  value: string
}
