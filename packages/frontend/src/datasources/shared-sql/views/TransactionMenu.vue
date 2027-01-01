<script setup lang="ts">
import { ref, onBeforeUnmount } from 'vue'
import Button from 'primevue/button'
import Popover from 'primevue/popover'
import { createBackendClient } from '@/services/backend-api'
import { confirmProduction } from '@/services/production'
import { useToast } from 'primevue/usetoast'
import { getErrorMessage } from '@/services/error-message'
import type { SQLQueryTabData } from '@/types/sql'
const props = defineProps<{ data: SQLQueryTabData; endpoint: string; disabled: boolean }>()
const id = defineModel<string>({ required: true })
const busy = defineModel<boolean>('busy', { required: true })
const toast = useToast()
const client = createBackendClient(props.data.serverUrl)
const menu = ref<InstanceType<typeof Popover>>()
const points = ref<string[]>([])
let disposed = false
async function action(action: string, name?: string) {
  if (busy.value || props.disabled) return
  menu.value?.hide()
  busy.value = true
  try {
    if (action === 'commit' && !(await confirmProduction(props.data, 'Commit this transaction?')))
      return
    const response = await client.post(props.endpoint + '/transaction', {
      action,
      name,
      transactionId: id.value,
    })
    id.value = response.data.transactionId
    points.value = response.data.points
    if (disposed && id.value) rollback()
    else
      toast.add({
        severity: 'success',
        summary: (
          {
            commit: 'Committed',
            rollback: 'Rolled back',
            savepoint: 'Savepoint created',
            revert: 'Returned to ' + name,
            begin: 'Transaction started',
          } as Record<string, string>
        )[action],
        life: 1800,
      })
  } catch (error) {
    const detail = getErrorMessage(error, 'Transaction failed')
    if (
      (error as { response?: { data?: { transactionClosed?: boolean } } }).response?.data
        ?.transactionClosed
    )
      id.value = ''
    toast.add({ severity: 'error', summary: 'Transaction failed', detail, life: 5000 })
  } finally {
    busy.value = false
  }
}
function rollback() {
  const transactionId = id.value
  if (!transactionId) return
  void client
    .post(props.endpoint + '/transaction', { action: 'rollback', transactionId })
    .catch(() => undefined)
}
onBeforeUnmount(() => {
  disposed = true
  rollback()
})
</script>
<template>
  <Button
    size="small"
    :severity="id ? 'warn' : 'secondary'"
    :label="id ? 'Transaction' : 'Auto-commit'"
    icon="ti ti-chevron-down"
    icon-pos="right"
    text
    :disabled="disabled || busy"
    @click="menu?.toggle($event)"
  />
  <Popover ref="menu">
    <div class="w-56 space-y-2 text-xs">
      <p class="opacity-65 leading-relaxed">
        Manual transactions belong to this tab. Closing it or ten minutes of inactivity rolls back
        pending work.
      </p>
      <Button
        v-if="!id"
        label="Begin transaction"
        icon="ti ti-player-play"
        text
        size="small"
        @click="action('begin')"
      />
      <template v-else>
        <div class="flex gap-1">
          <Button label="Commit" size="small" @click="action('commit')" />
          <Button label="Rollback" severity="secondary" size="small" @click="action('rollback')" />
        </div>
        <template v-if="data.sourceType !== 'duckdb'">
          <Button
            label="Add savepoint"
            icon="ti ti-flag"
            size="small"
            severity="secondary"
            text
            @click="action('savepoint', 'sq_' + (points.length + 1))"
          />
          <button
            v-for="name in points"
            :key="name"
            class="block hover:text-primary py-1"
            @click="action('revert', name)"
          >
            Roll back to {{ name }}
          </button>
        </template>
      </template>
    </div>
  </Popover>
</template>
