<script setup lang="ts">
import type { Environment } from '@/services/workspace-environment'
defineProps<{ value: Environment }>()
const labels = { Development: 'DEV', Staging: 'STG', Production: 'PROD' }
const colors = {
  Development: 'text-emerald-600 dark:text-emerald-400',
  Staging: 'text-amber-600 dark:text-amber-400',
  Production: 'text-red-600 dark:text-red-400',
}
</script>

<template>
  <span
    v-if="value !== 'Default'"
    :title="value"
    class="mono shrink-0 text-[10px] font-semibold"
    :class="colors[value]"
    >{{ labels[value] }}</span
  >
</template>
