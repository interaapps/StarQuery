<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import SQLEditor from '../editors/SQLEditor.vue'
import { savedSqlApi } from '@/datasources/shared-sql/saved-sql'
import { sourceContext } from '@/services/workspace-actions'
import { getErrorMessage } from '@/services/error-message'
import type { DataSourceRecord } from '@/types/workspace'
import type { SavedSql } from '@/types/sql'
const props = defineProps<{ source?: DataSourceRecord }>()
const query = defineModel<string>({ required: true })
const saved = ref<Omit<SavedSql, 'query'>[]>([])
const error = ref(''),
  busy = ref(false)
const api = computed(() => {
  const ctx = props.source && sourceContext(props.source)
  return ctx && savedSqlApi(ctx)
})
let controller: AbortController
watch(
  api,
  async (service, _, cleanup) => {
    const ctrl = (controller = new AbortController())
    cleanup(() => ctrl.abort())
    saved.value = []
    error.value = ''
    busy.value = false
    if (!service) return
    try {
      const data = await service.list(ctrl.signal)
      if (!ctrl.signal.aborted) saved.value = data
    } catch {
      if (!ctrl.signal.aborted)
        error.value = 'Saved SQL unavailable. You can still enter SQL below.'
    }
  },
  { immediate: true },
)
async function copy(event: Event) {
  const el = event.target as HTMLSelectElement,
    id = el.value
  el.value = ''
  const signal = controller.signal
  if (!api.value || !id || busy.value) return
  const before = query.value
  busy.value = true
  try {
    const item = await api.value.get(id, signal)
    if (!signal.aborted && query.value === before) query.value = item.query
  } catch (e) {
    if (!signal.aborted) error.value = getErrorMessage(e, 'Could not copy SQL.')
  } finally {
    if (!signal.aborted) busy.value = false
  }
}
</script>
<template>
  <div class="grid gap-2 min-w-0">
    <div class="flex items-center justify-between gap-2">
      <strong class="text-xs">SQL script</strong>
      <div v-if="saved.length" class="max-w-[65%]">
        <select aria-label="Copy saved SQL" :disabled="busy" @change="copy">
          <option value="">{{ query ? 'Replace with saved SQL…' : 'Copy saved SQL…' }}</option>
          <option v-for="s in saved" :key="s.id" :value="s.id">{{ s.name }}</option>
        </select>
      </div>
    </div>
    <div class="min-w-0 rounded-lg overflow-hidden border app-border">
      <SQLEditor
        v-model="query"
        multiline
        height="11rem"
        :source-type="source?.type"
        placeholder="SELECT * FROM orders WHERE id = :id"
      />
    </div>
    <small>Use :id for a bound value. Saved SQL is copied into this definition.</small>
    <small v-if="error">{{ error }}</small>
  </div>
</template>
