<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import { environments, type Environment } from '@/services/workspace-environment'
import Button from 'primevue/button'
import type { ProjectRecord } from '@/types/workspace'

const visible = defineModel<boolean>('visible', { required: true })
const props = withDefaults(
  defineProps<{
    mode?: 'create' | 'edit'
    initialEnvironment?: Environment
    localOnly?: boolean
    initialValue?: Partial<Pick<ProjectRecord, 'name' | 'slug' | 'description'>> | null
  }>(),
  {
    mode: 'create',
    initialEnvironment: 'Default',
    initialValue: null,
  },
)

const emit = defineEmits<{
  submit: [
    payload: {
      name: string
      slug?: string
      description?: string
      environment: Environment
    },
  ]
}>()

const environment = ref<Environment>('Default')
const name = ref('')
const slug = ref('')
const description = ref('')

watch(
  () => visible.value,
  (nextVisible) => {
    if (!nextVisible) return
    environment.value = props.initialEnvironment
    name.value = props.initialValue?.name ?? ''
    slug.value = props.initialValue?.slug ?? ''
    description.value = props.initialValue?.description ?? ''
  },
)

const header = computed(() =>
  props.localOnly
    ? 'Workspace settings'
    : props.mode === 'edit'
      ? 'Edit Workspace'
      : 'Create Workspace',
)
const submitLabel = computed(() => (props.mode === 'edit' ? 'Save workspace' : 'Create workspace'))
</script>

<template>
  <Dialog v-model:visible="visible" modal :header="header" :style="{ width: '34rem' }">
    <div class="flex flex-col gap-4">
      <div class="flex flex-col gap-2">
        <label class="text-sm opacity-70">Project name</label>
        <InputText
          :disabled="localOnly"
          size="small"
          v-model="name"
          fluid
          placeholder="Analytics"
        />
      </div>

      <div class="flex flex-col gap-2">
        <label class="text-sm opacity-70">Slug</label>
        <InputText
          :disabled="localOnly"
          size="small"
          v-model="slug"
          fluid
          placeholder="analytics"
        />
      </div>

      <div class="flex flex-col gap-2">
        <label class="text-sm opacity-70">Description</label>
        <InputText
          :disabled="localOnly"
          size="small"
          v-model="description"
          fluid
          placeholder="Shared reporting workspace"
        />
      </div>

      <div class="flex flex-col gap-2">
        <label for="workspace-environment" class="text-sm opacity-70">Environment</label>
        <Select
          input-id="workspace-environment"
          size="small"
          v-model="environment"
          :options="[...environments]"
          fluid
        />
        <p class="text-xs opacity-60">
          Applies to all datasources in this workspace on this device.
          <span v-if="environment === 'Production'"
            >Production asks for confirmation before running commands or saving changes.</span
          >
        </p>
      </div>

      <div class="flex justify-end gap-2">
        <Button size="small" label="Cancel" severity="secondary" text @click="visible = false" />
        <Button
          size="small"
          :label="submitLabel"
          :icon="mode === 'edit' ? 'ti ti-check' : 'ti ti-folder-plus'"
          :disabled="!name.trim()"
          @click="
            emit('submit', {
              name: name.trim(),
              slug: slug.trim() || undefined,
              description: description.trim() || undefined,
              environment,
            })
          "
        />
      </div>
    </div>
  </Dialog>
</template>
