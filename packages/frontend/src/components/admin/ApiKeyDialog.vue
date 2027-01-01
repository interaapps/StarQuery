<script setup lang="ts">
import { ref, watch } from 'vue'
import AutoComplete from 'primevue/autocomplete'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import { fetchAdminPage } from '@/services/admin-api'
import { useWorkspaceStore } from '@/stores/workspace-store'
import type { AdminUserRecord } from '@/types/admin'

const visible = defineModel<boolean>('visible', { required: true })
const props = defineProps<{ user: AdminUserRecord | null; saving: boolean }>()
const emit = defineEmits<{
  submit: [user: AdminUserRecord, payload: { name: string; expiresInDays?: number | null }]
}>()
const workspace = useWorkspaceStore()
const owner = ref<AdminUserRecord | string | null>(null)
const suggestions = ref<AdminUserRecord[]>([])
const name = ref('')
const error = ref(false)
const expiresInDays = ref<number | null>(null)
let request = 0

async function search(query: string) {
  const id = ++request
  error.value = false
  try {
    const { records } = await fetchAdminPage(await workspace.getClient(), 'users', {
      filter: 'active',
      q: query,
    })
    if (request === id) suggestions.value = records
  } catch {
    if (request === id) {
      suggestions.value = []
      error.value = true
    }
  }
}

watch(visible, (open) => {
  request++
  if (!open) return
  name.value = props.user ? props.user.name + ' API key' : ''
  owner.value = props.user
  expiresInDays.value = null
  error.value = false
  suggestions.value = []
})
</script>
<template>
  <Dialog
    v-model:visible="visible"
    modal
    header="Create API key"
    :style="{ width: '30rem', maxWidth: '95vw' }"
  >
    <div class="flex flex-col gap-4 text-sm">
      <div class="flex flex-col gap-2">
        <label for="key-owner">Owner</label>
        <AutoComplete
          v-model="owner"
          input-id="key-owner"
          dropdown
          fluid
          size="small"
          option-label="email"
          placeholder="Search active users"
          :suggestions="suggestions"
          force-selection
          @complete="search($event.query)"
        >
          <template #option="{ option }"
            ><div>
              {{ option.name }}
              <div class="text-xs opacity-70">{{ option.email }}</div>
            </div></template
          >
        </AutoComplete>
        <span v-if="error" class="text-red-500">Could not load users. Try searching again.</span>
      </div>
      <div class="flex flex-col gap-2">
        <label for="key-name">Key name</label>
        <InputText
          id="key-name"
          size="small"
          v-model="name"
          fluid
          placeholder="CI integration"
          maxlength="255"
        />
      </div>
      <div class="flex flex-col gap-2">
        <label for="key-days">Expires in days</label>
        <InputNumber
          input-id="key-days"
          size="small"
          v-model="expiresInDays"
          fluid
          :min="0"
          placeholder="Server default"
        />
        <p class="text-xs opacity-70">Use 0 for no expiry. The token will only be shown once.</p>
      </div>
      <div class="flex justify-end gap-2">
        <Button size="small" text severity="secondary" label="Cancel" @click="visible = false" />
        <Button
          size="small"
          label="Create API key"
          icon="ti ti-key"
          :loading="saving"
          :disabled="!name.trim() || !owner || typeof owner === 'string'"
          @click="
            owner &&
            typeof owner !== 'string' &&
            emit('submit', owner, { name: name.trim(), expiresInDays })
          "
        />
      </div>
    </div>
  </Dialog>
</template>
