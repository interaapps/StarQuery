<script setup lang="ts">
import { ref } from 'vue'
import Button from 'primevue/button'
import ProgressBar from 'primevue/progressbar'
import { createBackendClient } from '@/services/backend-api'
import { getErrorMessage } from '@/services/error-message'
import { confirmProduction } from '@/services/production'
import { openSql } from '@/services/workspace-actions'
import type { SQLQueryTabData } from '@/types/sql'
const props = defineProps<{ data: SQLQueryTabData; tables: string[] }>()
const emit = defineEmits<{ close: [] }>()
const selected = ref<string[]>([])
const gzip = ref(true),
  busy = ref(false),
  mode = ref('both'),
  error = ref(''),
  status = ref('')
const file = ref<HTMLInputElement>()
async function backup() {
  if (
    !(await confirmProduction(
      props.data,
      'Download unmasked table backup?',
      selected.value.join(', '),
    ))
  )
    return
  busy.value = true
  status.value = error.value = ''
  try {
    const client = createBackendClient(props.data.serverUrl)
    const { data } = await client.post(
      '/api/projects/' + props.data.projectId + '/sources/' + props.data.sourceId + '/query/backup',
      { tables: selected.value, mode: mode.value },
    )
    const blob = new Blob([data.sql], { type: 'application/sql' })
    const out = gzip.value
      ? await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob()
      : blob
    const anchor = document.createElement('a')
    anchor.href = URL.createObjectURL(out)
    anchor.download =
      props.data.sourceName +
      '-' +
      new Date().toISOString().slice(0, 10) +
      '.sql' +
      (gzip.value ? '.gz' : '')
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(anchor.href), 10000)
    status.value = 'Exported ' + data.rows + ' rows · ' + (out.size / 1024).toFixed(1) + ' KiB'
  } catch (e) {
    error.value = getErrorMessage(e, (e as Error).message)
  } finally {
    busy.value = false
  }
}
async function restore() {
  const el = file.value,
    f = el?.files?.[0]
  if (!f || !el) return
  el.value = ''
  error.value = ''
  busy.value = true
  try {
    const stream = f.name.endsWith('.gz')
      ? f.stream().pipeThrough(new DecompressionStream('gzip'))
      : f.stream()
    const reader = stream.getReader(),
      decoder = new TextDecoder('utf-8', { fatal: true })
    let text = '',
      size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > 17 * 1024 * 1024) {
        await reader.cancel()
        throw new Error('Uncompressed backups must be smaller than 17 MiB.')
      }
      text += decoder.decode(value, { stream: true })
    }
    text += decoder.decode()
    if (!text.startsWith('-- Starquery table backup · ' + props.data.sourceType + ' · '))
      throw new Error('Choose a Starquery table backup for this database driver.')
    openSql(props.data, text, 'Restore · ' + f.name)
    emit('close')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="text-sm space-y-4">
    <div class="flex items-center gap-3">
      <select class="border app-border bg-transparent rounded py-1 px-2" v-model="mode">
        <option value="both">Schema and rows</option>
        <option value="schema">Schema only</option>
        <option value="data">Rows only</option>
      </select>
      <label class="flex items-center gap-2"><input type="checkbox" v-model="gzip" />Gzip</label>
      <button
        class="ml-auto text-primary"
        @click="selected = selected.length ? [] : tables.slice(0, 100)"
      >
        {{ selected.length ? 'Clear selection' : 'Select all' }}
      </button>
    </div>
    <div class="max-h-[28vh] border app-border rounded overflow-auto p-2 grid grid-cols-2 gap-2">
      <label
        v-for="name in tables"
        :key="name"
        class="flex items-center gap-2 text-xs mono truncate"
        ><input type="checkbox" :value="name" v-model="selected" />{{ name }}</label
      >
    </div>
    <p class="text-xs opacity-70 leading-relaxed">
      Unmasked SQL export of selected tables only. Up to 100 tables, 20,000 rows per table and 16
      MiB in total. Excludes accounts, triggers and routines.
    </p>
    <Button
      size="small"
      :disabled="busy || !selected.length"
      icon="ti ti-download"
      label="Download backup"
      @click="backup"
    />
    <div class="border-t app-border pt-3 space-y-2">
      <p class="text-xs opacity-70 leading-relaxed">
        Restore into empty tables or an empty schema. Choose a trusted backup, review the SQL, then
        choose Review restore in the editor. MySQL schema changes can commit immediately.
      </p>
      <input hidden ref="file" type="file" accept=".sql,.gz" @change="restore" />
      <Button
        size="small"
        severity="secondary"
        :disabled="busy"
        label="Review backup for restore"
        @click="file?.click()"
      />
    </div>
    <ProgressBar v-if="busy" mode="indeterminate" style="height: 3px" />
    <p v-if="error" class="text-red-500 text-xs">{{ error }}</p>
    <p v-else-if="status" class="opacity-60 text-xs">{{ status }}</p>
  </div>
</template>
