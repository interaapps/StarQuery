<script setup lang="ts">
import { computed, ref } from 'vue'
import Popover from 'primevue/popover'
import { useAgentStore } from '@/stores/agent-store'
import type { UsageLimit } from '../../../../types/agent.mts'
const agent = useAgentStore()
const menu = ref<InstanceType<typeof Popover>>()
const limits = computed(() => agent.status?.limits ?? [])
const tokens = computed(() => agent.tokenUsage)
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })
function duration(l: UsageLimit) {
  if (!l.minutes) return l.id
  if (l.minutes % 1440 === 0) return l.minutes / 1440 + 'd'
  if (l.minutes % 60 === 0) return l.minutes / 60 + 'h'
  return l.minutes + 'm'
}
const summary = computed(() =>
  limits.value.length
    ? limits.value
        .slice(0, 2)
        .map((l) => duration(l) + ' ' + Math.max(0, 100 - l.usedPercent) + '%')
        .join(' · ') + ' left'
    : tokens.value
      ? compact.format(tokens.value.total) + ' tokens'
      : 'Usage',
)
</script>
<template>
  <button
    type="button"
    class="inline-flex items-center gap-1 px-1.5 py-1 hover:bg-neutral-500/10 rounded-md text-[11px] cursor-pointer whitespace-nowrap"
    aria-label="Provider usage"
    :title="summary"
    @click="menu?.toggle($event)"
  >
    <i class="ti ti-gauge text-sm" />{{ summary }}
  </button>
  <Popover ref="menu" :pt="{ content: { class: '!p-3' } }">
    <div class="w-60 text-xs space-y-3">
      <strong>{{ agent.providers.find((p) => p.id === agent.provider)?.name }} usage</strong>
      <div v-for="limit in limits" :key="limit.id">
        <div class="flex justify-between mb-1">
          <span>{{ duration(limit) }} window</span><strong>{{ limit.usedPercent }}% used</strong>
        </div>
        <div class="h-1.5 rounded-full bg-neutral-500/15 overflow-hidden">
          <div
            class="h-full rounded-full"
            :class="limit.usedPercent >= 90 ? 'bg-amber-500' : 'bg-primary-500'"
            :style="{ width: Math.min(100, limit.usedPercent) + '%' }"
          />
        </div>
        <div v-if="limit.reset" class="mt-1 text-[11px] opacity-60">
          Resets {{ new Date(limit.reset).toLocaleString() }}
        </div>
      </div>
      <p v-if="!limits.length" class="opacity-65">No rate limits reported by this provider.</p>
      <div v-if="tokens" class="space-y-1.5 border-t app-border pt-3">
        <div class="flex justify-between">
          <strong>Session tokens</strong>{{ tokens.total.toLocaleString() }}
        </div>
        <div class="flex justify-between opacity-75">
          <span>Input / output</span>{{ tokens.input.toLocaleString() }} /
          {{ tokens.output.toLocaleString() }}
        </div>
        <div class="flex justify-between opacity-75">
          <span>Last request</span>{{ tokens.last.toLocaleString() }}
        </div>
        <div v-if="tokens.context" class="flex justify-between opacity-75">
          <span>Context window</span>{{ tokens.context.toLocaleString() }}
        </div>
      </div>
    </div>
  </Popover>
</template>
