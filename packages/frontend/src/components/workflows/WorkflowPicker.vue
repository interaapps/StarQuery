<script setup lang="ts">
import { computed } from 'vue'
import { useWorkflows } from './workspace'
import InputMapping from './InputMapping.vue'
const props = defineProps<{ fields: string[]; row: boolean }>()
const id = defineModel<string>()
const columns = defineModel<Record<string, string>>('columns')
const flows = useWorkflows()
const item = computed(() => flows.list.find((s) => s.id === id.value))
function change(event: Event) {
  id.value = (event.target as HTMLSelectElement).value
  columns.value = {}
}
function edit(existing = false) {
  flows.edit = {
    id: existing ? id.value : undefined,
    picked: (entry) => {
      if (id.value !== entry.id) columns.value = {}
      id.value = entry.id
    },
  }
}
</script>
<template>
  <div class="if-fields">
    <label
      >Workspace workflow
      <select aria-label="Workspace workflow" :value="id || ''" @change="change">
        <option value="">Choose workflow…</option>
        <option v-for="s in flows.list" :value="s.id" :key="s.id">
          {{ s.name }} · {{ s.count }} {{ s.count === 1 ? 'step' : 'steps' }}
        </option>
      </select>
    </label>
    <small v-if="item?.description">{{ item.description }}</small>
    <small v-if="id && !item">Unavailable or missing workflow. Check permissions.</small>
    <div class="flex flex-wrap gap-1">
      <button v-if="flows.canEdit" type="button" class="if-btn" @click="edit()">
        <i class="ti ti-plus" />New workflow
      </button>
      <button v-if="item && flows.canEdit" type="button" class="if-btn" @click="edit(true)">
        <i class="ti ti-pencil" />Edit
      </button>
      <button class="if-icon" type="button" aria-label="Reload workflows" @click="flows.refresh">
        <i class="ti ti-refresh" />
      </button>
    </div>
    <small v-if="item">Runs the latest saved version with the user's datasource permissions.</small>
    <InputMapping
      v-if="item && props.row"
      v-model="columns"
      :inputs="item.inputs"
      :fields="fields"
    />
    <small v-else-if="item?.inputs.length">Ask when running · {{ item.inputs.join(', ') }}</small>
  </div>
</template>
