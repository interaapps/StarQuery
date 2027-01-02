<script setup lang="ts">
import { computed } from 'vue'
import Select from 'primevue/select'
import { groupEndpoints, type Operation } from './groups'
import HttpMethod from './HttpMethod.vue'

const props = defineProps<{ endpoints: Operation[]; modelValue?: string }>()
const emit = defineEmits<{ 'update:modelValue': [id: string] }>()
const groups = computed(() =>
  groupEndpoints(props.endpoints).map(({ label, items }) => ({
    label,
    items: items.map(({ id, name, method, path }) => ({
      id,
      name,
      method,
      path,
      group: label,
      label: method + ' ' + (name || path),
    })),
  })),
)
const current = computed(() => props.endpoints.find((ep) => ep.id === props.modelValue))
</script>
<template>
  <Select
    :model-value="modelValue"
    :options="groups"
    option-group-label="label"
    option-group-children="items"
    option-label="label"
    option-value="id"
    placeholder="Choose endpoint…"
    aria-label="HTTP endpoint"
    size="small"
    class="min-w-0"
    :filter="endpoints.length > 8"
    :filter-fields="['name', 'group', 'path', 'method', 'id']"
    reset-filter-on-hide
    @update:model-value="emit('update:modelValue', $event ?? '')"
  >
    <template #value="{ placeholder }">
      <span v-if="current" class="flex items-center gap-2 min-w-0">
        <HttpMethod :method="current.method" />
        <span class="truncate">{{ current.name || current.path }}</span>
      </span>
      <span v-else>{{ placeholder }}</span>
    </template>
    <template #option="{ option }">
      <div class="flex items-center gap-2 min-w-0 max-w-[75vw]" :title="option.path">
        <HttpMethod :method="option.method" />
        <div class="min-w-0">
          <div class="text-sm truncate">{{ option.name || option.path }}</div>
          <div
            v-if="option.name && option.name !== option.path"
            class="text-xs font-mono opacity-65 truncate"
          >
            {{ option.path }}
          </div>
        </div>
      </div>
    </template>
  </Select>
</template>
