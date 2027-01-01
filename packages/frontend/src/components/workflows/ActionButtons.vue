<script setup lang="ts">
import type { RowAction } from '../../../../types/workflows.mts'
defineProps<{ actions: RowAction[]; disabled: boolean }>()
defineEmits<{ run: [action: RowAction] }>()
</script>
<template>
  <div class="flex gap-1 flex-wrap" @dblclick.stop @keydown.enter.stop>
    <button
      v-for="a in actions"
      :key="a.id"
      class="if-btn !text-[11px] !px-2 !py-1 max-w-full"
      :class="{ 'if-primary': a.style === 'primary', 'if-danger': a.style === 'danger' }"
      :disabled="disabled"
      :title="a.label"
      @click.stop="$emit('run', a)"
    >
      <i class="ti" :class="a.kind === 'workflow' ? 'ti-automation' : 'ti-player-play'" /><span
        class="truncate"
        >{{ a.label }}</span
      >
    </button>
  </div>
</template>
