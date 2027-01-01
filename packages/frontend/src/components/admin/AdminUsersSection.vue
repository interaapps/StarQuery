<script setup lang="ts">
import { ref } from 'vue'
import Button from 'primevue/button'
import Menu from 'primevue/menu'
import { useAuthStore } from '@/stores/auth-store'
import type { AdminUserRecord } from '@/types/admin'
import AdminList from './AdminList.vue'

const props = defineProps<{
  revision: number
  canManageUsers: boolean
  canManageApiKeys: boolean
}>()
const emit = defineEmits<{
  edit: [user: AdminUserRecord]
  remove: [user: AdminUserRecord]
  createApiKey: [user: AdminUserRecord]
}>()
const auth = useAuthStore()
const expanded = ref('')
const menu = ref()
const actions = ref<{ label: string; icon: string; command: () => void }[]>([])
function showActions(event: MouseEvent, user: AdminUserRecord) {
  actions.value = [
    ...(props.canManageUsers
      ? [{ label: 'Edit user', icon: 'ti ti-edit', command: () => emit('edit', user) }]
      : []),
    ...(props.canManageApiKeys && !user.disabled
      ? [{ label: 'Create API key', icon: 'ti ti-key', command: () => emit('createApiKey', user) }]
      : []),
    ...(props.canManageUsers
      ? [{ label: 'Delete user', icon: 'ti ti-trash', command: () => emit('remove', user) }]
      : []),
  ]
  menu.value.toggle(event)
}
function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase()
}
</script>

<template>
  <AdminList
    v-slot="{ records }"
    section="users"
    :revision="revision"
    search="Search by name or email"
    :filters="{
      '': 'All users',
      active: 'Active',
      disabled: 'Disabled',
      local: 'Local',
      openid: 'OpenID',
    }"
    empty="No users yet"
    icon="ti ti-users"
  >
    <table class="admin-table user-row">
      <thead>
        <tr>
          <th class="w-[36%]">User</th>
          <th>Roles</th>
          <th class="w-[16%]">Sign-in</th>
          <th class="w-[16%]">Status</th>
          <th class="w-16"><span class="sr-only">Actions</span></th>
        </tr>
      </thead>
      <tbody v-for="user in records" :key="user.id">
        <tr>
          <td>
            <button
              type="button"
              class="identity"
              :aria-expanded="expanded === user.id"
              @click="expanded = expanded === user.id ? '' : user.id"
            >
              <span class="avatar" :class="'tint-' + (user.name.charCodeAt(0) % 4)">{{
                initials(user.name)
              }}</span>
              <span class="min-w-0"
                ><span class="title-line" :title="user.name"
                  >{{ user.name
                  }}<span v-if="auth.currentUser?.id === user.id" class="text-xs muted ml-1"
                    >(you)</span
                  ></span
                >
                <span class="sub-line" :title="user.email">{{ user.email }}</span>
              </span>
              <i
                class="ti shrink-0 muted"
                :class="expanded === user.id ? 'ti-chevron-up' : 'ti-chevron-down'"
              />
            </button>
          </td>
          <td data-label="Roles">
            <div class="flex items-center gap-1 min-w-0">
              <span v-if="user.roles.length" class="chip min-w-0"
                ><i class="ti ti-shield" /><span class="truncate">{{
                  user.roles[0]?.name
                }}</span></span
              >
              <span v-else class="muted">{{
                user.permissions.length ? 'Direct access' : 'No roles'
              }}</span>
              <button v-if="user.roles.length > 1" class="chip" @click="expanded = user.id">
                +{{ user.roles.length - 1 }}
              </button>
            </div>
          </td>
          <td data-label="Sign-in">
            <span class="muted">{{ user.authProvider === 'openid' ? 'OpenID' : 'Local' }}</span>
          </td>
          <td data-label="Status">
            <span class="status" :class="{ inactive: user.disabled }">{{
              user.disabled ? 'Disabled' : 'Active'
            }}</span>
          </td>
          <td class="actions">
            <Button
              v-if="canManageUsers || (canManageApiKeys && !user.disabled)"
              size="small"
              text
              severity="secondary"
              icon="ti ti-dots"
              :aria-label="'Actions for ' + user.email"
              aria-haspopup="menu"
              @click="showActions($event, user)"
            />
          </td>
        </tr>
        <tr v-if="expanded === user.id" class="details">
          <td colspan="5">
            <div class="flex flex-wrap items-center gap-2 mb-2">
              <strong>Roles</strong>
              <span v-for="role in user.roles" :key="role.id" class="chip">{{ role.name }}</span>
              <span v-if="!user.roles.length" class="muted">None</span>
            </div>
            <strong>Direct permissions</strong>
            <span v-if="!user.permissions.length" class="muted ml-2">None</span>
            <code v-for="pattern in user.permissions" :key="pattern">{{ pattern }}</code>
          </td>
        </tr>
      </tbody>
    </table>
  </AdminList>
  <Menu ref="menu" :model="actions" popup />
</template>
