<script setup lang="ts">
import { computed, ref, watch, useId } from 'vue'
import { useToast } from 'primevue/usetoast'
import { getErrorMessage } from '@/services/error-message'
import type { HttpConfig } from '../../../../types/http.mts'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Button from 'primevue/button'
import {
  buildDataSourcePayload,
  dataSourceSubmissionIssue,
  createDataSourceFormState,
  listRegisteredDataSourceDefinitions,
} from '@/datasources/registry'
import { useWorkspaceStore } from '@/stores/workspace-store.ts'
import type { RegisteredDataSourceDefinition } from '@/datasources/shared/module'
import type { DataSourceType } from '@/types/datasources'
import type { DataSourceRecord } from '@/types/workspace'

const visible = defineModel<boolean>('visible', { required: true })
const workspaceStore = useWorkspaceStore()

const props = defineProps<{
  source?: DataSourceRecord | null
}>()

const toast = useToast()
const saving = ref(false)
const failure = ref('')
const hintId = useId()
const form = ref<{ reveal?: (path: PropertyKey[]) => void }>()
const nameField = ref<HTMLElement>()
const urlField = ref<HTMLElement>()
const name = ref('')
const type = ref<DataSourceType>('mysql')
const config = ref<Record<string, unknown>>({})
const redactedSecretFields = ref<string[]>([])
const definitions = computed(() => listRegisteredDataSourceDefinitions(workspaceStore.serverInfo))
const availableTypes = computed<DataSourceType[]>(() =>
  definitions.value.map((definition) => definition.type),
)
const isEditing = computed(() => Boolean(props.source))
const typeOptions = computed(() =>
  definitions.value.map((definition) => ({
    value: definition.type,
    label: definition.label,
    icon: definition.icon,
  })),
)
const currentDefinition = computed<RegisteredDataSourceDefinition | null>(
  () => definitions.value.find((definition) => definition.type === type.value) ?? null,
)
const currentFormComponent = computed(() => currentDefinition.value?.formComponent ?? null)
const currentFormProps = computed(
  () =>
    currentDefinition.value?.getFormProps?.({
      definition: currentDefinition.value,
      redactedSecretFields: redactedSecretFields.value,
      source: props.source,
    }) ?? {},
)

watch(
  () => visible.value,
  (nextVisible) => {
    failure.value = ''
    if (!nextVisible) return
    const initialType = props.source?.type ?? availableTypes.value[0] ?? 'mysql'
    const state = createDataSourceFormState(initialType, props.source)
    name.value = state.name
    type.value = state.type
    config.value = state.config
    redactedSecretFields.value = state.redactedSecretFields
  },
)

watch(type, (nextType) => {
  if (props.source?.type === nextType) {
    const state = createDataSourceFormState(nextType, props.source)
    config.value = state.config
    redactedSecretFields.value = state.redactedSecretFields
    return
  }

  const state = createDataSourceFormState(nextType)
  config.value = state.config
  redactedSecretFields.value = []
})

watch(availableTypes, (nextTypes) => {
  if (!nextTypes.includes(type.value)) {
    type.value = nextTypes[0] ?? 'mysql'
  }
})

