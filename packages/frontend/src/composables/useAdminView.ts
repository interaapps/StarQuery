import { computed, ref, shallowRef, watch } from 'vue'
import { useConfirm } from 'primevue/useconfirm'
import { useToast } from 'primevue/usetoast'
import {
  createAdminApiKey,
  createAdminRole,
  createAdminUser,
  deleteAdminApiKey,
  deleteAdminRole,
  deleteAdminUser,
  fetchAdminOptions,
  fetchAdminSummary,
  updateAdminRole,
  updateAdminUser,
} from '@/services/admin-api'
import { adminPermissionTargets } from '@/services/permissions'
import { getErrorMessage } from '@/services/error-message'
import { useAuthStore } from '@/stores/auth-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import type {
  AdminApiKeyRecord,
  AdminOptions,
  AdminRoleRecord,
  AdminSummary,
  AdminUserRecord,
  PermissionTemplate,
} from '@/types/admin'
import type { AxiosInstance } from 'axios'

function permissionTemplates(options: AdminOptions): PermissionTemplate[] {
  const templates = [
    { label: 'Full access', value: '*' },
    { label: 'Administration · Full access', value: 'admin.*' },
    { label: 'Administration · View', value: 'admin.access:read' },
    { label: 'Administration · Manage roles', value: 'admin.roles:write' },
    { label: 'Administration · Manage users', value: 'admin.users:write' },
    { label: 'Administration · Manage API keys', value: 'admin.apiKeys:write' },
    { label: 'Create workspaces', value: 'project.create:write' },
    { label: 'Manage all workspaces', value: 'project.manage.*:write' },
    { label: 'Manage users in all workspaces', value: 'project.users.*:write' },
  ]
  function sources(label: string, project: string, id = '*') {
    for (const access of ['read', 'write']) {
      templates.push({
        label: label + ' · ' + access,
        value: `project.manage.${project}.datasources.${id}:${access}`,
      })
    }
  }
  sources('All datasources', '*')
  const names = new Map(options.projects.map((p) => [p.id, p.name]))
  for (const { id, name } of options.projects) {
    templates.push(
      { label: name + ' · View workspace', value: `project.view.${id}:read` },
      { label: name + ' · Manage workspace', value: `project.manage.${id}:write` },
      { label: name + ' · Manage users', value: `project.users.${id}:write` },
    )
    sources(name + ' / All datasources', id)
    for (const [action, access] of [
      ['view', 'read'],
      ['query', 'read'],
      ['query', 'write'],
      ['manage', 'write'],
      ['table.edit', 'write'],
    ]) {
      templates.push({
        label: name + ' / ' + action + ' · ' + access,
        value: `datasource.${action}.${id}.*:${access}`,
      })
    }
  }
  for (const source of options.dataSources) {
    sources(names.get(source.projectId) + ' / ' + source.name, source.projectId, source.id)
  }
  return templates
}

