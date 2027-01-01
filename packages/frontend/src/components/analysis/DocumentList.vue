<script setup lang="ts">
import { computed, ref } from 'vue'
import InputText from 'primevue/inputtext'
import JsonTree from './JsonTree.vue'
const props = defineProps<{ documents: { id: string; value: unknown; meta?: string }[] }>()
const search = ref('')
const matches = computed(() => {
  const term = search.value.trim().toLowerCase()
  if (!term) return props.documents
  return props.documents.filter((d) =>
    (d.id + JSON.stringify(d.value)).toLowerCase().includes(term),
  )
})
</script>
<template>
  <div class="h-full overflow-auto pb-20">
    <div class="flex items-center px-3 py-2 gap-3 app-bg border-b app-border sticky top-0">
      <InputText
        size="small"
        v-model="search"
        placeholder="Find on this page"
        aria-label="Find on this page"
      />
      <span class="text-xs opacity-60">{{ matches.length }} of {{ documents.length }}</span>
    </div>
    <details
      v-for="(doc, i) of matches"
      :key="doc.id + i"
      :open="i === 0"
      class="border-b app-border px-4 py-2 mono text-xs"
    >
      <summary class="cursor-pointer py-1 break-all">
        {{ doc.id }} <span class="opacity-55 ml-2">{{ doc.meta }}</span>
      </summary>
      <JsonTree :value="doc.value" />
    </details>
  </div>
</template>