const payload = computed(() =>
  buildDataSourcePayload({
    name: name.value,
    type: type.value,
    config: config.value,
    redactedSecretFields: redactedSecretFields.value,
  }),
)
const httpConfig = computed(() =>
  type.value === 'http' ? (config.value as HttpConfig) : undefined,
)
const issue = computed(() => {
  const match = workspaceStore.dataSources.find(
    (s) =>
      s.projectId === workspaceStore.currentProjectId &&
      s.id !== props.source?.id &&
      s.name === payload.value.name,
  )
  if (match)
    return {
      message: 'This name is already in use. Choose another datasource name.',
      path: ['name'],
    }
  return dataSourceSubmissionIssue({
    ...payload.value,
    redactedSecretFields: redactedSecretFields.value,
  })
})
function reveal() {
  const path = issue.value?.path
  if (!path) return
  const field =
    path[0] === 'name' ? nameField.value : path[0] === 'baseUrl' ? urlField.value : undefined
  if (field) field.querySelector('input')?.focus()
  else form.value?.reveal?.(path)
}
watch(
  payload,
  () => {
    failure.value = ''
  },
  { deep: true },
)
async function save() {
  if (saving.value || issue.value) return
  saving.value = true
  failure.value = ''
  const id = props.source?.id
  const data = payload.value
  try {
    if (id) await workspaceStore.updateDataSource(id, data)
    else await workspaceStore.createDataSource(data)
    toast.add({
      severity: 'success',
      summary: id ? 'Datasource updated' : 'Datasource created',
      detail: data.name + (id ? ' was saved' : ' is ready'),
      life: 2200,
    })
    visible.value = false
  } catch (error) {
    failure.value = getErrorMessage(
      error,
      'Could not save this datasource. Check the server connection.',
    )
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog
    v-model:visible="visible"
    class="datasource-dialog"
    :class="{ 'http-dialog': httpConfig }"
    :closable="!saving"
    :close-on-escape="!saving"
    modal
    :header="isEditing ? 'Edit Datasource' : 'Add Datasource'"
    :style="{ width: type === 'http' ? 'min(65rem, 96vw)' : '36rem' }"
  >
    <div :inert="saving" class="flex flex-col gap-4">
      <div :class="httpConfig ? 'http-connection' : 'flex flex-col gap-4'">
        <div ref="nameField" class="flex flex-col gap-2">
          <label class="text-sm opacity-70">Datasource name</label>
          <InputText
            size="small"
            v-model="name"
            aria-label="Datasource name"
            fluid
            :placeholder="httpConfig ? 'Orders API' : 'warehouse'"
          />
        </div>

        <div class="flex flex-col gap-2">
          <label class="text-sm opacity-70">Type</label>
          <Select
            size="small"
            v-model="type"
            :options="typeOptions"
            option-label="label"
            option-value="value"
            fluid
          >
            <template #value>
              <span class="flex gap-2 items-center">
                <i v-if="currentDefinition?.icon" :class="`ti ti-${currentDefinition.icon}`" />
                <span>{{ definitions.find((s) => s.type === type)?.label || '-' }}</span>
              </span>
            </template>
            <template #option="props">
              <span class="flex gap-2 items-center text-sm">
                <i v-if="props.option.icon" :class="`ti ti-${props.option.icon}`" />
                <span>{{ props.option.label }}</span>
              </span>
            </template>
          </Select>
        </div>

        <div v-if="httpConfig" ref="urlField" class="flex flex-col gap-2">
          <label class="text-sm opacity-70">Base URL</label>
          <InputText
            size="small"
            v-model="httpConfig.baseUrl"
            aria-label="Base URL"
            fluid
            placeholder="https://api.example.com/v1"
          />
        </div>
      </div>
      <Component
        ref="form"
        :is="currentFormComponent"
        v-if="currentFormComponent"
        v-model:config="config"
        v-bind="currentFormProps"
      />

      <div
        v-if="currentDefinition && type !== 'http'"
        class="rounded-xl border app-border px-3 py-2 text-xs opacity-65"
      >
        {{ currentDefinition.capabilities.sqlQuery ? 'SQL datasource' : 'Resource datasource' }}
      </div>
    </div>
    <template #footer>
      <div class="save-bar">
        <div :id="hintId" role="status" aria-live="polite" class="save-message">
          <span v-if="saving">Saving datasource…</span>
          <span v-else-if="failure" class="text-red-500">{{ failure }}</span>
          <template v-else-if="issue">
            <i class="ti ti-info-circle" aria-hidden="true" />
            <button
              v-if="issue.path"
              type="button"
              class="text-left hover:underline cursor-pointer"
              @click="reveal"
            >
              {{ issue.message }} <i class="ti ti-arrow-up-right" />
            </button>
            <span v-else>{{ issue.message }}</span>
          </template>
        </div>
        <Button
          size="small"
          :label="isEditing ? 'Save datasource' : 'Create datasource'"
          :icon="isEditing ? 'ti ti-device-floppy' : 'ti ti-database-plus'"
          :disabled="!!issue || saving"
          :loading="saving"
          :aria-describedby="hintId"
          :title="issue?.message"
          @click="save"
        />
      </div>
    </template>
  </Dialog>
</template>
<style scoped>
.http-connection {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(155px, 0.8fr) minmax(0, 1.65fr);
  gap: 14px;
}
.save-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  gap: 16px;
}
.save-message {
  font-size: 12px;
  display: flex;
  align-items: baseline;
  gap: 7px;
  line-height: 1.45;
  overflow-wrap: anywhere;
  min-width: 0;
}
.save-message > i {
  color: var(--p-primary-color);
  font-size: 15px;
}
.save-bar :deep(.p-button) {
  flex-shrink: 0;
  white-space: nowrap;
}
:global(.http-dialog.p-dialog) {
  max-height: 95dvh;
}
:global(.http-dialog .p-dialog-header) {
  padding-block: 14px;
}
:global(.http-dialog .p-dialog-footer) {
  padding-block: 12px 16px;
}
:global(.http-dialog .p-dialog-content) {
  padding-bottom: 0;
}
@media (max-width: 720px) {
  .http-connection {
    grid-template-columns: minmax(0, 1fr) minmax(130px, 0.75fr);
    gap: 8px;
  }
  .http-connection > div:last-child {
    grid-column: span 2;
  }
  .save-bar {
    flex-wrap: wrap;
    gap: 8px;
  }
  .save-bar :deep(.p-button) {
    margin-left: auto;
  }
}
</style>
