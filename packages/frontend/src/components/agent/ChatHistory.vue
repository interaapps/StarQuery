<script setup lang="ts">
import { computed, ref } from 'vue'
import { useAgentStore } from '@/stores/agent-store'
import type { Chat } from '@/services/agent-history'
import { settingsSection } from '@/services/agent-settings'

const agent = useAgentStore()
const emit = defineEmits<{ selected: [] }>()
const search = ref(''),
  editing = ref(''),
  title = ref('')
const list = computed(() => {
  const q = search.value.toLowerCase().trim()
  return agent.chats
    .filter(
      (c) =>
        !q ||
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.prompt.toLowerCase().includes(q)),
    )
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated)
})
function focus(el: unknown) {
  if (el instanceof HTMLInputElement) el.focus()
}
function pick(id: string) {
  agent.select(id)
  emit('selected')
}
function rename(c: Chat) {
  if (editing.value !== c.id) return
  if (title.value.trim()) {
    c.title = title.value.trim()
    agent.save(c)
  }
  editing.value = ''
}
function startRename(c: Chat) {
  editing.value = c.id
  title.value = c.title
}
function pin(c: Chat) {
  c.pinned = !c.pinned
  agent.save(c)
}
function remove(c: Chat) {
  if (window.confirm('Delete this conversation and its saved results from this device?'))
    void agent.remove(c.id)
}
function time(t: number) {
  const date = new Date(t)
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString([], { day: 'numeric', month: 'short' })
}
function state(c: Chat) {
  const msg = c.messages[c.messages.length - 1]
  if (msg?.blocks.some((b) => b.type === 'interface' && b.state === 'pending'))
    return 'Review draft'
  if (msg?.blocks.some((b) => b.type === 'approval' && b.http && b.state === 'pending'))
    return 'Review HTTP'
  if (msg?.blocks.some((b) => b.type === 'approval' && b.state === 'pending')) return 'Review SQL'
  return msg?.status === 'running' ? 'Working' : c.temporary ? 'Temporary' : time(c.updated)
}
function create() {
  agent.newChat()
  emit('selected')
}
</script>
<template>
  <div class="history app-bg flex flex-col h-full min-h-0 text-[13px]">
    <div class="px-3 pt-4 pb-3">
      <button
        class="flex items-center px-2 py-2 w-full gap-2 font-semibold cursor-pointer rounded-lg hover:bg-neutral-500/10"
        @click="create"
      >
        <i class="ti ti-edit text-base" />New chat<i class="ti ti-plus ml-auto opacity-50" />
      </button>
      <label class="mt-2 px-2.5 py-2 flex gap-2 items-center rounded-lg border app-border">
        <i class="ti ti-search opacity-60" /><input
          class="outline-none w-full min-w-0"
          v-model="search"
          aria-label="Search chats"
          placeholder="Search chats"
        />
      </label>
    </div>
    <div class="overflow-auto min-h-0 flex-1 px-2">
      <p v-if="!list.length" class="p-3 text-xs opacity-60">No matching chats</p>
      <template v-for="(c, i) in list" :key="c.id">
        <h3
          v-if="!i || c.pinned !== list[i - 1].pinned"
          class="px-2 pt-3 pb-2 opacity-55 font-medium text-xs"
        >
          {{ c.pinned ? 'Pinned' : 'Recent' }}
        </h3>
        <div
          class="group mb-1 px-2.5 py-2 flex gap-2 items-center rounded-lg hover:bg-neutral-500/10"
          :class="c.id === agent.chat.id ? 'bg-neutral-500/10' : ''"
        >
          <input
            v-if="editing === c.id"
            :ref="focus"
            class="w-full outline-primary-500 rounded-md px-1 py-1"
            v-model="title"
            maxlength="100"
            aria-label="Rename chat"
            @blur="rename(c)"
            @keydown.enter="rename(c)"
            @keydown.esc="editing = ''"
          />
          <template v-else>
            <button
              class="flex-1 min-w-0 text-left cursor-pointer"
              :title="c.title"
              @click="pick(c.id)"
            >
              <span class="truncate block font-medium">{{ c.title || c.draft || 'New chat' }}</span>
              <span
                class="text-[11px] opacity-60"
                :class="{
                  'text-primary-500 opacity-100':
                    state(c) === 'Review SQL' || state(c) === 'Working',
                }"
                >{{ state(c) }}</span
              >
            </button>
            <div class="hidden group-hover:flex group-focus-within:flex gap-1">
              <button
                :aria-label="c.pinned ? 'Unpin chat' : 'Pin chat'"
                class="action ti"
                :class="c.pinned ? 'ti-pinned-off' : 'ti-pin'"
                @click="pin(c)"
              />
              <button
                aria-label="Rename chat"
                class="action ti ti-pencil"
                @click="startRename(c)"
              />
              <button
                aria-label="Delete chat"
                class="action ti ti-trash"
                :disabled="c.messages[c.messages.length - 1]?.status === 'running'"
                @click="remove(c)"
              />
            </div>
          </template>
        </div>
      </template>
    </div>
    <button
      class="flex mx-3 gap-2 items-center px-2 py-4 border-t app-border text-xs opacity-70 cursor-pointer hover:opacity-100"
      @click="settingsSection = 'agent'"
    >
      <i class="ti ti-settings text-base" />Agent settings
    </button>
  </div>
</template>
<style scoped>
.history {
  background: color-mix(in srgb, var(--app-bg) 96%, gray);
}
.action {
  cursor: pointer;
  padding: 3px;
  opacity: 0.65;
}
.action:hover {
  opacity: 1;
}
.action:disabled {
  opacity: 0.25;
}
</style>