export function useAdminView() {
  const workspace = useWorkspaceStore()
  const auth = useAuthStore()
  const toast = useToast()
  const confirm = useConfirm()
  const summary = shallowRef<AdminSummary>()
  const options = shallowRef<AdminOptions>({ roles: [], projects: [], dataSources: [] })
  const templates = computed(() => permissionTemplates(options.value))
  const error = ref('')
  const revision = ref(0)
  const saving = ref(false)
  const loading = ref(false)
  const ready = computed(
    () => workspace.hydrated && workspace.currentServer && !auth.loading && auth.canAccessAdmin,
  )
  const canManageRoles = computed(() =>
    auth.hasPermission(adminPermissionTargets('roles', 'write')),
  )
  const canManageUsers = computed(() =>
    auth.hasPermission(adminPermissionTargets('users', 'write')),
  )
  const canManageApiKeys = computed(() =>
    auth.hasPermission(adminPermissionTargets('apiKeys', 'write')),
  )

  const roleDialogVisible = ref(false)
  const userDialogVisible = ref(false)
  const apiKeyDialogVisible = ref(false)
  const latestApiKeyDialogVisible = ref(false)
  const editingRole = ref<AdminRoleRecord | null>(null)
  const editingUser = ref<AdminUserRecord | null>(null)
  const apiKeyTargetUser = ref<AdminUserRecord | null>(null)
  const latestApiKey = ref<{ token: string; tokenPrefix: string; userName: string } | null>(null)

  async function refresh() {
    const current = ++revision.value
    error.value = ''
    try {
      const result = await fetchAdminSummary(await workspace.getClient())
      if (current === revision.value) summary.value = result
    } catch (e) {
      if (current === revision.value)
        error.value = getErrorMessage(e, 'Could not load administration.')
    }
  }
  watch(
    ready,
    (value) => {
      if (value) void refresh()
    },
    { immediate: true },
  )
  watch(latestApiKeyDialogVisible, (visible) => {
    if (!visible) latestApiKey.value = null
  })

  function showError(summary: string, e: unknown) {
    toast.add({
      severity: 'error',
      summary,
      detail: getErrorMessage(e, 'Please try again.'),
      life: 4200,
    })
  }

  async function openEditor(
    ...[type, record]: ['user', AdminUserRecord?] | ['role', AdminRoleRecord?]
  ) {
    if (loading.value) return
    loading.value = true
    try {
      options.value = await fetchAdminOptions(await workspace.getClient())
      if (type === 'user') {
        editingUser.value = record ?? null
        userDialogVisible.value = true
      } else {
        editingRole.value = record ?? null
        roleDialogVisible.value = true
      }
    } catch (e) {
      showError('Could not load permission options', e)
    } finally {
      loading.value = false
    }
  }

  function openApiKeyDialog(user: AdminUserRecord | null = null) {
    apiKeyTargetUser.value = user
    apiKeyDialogVisible.value = true
  }

  async function mutate(summary: string, operation: (client: AxiosInstance) => Promise<void>) {
    if (saving.value) return
    saving.value = true
    try {
      await operation(await workspace.getClient())
      toast.add({ severity: 'success', summary, life: 2200 })
      await refresh()
    } catch (e) {
      showError('Could not save changes', e)
    } finally {
      saving.value = false
    }
  }

  function saveRole(payload: Parameters<typeof createAdminRole>[1]) {
    const editing = editingRole.value
    return mutate(editing ? 'Role updated' : 'Role created', async (client) => {
      if (editing) await updateAdminRole(client, editing.id, payload)
      else await createAdminRole(client, payload)
      roleDialogVisible.value = false
    })
  }

  function saveUser(payload: Parameters<typeof updateAdminUser>[2]) {
    const editing = editingUser.value
    return mutate(editing ? 'User updated' : 'User created', async (client) => {
      if (editing) await updateAdminUser(client, editing.id, payload)
      else if (payload.password)
        await createAdminUser(client, { ...payload, password: payload.password })
      else throw new Error('A password is required for new users')
      userDialogVisible.value = false
    })
  }

  function createApiKey(user: AdminUserRecord, payload: Parameters<typeof createAdminApiKey>[2]) {
    return mutate('API key created', async (client) => {
      const response = await createAdminApiKey(client, user.id, payload)
      latestApiKey.value = {
        token: response.token,
        tokenPrefix: response.tokenPrefix,
        userName: user.name,
      }
      apiKeyDialogVisible.value = false
      latestApiKeyDialogVisible.value = true
    })
  }

  async function copyLatestApiKey() {
    if (!latestApiKey.value) return
    try {
      await navigator.clipboard.writeText(latestApiKey.value.token)
      toast.add({ severity: 'success', summary: 'Token copied', life: 1800 })
    } catch (e) {
      showError('Select the token and copy it manually', e)
    }
  }

  function remove(
    header: string,
    message: string,
    success: string,
    operation: (client: AxiosInstance) => Promise<void>,
  ) {
    confirm.require({
      header,
      message,
      acceptClass: 'p-button-danger',
      rejectLabel: 'Cancel',
      acceptLabel: header,
      accept: () => mutate(success, operation),
    })
  }

  return {
    summary,
    ready,
    refresh,
    revision,
    error,
    options,
    templates,
    loading,
    saving,
    canManageApiKeys,
    canManageRoles,
    canManageUsers,
    roleDialogVisible,
    userDialogVisible,
    apiKeyDialogVisible,
    latestApiKeyDialogVisible,
    editingRole,
    editingUser,
    apiKeyTargetUser,
    latestApiKey,
    openEditor,
    openApiKeyDialog,
    saveRole,
    saveUser,
    createApiKey,
    copyLatestApiKey,
    removeRole: (role: AdminRoleRecord) =>
      remove(
        'Delete role',
        `Delete “${role.name}” and remove it from all users?`,
        'Role deleted',
        (client) => deleteAdminRole(client, role.id),
      ),
    removeUser: (user: AdminUserRecord) =>
      remove(
        'Delete user',
        `Delete ${user.email} and all their API keys?`,
        'User deleted',
        (client) => deleteAdminUser(client, user.id),
      ),
    removeApiKey: (key: AdminApiKeyRecord) =>
      remove(
        'Revoke key',
        `Revoke “${key.name}”? Clients using it will lose access immediately.`,
        'API key revoked',
        (client) => deleteAdminApiKey(client, key.id),
      ),
  }
}
