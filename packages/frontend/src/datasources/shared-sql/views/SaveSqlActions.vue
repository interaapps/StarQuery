<script setup lang="ts">
import { ref } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import SelectButton from 'primevue/selectbutton'
import { useConfirm } from 'primevue/useconfirm'
import { useToast } from 'primevue/usetoast'
import { savedSqlApi } from '../saved-sql'
import { getErrorMessage } from '@/services/error-message'
import type { SavedSql, SQLQueryTabData } from '@/types/sql'

const props = defineProps<{ data: SQLQueryTabData; query: string; dirty: boolean }>()
const emit = defineEmits<{ saved: [entry: SavedSql]; removed: [] }>()
const toast = useToast()
const confirm = useConfirm()
const api = savedSqlApi(props.data)
const visible = ref(false)
const busy = ref(false)
const error = ref('')
const name = ref('')
const kind = ref<SavedSql['kind']>('script')
const copy = ref(false)
const types = [
  { label: 'Script', value: 'script' },
  { label: 'Virtual view', value: 'view' },
]

function showDialog(asCopy = false, show = true) {
  const entry = props.data.savedSql
  name.value = entry && !asCopy ? entry.name : ''
  kind.value = entry?.kind ?? props.data.draftKind ?? 'script'
  copy.value = asCopy
  error.value = ''
  visible.value = show
}

function save() {
  if (busy.value || !props.query.trim()) return
  showDialog(false, !props.data.savedSql)
  if (props.data.savedSql) void submit()
}

async function submit() {
  if (!name.value.trim() || !props.query.trim() || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const entry = await api.save(
      { name: name.value.trim(), kind: kind.value, query: props.query },
      copy.value ? undefined : props.data.savedSql,
    )
    emit('saved', entry)
    visible.value = false
    toast.add({
      severity: 'success',
      summary: entry.kind === 'view' ? 'Virtual view saved' : 'Script saved',
      detail: entry.name,
      life: 2000,
    })
  } catch (e) {
    error.value = getErrorMessage(e, 'Could not save SQL.')
    visible.value = true
  } finally {
    busy.value = false
  }
}

function remove() {
  const entry = props.data.savedSql
  if (!entry || busy.value) return
  confirm.require({
    header: entry.kind === 'view' ? 'Delete virtual view?' : 'Delete script?',
    message: `Delete “${entry.name}”? The SQL will stay open as an unsaved draft.`,
    acceptLabel: 'Delete',
    rejectLabel: 'Cancel',
    acceptClass: 'p-button-danger',
    accept: async () => {
      busy.value = true
      try {
        await api.remove(entry)
        emit('removed')
      } catch (e) {
        toast.add({
          severity: 'error',
          summary: 'Could not delete SQL',
          detail: getErrorMessage(e, 'Try again.'),
          life: 4000,
        })
      } finally {
        busy.value = false
      }
    },
  })
}
defineExpose({ save })
</script>

<template>
  <Button
    text
    size="small"
    severity="secondary"
    icon="ti ti-device-floppy"
    label="Save"
    :disabled="busy || !query.trim() || (!!data.savedSql && !dirty)"
    @click="save"
  />
  <template v-if="data.savedSql">
    <Button
      text
      size="small"
      severity="secondary"
      icon="ti ti-pencil"
      aria-label="Rename or save a copy"
      v-tooltip.bottom="'Rename or save a copy'"
      :disabled="busy"
      @click="showDialog()"
    />
    <Button
      text
      size="small"
      severity="secondary"
      icon="ti ti-trash"
      aria-label="Delete saved SQL"
      v-tooltip.bottom="'Delete saved SQL'"
      :disabled="busy"
      @click="remove"
    />
  </template>
  <Dialog
    v-model:visible="visible"
    modal
    class="w-[26rem] max-w-[94vw]"
    :closable="!busy"
    :close-on-escape="!busy"
    :header="copy ? 'Save a copy' : data.savedSql ? 'Update saved SQL' : 'Save SQL'"
  >
    <form class="flex flex-col gap-4" @submit.prevent="submit">
      <SelectButton
        v-model="kind"
        :options="types"
        option-label="label"
        option-value="value"
        :allow-empty="false"
        :disabled="busy"
        aria-label="Save as"
      />
      <label class="flex flex-col gap-1 text-sm">
        Name
        <InputText
          v-model="name"
          autofocus
          required
          maxlength="120"
          :disabled="busy"
          :placeholder="kind === 'view' ? 'Recent orders' : 'Monthly report'"
        />
      </label>
      <p class="text-sm opacity-70">
        {{
          kind === 'view'
            ? 'Use one SELECT query. Opening the view runs it again without creating a database view.'
            : 'Store one or more statements. Opening the script does not run it.'
        }}
      </p>
      <p class="text-xs opacity-60">
        The full editor contents are saved for this datasource on the StarQuery server.
      </p>
      <Message v-if="error" severity="error">{{ error }}</Message>
      <div class="flex justify-end gap-2">
        <Button
          v-if="data.savedSql && !copy"
          text
          label="Save a copy"
          :disabled="busy"
          @click="showDialog(true)"
        />
        <Button
          text
          severity="secondary"
          label="Cancel"
          :disabled="busy"
          @click="visible = false"
        />
        <Button
          type="submit"
          label="Save"
          :loading="busy"
          :disabled="!name.trim() || !query.trim()"
        />
      </div>
    </form>
  </Dialog>
</template>
