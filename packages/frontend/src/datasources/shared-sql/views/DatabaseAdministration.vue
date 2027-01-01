<script setup lang="ts">
import { ref, onMounted } from 'vue'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import { createBackendClient } from '@/services/backend-api'
import { getErrorMessage } from '@/services/error-message'
import { useConfirm } from 'primevue/useconfirm'
import { confirmProduction, environment } from '@/services/production'
import type { SQLQueryTabData } from '@/types/sql'
import { useToast } from 'primevue/usetoast'
const props = defineProps<{ data: SQLQueryTabData; tables: string[] }>()
const sections = {
  sessions: 'Sessions',
  locks: 'Lock inspector',
  storage: 'Storage',
  users: 'Users & roles',
  grants: 'Permissions',
}
type Section = keyof typeof sections
type Row = Record<string, string | number | boolean>
const section = ref<Section>('sessions')
const busy = ref(false),
  error = ref(''),
  rows = ref<Row[]>([])
const selected = ref<Row>()
const name = ref(''),
  table = ref(props.tables[0] ?? ''),
  privilege = ref('SELECT')
const client = createBackendClient(props.data.serverUrl)
const url =
  '/api/projects/' + props.data.projectId + '/sources/' + props.data.sourceId + '/query/admin'
const toast = useToast()
const confirm = useConfirm()
function confirmAction(preview: string) {
  if (environment(props.data) === 'Production')
    return confirmProduction(props.data, 'Apply database administration change?', preview)
  return new Promise<boolean>((resolve) =>
    confirm.require({
      header: 'Apply database change?',
      message: preview + ' on ' + props.data.sourceName,
      acceptLabel: 'Apply',
      rejectLabel: 'Cancel',
      accept: () => resolve(true),
      reject: () => resolve(false),
      onHide: () => resolve(false),
    }),
  )
}
async function load(key: Section) {
  busy.value = true
  rows.value = []
  error.value = ''
  section.value = key
  selected.value = undefined
  try {
    rows.value = (await client.post(url, { action: key })).data
  } catch (e) {
    error.value = getErrorMessage(e, 'Could not read database catalog')
  } finally {
    busy.value = false
  }
}
function account(row: Row) {
  return row.name + (row.host ? '@' + row.host : '')
}
function enabled(row: Row) {
  return props.data.sourceType === 'postgres' ? !!row.login : row.account_locked === 'N'
}
async function change(action: string, row?: Row) {
  if (busy.value) return
  const target =
    action === 'cancel'
      ? 'query in session ' + row?.pid
      : action === 'create'
        ? 'locked account ' + name.value
        : row
          ? account(row)
          : ''
  const preview =
    action +
    ' ' +
    target +
    (['grant', 'revoke'].includes(action) ? ' · ' + privilege.value + ' on ' + table.value : '')
  busy.value = true
  try {
    if (!(await confirmAction(preview)) || !busy.value) return
    await client.post(url, {
      action,
      name: row?.name ?? name.value,
      host: row?.host,
      pid: row ? Number(row.pid) : undefined,
      table: table.value,
      privilege: privilege.value,
    })
    name.value = ''
    toast.add({ severity: 'success', summary: 'Database updated', life: 2000 })
    await load(section.value)
  } catch (e) {
    error.value = getErrorMessage(e, 'Action failed')
  } finally {
    busy.value = false
  }
}
onMounted(() => load('sessions'))
</script>
<template>
  <div class="flex items-center gap-1 mb-3 flex-wrap">
    <Button
      v-for="(label, key) in sections"
      :key="key"
      size="small"
      :label="label"
      :disabled="busy"
      :text="section !== key"
      severity="secondary"
      @click="load(key)"
    />
    <Button
      icon="ti ti-refresh"
      text
      size="small"
      severity="secondary"
      class="ml-auto"
      aria-label="Refresh"
      :loading="busy"
      @click="load(section)"
    />
  </div>
  <div v-if="section === 'users'" class="flex gap-2 items-center mb-3">
    <InputText size="small" placeholder="New account" v-model="name" />
    <Button
      size="small"
      label="Create locked account"
      :disabled="busy || !name.trim()"
      @click="change('create')"
    />
    <span class="text-xs opacity-60"
      >Configure credentials in the database before enabling login.</span
    >
  </div>
  <p v-if="error" class="mb-3 text-xs text-red-500">{{ error }}</p>
  <p v-if="section === 'grants'" class="mb-3 text-xs opacity-60">
    Direct table grants visible to this connection. Select an account in Users &amp; roles to change
    grants.
  </p>
  <div class="h-[44vh] overflow-auto">
    <table v-if="rows.length" class="text-xs w-full text-left">
      <thead>
        <tr>
          <th v-if="section === 'sessions' || section === 'users'" />
          <th
            v-for="key in Object.keys(rows[0])"
            :key="key"
            class="px-3 py-2 whitespace-nowrap opacity-60"
          >
            {{ key }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="(row, i) in rows"
          :key="i"
          :class="[
            'border-t app-border hover:bg-neutral-500/10',
            selected === row ? 'bg-neutral-500/10' : '',
          ]"
        >
          <td v-if="section === 'sessions'">
            <Button
              size="small"
              label="Cancel query"
              text
              severity="danger"
              class="whitespace-nowrap"
              :disabled="busy"
              @click="change('cancel', row)"
            />
          </td>
          <td v-if="section === 'users'">
            <Button
              size="small"
              text
              label="Manage"
              :disabled="busy || row.privileged === true || row.privileged === 'Y'"
              @click="selected = row"
            />
          </td>
          <td v-for="(value, key) in row" :key="key" class="px-3 py-2 mono max-w-96 break-words">
            {{ value }}
          </td>
        </tr>
      </tbody>
    </table>
    <p v-else-if="!busy && !error" class="opacity-60 text-sm py-12 text-center">
      {{ section === 'locks' ? 'No blocked sessions' : 'No entries visible' }}
    </p>
  </div>
  <div v-if="selected" class="flex items-center gap-2 mt-4 text-xs">
    <b>{{ account(selected) }}</b>
    <Button
      size="small"
      severity="secondary"
      :disabled="busy"
      :label="enabled(selected) ? 'Disable login' : 'Enable login'"
      @click="change(enabled(selected) ? 'disable' : 'enable', selected)"
    />
    <select v-model="table" class="ml-auto py-2 bg-transparent">
      <option v-for="t in tables" :key="t">{{ t }}</option>
    </select>
    <select v-model="privilege" class="py-2 bg-transparent">
      <option v-for="p in ['SELECT', 'INSERT', 'UPDATE', 'DELETE']" :key="p">{{ p }}</option>
    </select>
    <Button
      size="small"
      :disabled="busy || !table"
      label="Grant"
      @click="change('grant', selected)"
    />
    <Button
      size="small"
      :disabled="busy || !table"
      label="Revoke"
      severity="danger"
      outlined
      @click="change('revoke', selected)"
    />
  </div>
</template>
