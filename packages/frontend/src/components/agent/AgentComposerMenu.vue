<script setup lang="ts">
import { computed, ref, shallowRef, nextTick, watch, useId } from 'vue'
import { useAgentStore } from '@/stores/agent-store'
import { agentPrefs } from '@/services/agent-settings'
import { bindWorkspace } from '@/services/agent-workspace'
import {
  activeReferences,
  commands,
  completionAt,
  insertAt,
  reference,
  suggestions,
  type Completion,
  type Token,
} from '@/services/agent-completion'
import { maxPrompt } from '../../../../types/agent.mts'
import { labelFor } from '@/services/agent-context'

const props = defineProps<{ input?: HTMLTextAreaElement }>()
const agent = useAgentStore()
const id = useId()
const token = shallowRef<Token>()
const list = ref<HTMLElement>()
const index = ref(0)
const busy = ref(false)
const warning = ref('')
const items = shallowRef<Completion[]>([])
const menu = computed(() => {
  const t = token.value
  if (!t) return []
  const choices =
    t.prefix === '/'
      ? commands.filter(
          (c) =>
            (c.label !== '/dashboard' || (agent.chat.workspace && agentPrefs.value.interfaces)) &&
            (c.label !== '/workflow' || (agent.chat.workspace && agentPrefs.value.workflows)),
        )
      : agent.chat.workspace
        ? items.value
        : agent.attachments.map((a) => ({
            label: labelFor(a),
            hint: 'Attached',
            icon: 'paperclip',
            insert: '@' + (a.kind === 'schema' ? JSON.stringify(a.table) : a.kind),
          }))
  return suggestions(choices, t.query)
})
function close() {
  token.value = undefined
}
watch(() => [agent.chat.id, agent.chat.workspace], close)
watch(
  () => token.value?.query,
  () => {
    if (list.value) list.value.scrollTop = 0
  },
)
watch(
  () => agent.draft,
  (text) => {
    const refs = agent.chat.references
    if (refs?.length) agent.chat.references = activeReferences(text, refs)
  },
)
function sync() {
  const el = props.input
  if (!el || el.selectionStart !== el.selectionEnd) return close()
  const t = completionAt(el.value, el.selectionStart)
  if (token.value?.query !== t?.query || token.value?.prefix !== t?.prefix) index.value = 0
  token.value = t
}
async function trigger(prefix: '@' | '/') {
  const el = props.input
  if (!el) return
  const before = el.value.slice(0, el.selectionStart)
  const start = before + (before && !/\s$/.test(before) ? ' ' : '') + prefix
  agent.draft = start + el.value.slice(el.selectionEnd)
  await nextTick()
  el.focus()
  el.setSelectionRange(start.length, start.length)
  sync()
}
async function choose(item: Completion) {
  const t = token.value
  if (!t) return
  const { draft, caret } = insertAt(agent.draft, t, item.insert)
  if (draft.length > maxPrompt) {
    warning.value = 'Message is too long.'
    return
  }
  if (item.ref) {
    const keep = activeReferences(draft, agent.chat.references).filter(
      (r) => r.mention !== item.insert,
    )
    agent.chat.references = [...keep, item.ref]
    if (
      item.ref.sourceId &&
      !agent.attachments.length &&
      agent.sources.some((s) => s.id === item.ref?.sourceId)
    )
      agent.sourceId = item.ref.sourceId
  }
  agent.draft = draft
  close()
  await nextTick()
  props.input?.focus()
  props.input?.setSelectionRange(caret, caret)
}
function key(event: KeyboardEvent) {
  if (!token.value || event.isComposing || event.shiftKey) return false
  const count = menu.value.length
  if (event.key === 'Escape') close()
  else if (count && (event.key === 'Enter' || event.key === 'Tab'))
    void choose(menu.value[index.value] ?? menu.value[0])
  else if (count && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
    index.value = (index.value + (event.key === 'ArrowDown' ? 1 : -1) + count) % count
    list.value?.children[index.value]?.scrollIntoView({ block: 'nearest' })
  } else if (busy.value && event.key === 'Enter') {
    event.preventDefault()
    return true
  } else return false
  event.preventDefault()
  event.stopPropagation()
  return true
}
function move(event: KeyboardEvent) {
  if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) sync()
}
watch(menu, () => {
  if (index.value >= menu.value.length) index.value = 0
})
type Catalog = {
  sources: { sourceId: string; name: string; type: string; tables: boolean; savedSql: boolean }[]
  workflows: { workflowId: string; name: string }[]
  interfaces: { id: string; name: string }[]
  tabs: {
    tabId: string
    sourceId: string
    type: string
    name: string
    results?: { result: string; title: string }[]
  }[]
  editors: boolean
}
watch(
  () => token.value?.prefix === '@' && agent.chat.workspace,
  async (open, _, cleanup) => {
    items.value = []
    busy.value = false
    warning.value = ''
    if (!open) return
    const ctrl = new AbortController()
    cleanup(() => ctrl.abort())
    const { signal } = ctrl
    busy.value = true
    await new Promise((resolve) => setTimeout(resolve, 110))
    if (signal.aborted) return
    const call = bindWorkspace(signal, 'suggest', async () => false, { completion: true })
    const read = (name: string, args: Record<string, string> = {}) =>
      call({ type: 'workspace', callId: 'completion', name, args })
    try {
      const catalog = (await read('list_workspace')) as Catalog
      if (signal.aborted) return
      const sources = catalog.sources.sort(
        (a, b) => Number(b.sourceId === agent.sourceId) - Number(a.sourceId === agent.sourceId),
      )
      const options: Completion[] = sources.map((s) =>
        reference(s.name, s.type, 'database', { kind: 'database', sourceId: s.sourceId }),
      )
      for (const flow of catalog.workflows)
        options.push(
          reference(flow.name, 'Workflow', 'automation', {
            kind: 'workflow',
            workflowId: flow.workflowId,
          }),
        )
      for (const ui of catalog.interfaces)
        options.push(
          reference(ui.name, 'Interface', 'layout-dashboard', {
            kind: 'interface',
            interfaceId: ui.id,
          }),
        )
      for (const t of catalog.tabs) {
        if (t.type !== 'database.sql.query' || !t.tabId) continue
        const source = sources.find((s) => s.sourceId === t.sourceId)?.name
        const meta = { sourceId: t.sourceId, tabId: t.tabId }
        if (catalog.editors)
          options.push(
            reference(
              t.name,
              'SQL editor · ' + source,
              'file-type-sql',
              { kind: 'editor', ...meta },
              source,
            ),
          )
        for (const r of t.results ?? [])
          options.push(
            reference(
              r.title,
              t.name + ' · ' + source,
              'table-row',
              { kind: 'result', result: r.result, ...meta },
              t.name,
            ),
          )
      }
      items.value = [...options]
      const queue = sources.slice()
      async function load() {
        while (!signal.aborted && queue.length) {
          const s = queue.shift()!
          const { sourceId } = s
          if (s.tables) {
            try {
              const data = (await read('list_tables', { sourceId, search: '' })) as {
                tables: string[]
                total: number
              }
              if (signal.aborted) return
              for (const table of data.tables)
                options.push(
                  reference(
                    table,
                    'Table · ' + s.name,
                    'table',
                    { kind: 'table', table, sourceId },
                    s.name,
                  ),
                )
            } catch {
              if (!signal.aborted) warning.value = 'Some tables could not be loaded.'
            }
          }
          if (!signal.aborted && s.tables) items.value = [...options]
          if (s.savedSql && !signal.aborted) {
            try {
              const entries = (await read('list_saved_sql', { sourceId })) as {
                kind: 'script' | 'view'
                name: string
                id: string
              }[]
              if (signal.aborted) return
              for (const e of entries)
                options.push(
                  reference(
                    e.name,
                    e.kind + ' · ' + s.name,
                    'file-type-sql',
                    { kind: e.kind, entryId: e.id, sourceId },
                    s.name,
                  ),
                )
            } catch {
              if (!signal.aborted) warning.value = 'Some saved queries are unavailable.'
            }
          }
          if (!signal.aborted && s.savedSql) items.value = [...options]
        }
      }
      await Promise.all([load(), load(), load()])
    } catch {
      if (!signal.aborted) warning.value = 'Workspace suggestions unavailable.'
    } finally {
      if (!signal.aborted) busy.value = false
    }
  },
)
const listId = computed(() => (menu.value.length ? id : undefined))
const activeId = computed(() => (listId.value ? id + '-' + index.value : undefined))
defineExpose({ key, sync, trigger, close, move, listId, activeId })
</script>
<template>
  <div
    v-if="token"
    class="completion absolute z-30 left-0 bottom-full w-full mb-1.5 rounded-xl border app-border app-bg shadow-xl p-1.5"
  >
    <div class="flex items-center px-2 py-1 text-[11px] opacity-65">
      {{
        token.prefix === '/'
          ? 'Commands'
          : agent.chat.workspace
            ? 'Mention workspace item'
            : 'Mention attachment'
      }}
      <i v-if="busy" class="ti ti-loader-2 animate-spin ml-2" />
      <span class="ml-auto">↑ ↓ &nbsp; ↵ &nbsp; Esc</span>
    </div>
    <div
      v-if="menu.length"
      ref="list"
      :id="id"
      class="max-h-[min(31vh,17rem)] overflow-auto"
      role="listbox"
      aria-label="Suggestions"
    >
      <button
        v-for="(item, i) in menu"
        :key="i"
        :id="id + '-' + i"
        :aria-selected="i === index"
        role="option"
        type="button"
        tabindex="-1"
        class="flex gap-2 rounded-lg text-left items-center w-full px-2 py-2 text-xs cursor-pointer"
        :class="i === index ? 'bg-primary-500/10 text-primary-500' : 'hover:bg-neutral-500/10'"
        @mousedown.prevent
        @mousemove="index = i"
        @click="choose(item)"
      >
        <i class="ti text-base" :class="'ti-' + item.icon" /><span class="truncate font-medium">{{
          item.label
        }}</span>
        <span class="ml-auto text-[11px] opacity-65 truncate max-w-[55%]">{{ item.hint }}</span>
      </button>
    </div>
    <p v-else-if="!busy" class="p-2 text-xs opacity-70">
      {{
        token.prefix === '@' && !agent.chat.workspace
          ? 'Attach data or enable Workspace to mention tables.'
          : 'No matches'
      }}
    </p>
    <p v-if="warning" class="p-2 text-[11px] opacity-65">{{ warning }}</p>
  </div>
</template>
<style scoped>
.completion {
  max-width: 28rem;
}
</style>
