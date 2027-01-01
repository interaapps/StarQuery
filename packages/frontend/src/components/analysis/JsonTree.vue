<script setup lang="ts">
import { computed, ref } from 'vue'
const props = withDefaults(defineProps<{ value: unknown; depth?: number }>(), { depth: 0 })
const expanded = ref(props.depth < 2)
const count = ref(80)
const keys = computed(() =>
  props.value && typeof props.value === 'object' ? Object.keys(props.value) : [],
)
</script>
<template>
  <span
    v-if="value === null || typeof value !== 'object'"
    class="break-all whitespace-pre-wrap"
    :class="
      typeof value === 'string'
        ? 'text-emerald-700 dark:text-emerald-400'
        : 'text-primary-600 dark:text-primary-300'
    "
    >{{ JSON.stringify(value) }}</span
  >
  <template v-else>
    <button
      class="opacity-60 hover:opacity-100"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      <i :class="expanded ? 'ti ti-chevron-down' : 'ti ti-chevron-right'" />
      {{ Array.isArray(value) ? '[' + keys.length + ']' : '{' + keys.length + '}' }}
    </button>
    <div v-if="expanded && depth < 30" class="ml-1.5 border-l app-border pl-3">
      <div v-for="k in keys.slice(0, count)" :key="k" class="py-0.5 break-all">
        <span class="opacity-75">{{ k }}: </span
        ><JsonTree :depth="depth + 1" :value="(value as Record<string, unknown>)[k]" />
      </div>
      <button v-if="keys.length > count" @click="count += 80" class="text-primary-500">
        Show more
      </button>
    </div>
  </template>
</template>
