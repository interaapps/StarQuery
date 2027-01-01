<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import { useToast } from 'primevue/usetoast'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import { generate, targets } from './codegen'
import type { Snapshot } from './result-data'
import type { SQLTableColumn } from '@/types/sql'
import { relationKey } from '@/datasources/shared-sql/relation-context'
const props = defineProps<{ data: Snapshot; metadata?: SQLTableColumn[] }>()
const context = inject(relationKey, null)
const toast = useToast()
const visible = defineModel<boolean>()
const target = ref<(typeof targets)[number]>(targets[0])
const name = ref(context?.value.data.tableName ?? 'QueryResult')
const code = computed(() =>
  generate(props.data, target.value, name.value, props.metadata, context?.value.links),
)
async function copy() {
  try {
    await navigator.clipboard.writeText(code.value)
    toast.add({ severity: 'success', summary: 'Code copied', life: 1600 })
  } catch {
    toast.add({ severity: 'warn', summary: 'Clipboard unavailable', life: 2000 })
  }
}
</script>
<template>
  <Dialog modal header="Generate code" class="w-[46rem] max-w-[94vw]" v-model:visible="visible">
    <div class="flex gap-2">
      <Select v-model="target" :options="[...targets]" size="small" class="grow" /><InputText
        v-model="name"
        aria-label="Table or model name"
        class="w-2/5"
        size="small"
      />
    </div>
    <pre
      class="my-3 p-3 text-xs mono rounded border app-border overflow-auto max-h-[50vh] leading-5"
      >{{ code }}</pre
    >
    <p class="text-xs opacity-70">
      {{ context ? 'Using table metadata.' : 'Types inferred from up to 500 result rows.' }}
      {{
        target === 'Drizzle Schema'
          ? 'PostgreSQL target. Import referenced tables before use.'
          : target === 'Prisma Model'
            ? 'Add inverse relations to the referenced models and check unique keys.'
            : target === 'Java Entity'
              ? 'Check entity identifiers and composite key classes.'
              : ''
      }}
    </p>
    <template #footer
      ><Button size="small" label="Copy code" icon="ti ti-copy" @click="copy"
    /></template>
  </Dialog>
</template>
