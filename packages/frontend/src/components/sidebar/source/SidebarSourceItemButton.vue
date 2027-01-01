<script setup lang="ts">
import Button from 'primevue/button'
import { useMobileLayout } from '@/composables/useMobileLayout'
const { mobile } = useMobileLayout()

const props = withDefaults(
  defineProps<{
    icon: string
    label: string
    disabled?: boolean
  }>(),
  {
    disabled: false,
  },
)

const emit = defineEmits<{
  click: []
  contextmenu: [event: MouseEvent]
}>()
</script>

<template>
  <div class="source-item contents">
    <Button
      class="flex w-full items-center justify-start text-sm rounded-md px-2 py-1 pr-1 truncate"
      :pt="{ label: 'font-normal' }"
      :icon
      :label
      text
      severity="contrast"
      size="small"
      :disabled="props.disabled"
      @click="emit('click')"
      @contextmenu.prevent="emit('contextmenu', $event)"
    />
    <Button
      v-if="mobile"
      text
      severity="secondary"
      icon="ti ti-dots"
      :aria-label="'Options for ' + label"
      @click="emit('contextmenu', $event)"
    />
  </div>
</template>
