<script setup lang="ts">
import { computed } from 'vue'
import { useToast } from 'primevue/usetoast'
import { sensitive } from '@/services/preferences'
import { getErrorMessage } from '@/services/error-message'
import { resolveRelation, relationKind, type ColumnRelation } from './column-settings'
import { useColumnRelations } from './use-column-relations'

const props = defineProps<{
  link: ColumnRelation
  column: string
  row: Record<string, unknown>
  expanded?: boolean
}>()
const emit = defineEmits<{ opened: [] }>()
const toast = useToast()
const { findSource, openRelation } = useColumnRelations()
const target = computed(() => resolveRelation(props.link, props.column, props.row, sensitive))
const label = computed(() => {
  const source = findSource(props.link)
  return source ? source.name + ' · ' + target.value?.label : 'Linked datasource unavailable'
})
function open() {
  try {
    openRelation(props.link, props.column, props.row)
    emit('opened')
  } catch (e) {
    toast.add({
      severity: 'error',
      summary: 'Could not open relation',
      detail: getErrorMessage(e, 'Check column settings.'),
      life: 4000,
    })
  }
}
</script>
<template>
  <button
    v-if="target"
    type="button"
    class="text-primary-500 hover:underline cursor-pointer"
    :class="expanded ? 'flex items-center gap-2 text-xs text-left mt-3 break-all' : 'mr-1.5'"
    :title="label"
    aria-label="Open linked value"
    @mousedown.stop
    @dblclick.stop
    @click.stop="open"
  >
    <i
      class="ti"
      :class="relationKind(link.sourceType) === 'object' ? 'ti-cloud' : 'ti-arrow-up-right'"
    />
    <template v-if="expanded">{{ label }}</template>
  </button>
</template>
