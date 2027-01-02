<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import Button from 'primevue/button'
import Message from 'primevue/message'
import AdminApiKeyRevealDialog from '@/components/admin/AdminApiKeyRevealDialog.vue'
import AdminApiKeysSection from '@/components/admin/AdminApiKeysSection.vue'
import AdminBootstrapSection from '@/components/admin/AdminBootstrapSection.vue'
import AdminUpdates from '@/components/admin/AdminUpdates.vue'
import AdminRoleDialog from '@/components/admin/AdminRoleDialog.vue'
import AdminRolesSection from '@/components/admin/AdminRolesSection.vue'
import AdminUserDialog from '@/components/admin/AdminUserDialog.vue'
import AdminUsersSection from '@/components/admin/AdminUsersSection.vue'
import ApiKeyDialog from '@/components/admin/ApiKeyDialog.vue'
import { useAdminView } from '@/composables/useAdminView'
import { useWorkspaceStore } from '@/stores/workspace-store'
import type { AdminSection } from '@/types/admin'
import '@/components/admin/admin.css'

const route = useRoute()
const workspace = useWorkspaceStore()
const {
  apiKeyDialogVisible,
  apiKeyTargetUser,
  canManageApiKeys,
  canManageRoles,
  canManageUsers,
  copyLatestApiKey,
  createApiKey,
  editingRole,
  editingUser,
  latestApiKey,
  latestApiKeyDialogVisible,
  ready,
  loading,
  saving,
  refresh,
  summary,
  revision,
  error,
  options,
  templates,
  openApiKeyDialog,
  openEditor,
  removeApiKey,
  removeRole,
  removeUser,
  roleDialogVisible,
  saveRole,
  saveUser,
  userDialogVisible,
} = useAdminView()
const section = computed(() => (route.params.section || 'users') as AdminSection)
const pages = computed(() => ({
  users: {
    title: 'Users',
    icon: 'ti-users',
    count: summary.value?.users,
    description: 'Manage accounts, sign-in and role assignments.',
    action: canManageUsers.value ? 'Add user' : '',
    create: () => openEditor('user'),
  },
  roles: {
    title: 'Roles',
    icon: 'ti-shield-check',
    count: summary.value?.roles,
    description: 'Group permissions and see who has access.',
    action: canManageRoles.value ? 'Add role' : '',
    create: () => openEditor('role'),
  },
  'api-keys': {
    title: 'API keys',
    icon: 'ti-key',
    count: summary.value?.apiKeys,
    description: 'Manage credentials for integrations and automation.',
    action: canManageApiKeys.value ? 'Create API key' : '',
    create: () => openApiKeyDialog(),
  },
  bootstrap: {
    title: 'Bootstrap',
    icon: 'ti-file-code',
    count: undefined,
    description: 'Configure the instance from a JSON file at startup.',
    action: '',
    create: undefined,
  },
}))
const groups = [
  { label: 'Access control', items: ['users', 'roles', 'api-keys'] },
  { label: 'Instance', items: ['bootstrap'] },
] as const
const current = computed(() => pages.value[section.value])
</script>

<template>
  <div class="admin-shell app-bg">
    <aside class="admin-nav">
      <nav aria-label="Administration">
        <div v-for="group in groups" :key="group.label">
          <h2>{{ group.label }}</h2>
          <RouterLink
            v-for="id in group.items"
            :key="id"
            :to="'/admin/' + id"
            :aria-current="id === section ? 'page' : undefined"
            :class="{ selected: id === section }"
          >
            <i :class="['ti', pages[id].icon]" />{{ pages[id].title }}
            <span v-if="pages[id].count !== undefined" class="count">{{ pages[id].count }}</span>
          </RouterLink>
        </div>
      </nav>
      <div class="admin-server">
        <i class="ti ti-server-2" />
        <div class="truncate">
          {{ workspace.serverInfo?.name || workspace.currentServer?.name }}
        </div>
      </div>
      <RouterLink to="/" class="back"><i class="ti ti-arrow-left" />Back to workspace</RouterLink>
    </aside>
    <div class="admin-content">
      <header class="flex flex-wrap items-center justify-between gap-4 mb-7 region-drag">
        <div>
          <h1 class="text-2xl font-bold tracking-tight">{{ current.title }}</h1>
          <p class="text-sm mt-1.5 muted">{{ current.description }}</p>
        </div>
        <div class="flex gap-2 region-no-drag">
          <Button
            aria-label="Refresh"
            icon="ti ti-refresh"
            v-tooltip.bottom="'Refresh'"
            outlined
            severity="secondary"
            size="small"
            :disabled="!ready"
            @click="refresh"
          />
          <Button
            v-if="current.action"
            size="small"
            icon="ti ti-plus"
            :label="current.action"
            :disabled="!summary || saving"
            :loading="loading"
            @click="current.create?.()"
          />
        </div>
      </header>
      <AdminUpdates v-if="ready && workspace.serverInfo?.mode === 'hosted'" />
      <Message v-if="error" severity="error"
        >{{ error }} <button class="underline" @click="refresh">Try again</button></Message
      >
      <div v-else-if="!ready || !summary" role="status" class="muted text-sm">
        Loading administration…
      </div>
      <AdminUsersSection
        v-else-if="section === 'users'"
        :revision="revision"
        :can-manage-users="canManageUsers"
        :can-manage-api-keys="canManageApiKeys"
        @edit="openEditor('user', $event)"
        @remove="removeUser"
        @create-api-key="openApiKeyDialog"
      />
      <AdminRolesSection
        v-else-if="section === 'roles'"
        :revision="revision"
        :can-manage-roles="canManageRoles"
        @edit="openEditor('role', $event)"
        @remove="removeRole"
      />
      <AdminApiKeysSection
        v-else-if="section === 'api-keys'"
        :revision="revision"
        :can-manage-api-keys="canManageApiKeys"
        @remove="removeApiKey"
      />
      <AdminBootstrapSection v-else :summary="summary.bootstrap" />
    </div>

    <AdminRoleDialog
      v-model:visible="roleDialogVisible"
      :mode="editingRole ? 'edit' : 'create'"
      :initial-value="editingRole"
      :permission-templates="templates"
      :saving="saving"
      @submit="saveRole"
    />
    <AdminUserDialog
      v-model:visible="userDialogVisible"
      :mode="editingUser ? 'edit' : 'create'"
      :initial-value="editingUser"
      :roles="options.roles"
      :permission-templates="templates"
      :saving="saving"
      @submit="saveUser"
    />
    <ApiKeyDialog
      v-model:visible="apiKeyDialogVisible"
      :user="apiKeyTargetUser"
      :saving="saving"
      @submit="createApiKey"
    />
    <AdminApiKeyRevealDialog
      v-model:visible="latestApiKeyDialogVisible"
      :api-key="latestApiKey"
      @copy="copyLatestApiKey"
    />
  </div>
</template>
