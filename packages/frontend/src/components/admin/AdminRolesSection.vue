<script setup lang="ts">
import { ref } from 'vue'
import Button from 'primevue/button'
import type { AdminRoleRecord } from '@/types/admin'
import AdminList from './AdminList.vue'
defineProps<{ revision: number; canManageRoles: boolean }>()
defineEmits<{ edit: [role: AdminRoleRecord]; remove: [role: AdminRoleRecord] }>()
const expanded = ref('')
</script>
<template>
  <AdminList
    v-slot="{ records }"
    section="roles"
    :revision="revision"
    search="Search roles or permissions"
    :filters="{ '': 'All roles', assigned: 'Assigned', unused: 'Unassigned' }"
    empty="No roles yet"
    icon="ti ti-shield"
  >
    <table class="admin-table">
      <thead>
        <tr>
          <th class="w-[27%]">Role</th>
          <th>Description</th>
          <th class="w-[15%]">Members</th>
          <th class="w-[18%]">Permissions</th>
          <th class="w-24"><span class="sr-only">Actions</span></th>
        </tr>
      </thead>
      <tbody v-for="role in records" :key="role.id">
        <tr>
          <td>
            <button
              class="identity"
              :aria-expanded="expanded === role.id"
              @click="expanded = expanded === role.id ? '' : role.id"
            >
              <span class="avatar rounded-lg"><i class="ti ti-shield-check text-lg" /></span>
              <span class="min-w-0"
                ><span class="title-line">{{ role.name }}</span
                ><span class="sub-line mono">{{ role.slug }}</span></span
              >
            </button>
          </td>
          <td data-label="Description">
            <span class="muted line-clamp-2" :title="role.description || ''">{{
              role.description || '—'
            }}</span>
          </td>
          <td data-label="Members">
            <RouterLink
              class="inline-flex items-center gap-1.5 hover:underline"
              :to="{ path: '/admin/users', query: { role: role.id, label: role.name } }"
            >
              <i class="ti ti-users muted" />{{ role.members }}
            </RouterLink>
          </td>
          <td data-label="Permissions">
            <button
              class="chip"
              :aria-expanded="expanded === role.id"
              @click="expanded = expanded === role.id ? '' : role.id"
            >
              {{ role.permissions.includes('*') ? 'Full access' : role.permissions.length }}
              <i class="ti" :class="expanded === role.id ? 'ti-chevron-up' : 'ti-chevron-down'" />
            </button>
          </td>
          <td class="actions">
            <div v-if="canManageRoles" class="flex justify-end">
              <Button
                size="small"
                text
                severity="secondary"
                icon="ti ti-pencil"
                :aria-label="'Edit ' + role.name"
                v-tooltip.top="'Edit role'"
                @click="$emit('edit', role)"
              />
              <Button
                size="small"
                text
                severity="secondary"
                icon="ti ti-trash"
                :aria-label="'Delete ' + role.name"
                v-tooltip.top="'Delete role'"
                @click="$emit('remove', role)"
              />
            </div>
          </td>
        </tr>
        <tr v-if="expanded === role.id" class="details">
          <td colspan="5">
            <p v-if="role.description" class="mb-2">{{ role.description }}</p>
            <code v-for="permission of role.permissions" :key="permission">{{ permission }}</code>
            <span v-if="!role.permissions.length">No permissions assigned</span>
          </td>
        </tr>
      </tbody>
    </table>
  </AdminList>
</template>
