<script setup lang="ts">
import { computed, ref } from 'vue'
import Button from 'primevue/button'
import type { InterfaceProposal } from '../../../../types/agent.mts'
import { library } from '@/components/interfaces/model'
import { openInterface } from '@/components/interfaces/navigation'
import { useAgentStore } from '@/stores/agent-store'
import { useWorkspaceStore } from '@/stores/workspace-store'

const props = defineProps<{ block: InterfaceProposal }>()
const agent = useAgentStore()
const ws = useWorkspaceStore()
const selected = ref(props.block.changes.pages?.[0]?.id)
const page = computed(
  () => props.block.pages.find((p) => p.id === selected.value) ?? props.block.pages[0],
)
const edits = computed(() => props.block.changes.pages?.flatMap((p) => p.widgets ?? []) ?? [])
const sources = computed(() => [
  ...new Set(
    edits.value.flatMap((w) =>
      w.source ? [ws.dataSources.find((s) => s.id === w.source)?.name ?? w.source] : [],
    ),
  ),
])
const actions = computed(() =>
  edits.value.some(
    (w) =>
      w.create ||
      w.edit ||
      w.remove ||
      w.sql ||
      w.rowActions?.length ||
      (w.action && !['navigate', 'refresh', 'export'].includes(w.action)),
  ),
)
const images = computed(() =>
  edits.value.some(
    (w) =>
      w.kind === 'image' ||
      Object.values(w.formats ?? {}).includes('image') ||
      w.content?.startsWith('https://'),
  ),
)
const review = computed(() =>
  props.block.changes.pages?.map((p) => {
    const page = props.block.pages.find((item) => item.id === p.id)!
    return {
      ...p,
      name: page.name,
      widgets: p.widgets?.map(({ id, ...patch }) => {
        const w = page.widgets.find((item) => item.id === id)!
        return { id, title: w.title || library[w.kind][0], patch }
      }),
    }
  }),
)
function open() {
  const { interfaceId: id, name } = props.block
  if (!id) return
  if (agent.inTab) agent.show()
  openInterface({ id, name })
}
</script>
<template>
  <section class="rounded-xl border app-border text-xs min-w-0 overflow-hidden">
    <div class="py-2 px-3 flex items-center gap-2.5">
      <i class="ti ti-layout-dashboard text-lg text-primary-500 bg-primary-500/10 p-2 rounded-lg" />
      <div class="min-w-0">
        <p class="font-semibold text-sm break-words">{{ block.name }}</p>
        <span class="opacity-65 break-words"
          >{{ block.previousName !== undefined ? 'Edit interface' : 'New interface' }} ·
          {{ block.pages.length === 1 ? page.name : block.pages.length + ' pages' }} · Draft</span
        >
      </div>
    </div>
    <div v-if="block.linkedWorkflows?.length" class="px-3 py-2 break-words">
      <i class="ti ti-automation mr-1" />Linked workflows · {{ block.linkedWorkflows.join(', ') }}
    </div>
    <div class="px-3 py-2 bg-neutral-500/5 border-y app-border">
      <div v-if="block.pages.length > 1" class="flex gap-3 overflow-x-auto mb-2">
        <button
          v-for="p in block.pages"
          :key="p.id"
          :aria-pressed="p.id === page.id"
          @click="selected = p.id"
          class="cursor-pointer whitespace-nowrap pb-1 border-b-2"
          :class="
            p.id === page.id ? 'border-primary-500 font-medium' : 'border-transparent opacity-55'
          "
        >
          {{ p.name }}
        </button>
      </div>
      <div class="grid grid-cols-12 gap-1 overflow-auto max-h-44">
        <div
          v-for="w in page.widgets.filter((w) => !w.parent)"
          :key="w.id"
          class="border rounded-md min-w-0 px-1 flex justify-center items-center gap-1 overflow-hidden"
          :class="w.changed ? 'border-primary-500/30 bg-primary-500/10' : 'app-border opacity-65'"
          :title="w.title + ' · ' + library[w.kind][0]"
          :style="{
            gridColumn: 'span ' + w.width,
            minHeight: 24 + Math.min(w.height, 10) * 3 + 'px',
          }"
        >
          <i
            class="ti text-sm"
            :class="['ti-' + library[w.kind][1], { 'text-primary-500': w.changed }]"
          />
          <span class="truncate max-w-full text-[11px]">{{ w.title || library[w.kind][0] }}</span>
          <span v-if="w.kind === 'group'" class="opacity-70 truncate max-w-full">{{
            page.widgets
              .filter((c) => c.parent === w.id)
              .map((c) => c.title || c.kind)
              .join(' · ')
          }}</span>
        </div>
        <p v-if="!page.widgets.length" class="col-span-full opacity-60">Empty page</p>
      </div>
    </div>
    <div class="p-3 flex flex-col gap-1.5">
      <p v-if="block.previousName && block.name !== block.previousName" class="break-words">
        Renamed from {{ block.previousName }}
      </p>
      <p v-if="sources.length" class="break-words opacity-75">
        <i class="ti ti-database" /> {{ sources.join(' · ') }}
      </p>
      <p v-if="block.removed.length" class="text-red-500 break-words">
        Remove {{ block.removed.join(', ') }}
      </p>
      <details>
        <summary class="cursor-pointer">
          Review changes{{
            edits.length ? ' · ' + edits.length + (edits.length === 1 ? ' widget' : ' widgets') : ''
          }}
        </summary>
        <div
          class="select-text p-2 mt-1.5 rounded-md bg-neutral-500/5 max-h-64 overflow-auto break-words"
        >
          <p v-if="block.changes.name">Name · {{ block.name }}</p>
          <p v-if="block.changes.pageOrder">
            Page order · {{ block.changes.pageOrder.join(' → ') }}
          </p>
          <div v-for="p in review" :key="p.id" class="mt-1">
            <p class="font-semibold">
              {{ p.name }} <span class="opacity-60 font-normal">· {{ p.id }}</span>
            </p>
            <p v-if="p.widgetOrder">Widget order · {{ p.widgetOrder.join(' → ') }}</p>
            <div v-for="w in p.widgets" :key="w.id" class="border-t app-border py-2 mt-1">
              <p class="mb-1 font-medium">
                {{ w.title }} <span class="opacity-60 font-normal">· {{ w.id }}</span>
              </p>
              <dl class="grid grid-cols-[auto_1fr] gap-x-3 mono">
                <template v-for="(value, key) in w.patch" :key="key">
                  <dt class="opacity-60">{{ key }}</dt>
                  <dd class="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {{ typeof value === 'string' ? value || '""' : JSON.stringify(value) }}
                  </dd>
                </template>
              </dl>
            </div>
          </div>
        </div>
      </details>
      <template v-if="block.state === 'pending'">
        <p v-if="actions" class="text-amber-600">
          Includes SQL or actions. Review their configuration before saving.
        </p>
        <p v-if="images" class="text-amber-600">
          Image widgets can load external URLs when viewed.
        </p>
        <p v-if="block.unsaved" class="font-medium">Also saves your unsaved editor changes.</p>
        <p class="opacity-65">
          {{
            block.interfaceId
              ? 'Published versions and sharing stay unchanged.'
              : 'Saves an unpublished draft.'
          }}
        </p>
        <div class="flex justify-end gap-2 mt-1">
          <Button
            size="small"
            text
            severity="secondary"
            label="Decline"
            @click="agent.decide(block.callId, false)"
          />
          <Button
            size="small"
            icon="ti ti-check"
            :label="block.interfaceId ? 'Save changes' : 'Create draft'"
            @click="agent.decide(block.callId, true)"
          />
        </div>
      </template>
      <div v-else-if="block.state === 'executed'" class="flex items-center justify-between gap-2">
        <span><i class="ti ti-check text-green-500" /> Draft saved</span>
        <Button
          size="small"
          severity="secondary"
          outlined
          label="Open interface"
          icon="ti ti-arrow-up-right"
          @click="open"
        />
      </div>
      <span v-else class="opacity-70">{{
        block.error ??
        {
          running: 'Saving…',
          declined: 'Declined',
          expired: 'Proposal expired',
          unknown: 'Save outcome unknown. Check the interface.',
        }[block.state]
      }}</span>
    </div>
  </section>
</template>
