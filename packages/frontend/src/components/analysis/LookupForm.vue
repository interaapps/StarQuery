<script setup lang="ts">
import { computed, ref } from 'vue'
import Button from 'primevue/button'
import { getErrorMessage } from '@/services/error-message'
import ColumnRelationEditor from '../table/ColumnRelationEditor.vue'
import { useColumnRelations } from '../table/use-column-relations'
import { resolveRelation, type ColumnRelation } from '../table/column-settings'
import { sensitive } from '@/services/preferences'

const props = defineProps<{ value: unknown; column: string }>()
const emit = defineEmits<{ done: [] }>()
const { sources, openRelation } = useColumnRelations()
const link = ref<ColumnRelation>()
const row = computed(() => ({ [props.column]: props.value }))
const error = ref('')

function lookup() {
  if (!link.value) return
  try {
    openRelation(link.value, props.column, row.value)
    emit('done')
  } catch (e) {
    error.value = getErrorMessage(e, 'Could not open this lookup')
  }
}
</script>
<template>
  <form
    v-if="sources.length"
    class="mt-5 border-t app-border pt-4 flex flex-col gap-3"
    @submit.prevent="lookup"
  >
    <strong class="text-sm">Look up value</strong>
    <ColumnRelationEditor
      v-model="link"
      :column="column"
      :sample="row"
      @update:model-value="error = ''"
    />
    <span v-if="error" class="text-sm text-red-500">{{ error }}</span>
    <Button
      v-if="link"
      size="small"
      class="self-start"
      type="submit"
      icon="ti ti-arrow-up-right"
      label="Open in new tab"
      :disabled="!resolveRelation(link, column, row, sensitive)"
    />
  </form>
</template>
