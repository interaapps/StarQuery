<script setup lang="ts">
import { computed, watch } from 'vue'
import { useAgentStore } from '@/stores/agent-store'
import { agentPrefs, effortName, pickModel, pickEffort } from '@/services/agent-settings'
import AgentPicker from './AgentPicker.vue'

const props = defineProps<{ defaults?: boolean }>()
const agent = useAgentStore()
const models = computed(() => agent.status?.models ?? [])
const model = computed(() =>
  props.defaults ? pickModel(models.value, agentPrefs.value.model) : agent.model,
)
watch(
  [model, () => agent.anyRunning],
  ([m, running]) => {
    if (!running) void agent.loadEfforts(m)
  },
  { immediate: true },
)
const effort = computed(() =>
  props.defaults ? pickEffort(model.value, agentPrefs.value.effort) : agent.effort,
)
const modelItems = computed(() =>
  models.value.map((m) => ({
    id: m.id,
    name: m.name,
    icon: 'cpu',
    hint: m.isDefault ? 'Default' : undefined,
    description: m.description || (m.name === m.id ? '' : m.id),
  })),
)
const levels: Record<string, number> = { none: 1, minimal: 1, low: 2, medium: 3, high: 4, xhigh: 5 }
const efforts = computed(
  () =>
    model.value?.efforts.map((e, i) => ({
      id: e.id,
      name: effortName(e.id),
      description: e.description,
      icon: 'antenna-bars-' + (levels[e.id] ?? Math.min(5, i + 1)),
    })) ?? [],
)
function choose(id: string) {
  if (props.defaults) {
    agentPrefs.value.model = id
    agentPrefs.value.effort = pickEffort(model.value, '')
  } else agent.chooseModel(id)
}
function level(value: string) {
  if (props.defaults) agentPrefs.value.effort = value
  else {
    if (model.value) agent.chooseModel(model.value.id)
    agent.chat.effort = value
  }
}
</script>
<template>
  <div class="flex items-center min-w-0" :class="defaults ? 'defaults gap-3 flex-wrap' : 'gap-0.5'">
    <AgentPicker
      label="Model"
      placeholder="Default model"
      :value="model?.id ?? ''"
      :options="modelItems"
      :search="models.length > 5 ? 'Find a model' : undefined"
      :disabled="agent.connecting"
      :compact="!defaults"
      :width="248"
      @select="choose"
    />
    <AgentPicker
      v-if="efforts.length"
      label="Reasoning effort"
      :value="effort"
      :options="efforts"
      :width="200"
      class="shrink-0 effort"
      :compact="!defaults"
      @select="level"
    />
  </div>
</template>
<style scoped>
.defaults :deep(.trigger) {
  min-width: 9rem;
  border: 1px solid var(--app-border-color);
  height: 36px;
  padding-inline: 12px;
  gap: 8px;
  font-size: 13px;
}
.defaults :deep(.trigger .ti-chevron-down) {
  margin-left: auto;
}
@container composer (max-width: 332px) {
  .effort :deep(.trigger span) {
    display: none;
  }
}
</style>
