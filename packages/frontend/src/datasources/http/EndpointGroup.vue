<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ label: string; count: number; search?: string; reveal?: number }>()
const expanded = ref(true)
watch(
  () => [props.search, props.reveal],
  () => {
    if (props.search || props.reveal != null) expanded.value = true
  },
)
</script>
<template>
  <div class="min-w-0">
    <button
      type="button"
      class="http-group"
      :aria-expanded="expanded"
      :title="label"
      @click="expanded = !expanded"
    >
      <i class="ti" :class="expanded ? 'ti-chevron-down' : 'ti-chevron-right'" />
      <span class="truncate flex-1">{{ label }}</span>
      <span class="text-[11px] tabular-nums opacity-65">{{ count }}</span>
    </button>
    <div v-if="expanded" class="flex flex-col gap-0.5">
      <slot />
    </div>
  </div>
</template>
<style scoped>
.http-group {
  display: flex;
  align-items: center;
  width: 100%;
  text-align: left;
  gap: 6px;
  padding: 6px;
  font-size: 12px;
  font-weight: 600;
  border-radius: 6px;
  opacity: 0.8;
}
.http-group:hover {
  background: color-mix(in srgb, currentColor 6%, transparent);
  opacity: 1;
}
</style>
