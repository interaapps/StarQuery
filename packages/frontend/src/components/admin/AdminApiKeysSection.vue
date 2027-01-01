<script setup lang="ts">
import Button from 'primevue/button'
import type { AdminApiKeyRecord } from '@/types/admin'
import AdminList from './AdminList.vue'
defineProps<{ revision: number; canManageApiKeys: boolean }>()
defineEmits<{ remove: [apiKey: AdminApiKeyRecord] }>()
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
</script>
<template>
  <AdminList
    v-slot="{ records }"
    section="api-keys"
    :revision="revision"
    search="Search by key, prefix or owner"
    :filters="{ '': 'All keys', active: 'Active', expired: 'Expired', permanent: 'No expiry' }"
    empty="No API keys yet"
    icon="ti ti-key"
  >
    <table class="admin-table">
      <thead>
        <tr>
          <th class="w-[27%]">API key</th>
          <th>Owner</th>
          <th class="w-[18%]">Last used</th>
          <th class="w-[18%]">Expires</th>
          <th class="w-16"><span class="sr-only">Actions</span></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="key in records" :key="key.id">
          <td>
            <div class="identity">
              <span class="avatar rounded-lg"><i class="ti ti-key text-lg" /></span>
              <span class="min-w-0"
                ><span class="title-line" :title="key.name">{{ key.name }}</span
                ><span class="sub-line mono">{{ key.tokenPrefix }}…</span></span
              >
            </div>
          </td>
          <td data-label="Owner">
            <div class="min-w-0">
              <div class="truncate" :title="key.email">{{ key.email }}</div>
              <span class="sub-line" v-if="key.disabled">Disabled</span>
            </div>
          </td>
          <td data-label="Last used">
            <span
              class="muted"
              :title="key.lastUsedAt ? new Date(key.lastUsedAt).toLocaleString() : ''"
              >{{ key.lastUsedAt ? date.format(Date.parse(key.lastUsedAt)) : 'Never' }}</span
            >
          </td>
          <td data-label="Expires">
            <span
              v-if="key.expiresAt"
              :title="new Date(key.expiresAt).toLocaleString()"
              :class="{ 'text-red-500': Date.parse(key.expiresAt) <= Date.now() }"
            >
              {{
                Date.parse(key.expiresAt) <= Date.now()
                  ? 'Expired'
                  : date.format(Date.parse(key.expiresAt))
              }} </span
            ><span v-else class="muted">No expiry</span>
          </td>
          <td class="actions">
            <Button
              v-if="canManageApiKeys"
              size="small"
              text
              severity="secondary"
              icon="ti ti-trash"
              :aria-label="'Revoke ' + key.name"
              v-tooltip.top="'Revoke key'"
              @click="$emit('remove', key)"
            />
          </td>
        </tr>
      </tbody>
    </table>
  </AdminList>
</template>
