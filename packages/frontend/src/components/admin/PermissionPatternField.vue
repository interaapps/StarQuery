<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Select from 'primevue/select'
import Textarea from 'primevue/textarea'
import type { PermissionTemplate } from '@/types/admin'

const props = defineProps<{
  modelValue: string[]
  helpers: PermissionTemplate[]
  placeholder: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>()
const text = ref('')
const advanced = ref(false)
const labels = computed(() => new Map(props.helpers.map((item) => [item.value, item.label])))
function parse(value: string) {
  return [
    ...new Set(
      value
        .split(/[\n,]+/)
        .map((entry) => entry.trim())
        .filter(Boolean),
    ),
  ]
}
function update(value: string) {
  text.value = value
  emit('update:modelValue', parse(value))
}
watch(
  () => props.modelValue,
  (value) => {
    if (JSON.stringify(value) !== JSON.stringify(parse(text.value))) text.value = value.join('\n')
  },
  { immediate: true },
)
</script>

<template>
  <div class="flex flex-col gap-2 min-w-0">
    <Select
      size="small"
      fluid
      filter
      :model-value="null"
      :options="helpers"
      option-label="label"
      option-value="value"
      :filter-fields="['label', 'value']"
      :virtual-scroller-options="{ itemSize: 56 }"
      placeholder="Add a permission…"
      filter-placeholder="Search workspaces, datasources or permissions"
      aria-label="Add a permission"
      :option-disabled="(item: PermissionTemplate) => modelValue.includes(item.value)"
      @update:model-value="update([...modelValue, $event].join('\n'))"
    >
      <template #option="{ option }">
        <div class="min-w-0 max-w-[min(70vw,30rem)] h-10">
          <div class="truncate text-sm">{{ option.label }}</div>
          <div class="mono text-xs truncate opacity-65" :title="option.value">
            {{ option.value }}
          </div>
        </div>
      </template>
    </Select>
    <div
      v-if="!advanced && modelValue.length"
      class="flex flex-wrap gap-1.5 max-h-36 overflow-auto"
    >
      <button
        v-for="permission of modelValue"
        :key="permission"
        type="button"
        class="inline-flex items-center gap-2 rounded-md px-2 py-1 bg-neutral-500/10 text-xs hover:bg-red-500/10 cursor-pointer max-w-full"
        :title="permission"
        :aria-label="'Remove ' + (labels.get(permission) || permission)"
        @click="update(modelValue.filter((p) => p !== permission).join('\n'))"
      >
        <span class="truncate">{{ labels.get(permission) || permission }}</span>
        <i class="ti ti-x" />
      </button>
    </div>
    <button
      class="text-xs self-start font-medium cursor-pointer hover:underline"
      :aria-expanded="advanced"
      @click="advanced = !advanced"
    >
      <i class="ti ti-code" /> {{ advanced ? 'Show permission names' : 'Edit raw patterns' }}
    </button>
    <Textarea
      v-if="advanced"
      size="small"
      :model-value="text"
      fluid
      :rows="4"
      :placeholder="placeholder"
      aria-label="Permission patterns"
      class="mono text-xs resize-y"
      @update:model-value="update($event ?? '')"
    />
    <p v-if="advanced" class="text-xs opacity-70">
      One pattern per line. An asterisk (*) matches any value.
    </p>
  </div>
</template>
