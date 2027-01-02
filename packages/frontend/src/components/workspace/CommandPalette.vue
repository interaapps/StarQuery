<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import HttpMethod from '@/datasources/http/HttpMethod.vue'
import { resourceEndpoint } from '@/datasources/http/groups'
import { endpointGroup } from '../../../../types/http.mts'
import { useMobileLayout } from '@/composables/useMobileLayout'
import Dialog from 'primevue/dialog'
import { useTabsStore } from '@/stores/tabs-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useAgentStore } from '@/stores/agent-store'
import {
  zen,
  linkDialog,
  canAccess,
  openSource,
  openTable,
  sourceContext,
} from '@/services/workspace-actions'
import {
  isSqlDataSource,
  supportsTableBrowser,
  supportsResourceBrowser,
} from '@/datasources/registry'
import { createBackendClient } from '@/services/backend-api'
import type { DataSourceResourceItem } from '@/types/datasources'
import type { DataSourceRecord } from '@/types/workspace'
import { loadDataSourceResources } from '@/datasources/shared-resource/browser'

type Command = { name: string; detail: string; icon?: string; method?: string; run: () => void }
const visible = defineModel<boolean>({ required: true })
const tabs = useTabsStore()
const { mobile } = useMobileLayout()
const agent = useAgentStore()
const workspace = useWorkspaceStore()
const search = ref('')
const input = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const selected = ref(0)
const resources = ref<Command[]>([])
const loading = ref(false)
const failed = ref<string[]>([])
const sources = computed(() => workspace.dataSources.filter((s) => canAccess(s)))
const commands = computed(() => {
  const items: Command[] = tabs.tabs.map((tab, i) => ({
    name: tab.name,
    detail: 'Tab · ' + tab.data.sourceName,
    icon: 'browser',
    run: () => tabs.focusPane(i),
  }))
  if (!mobile.value)
    items.push({
      name: zen.value ? 'Exit Zen mode' : 'Zen mode',
      icon: zen.value ? 'layout-sidebar-left-expand' : 'layout-sidebar-left-collapse',
      detail: 'Toggle sidebar · Ctrl/⌘ Shift J',
      run: () => (zen.value = !zen.value),
    })
  items.push({
    name: 'StarQuery links',
    icon: 'link',
    detail: 'Copy or open link',
    run: () => (linkDialog.value = true),
  })
  if (agent.available) {
    items.push(
      { name: 'Ask agent', detail: 'Chat · Sidebar', icon: 'sparkles', run: () => agent.show() },
      {
        name: 'Open agent tab',
        detail: 'Chat · Full width',
        icon: 'message',
        run: () => agent.show(true),
      },
    )
  }
  if (tabs.closed.length)
    items.push({
      name: 'Reopen closed tab',
      detail: tabs.closed[0].tab.name,
      icon: 'history',
      run: () => tabs.restore(),
    })
  if (tabs.tabs.length)
    items.push({
      name: tabs.tabs[tabs.currentTab]?.pinned ? 'Unpin tab' : 'Pin tab',
      detail: 'Workspace',
      icon: 'pin',
      run: () => tabs.pin(tabs.currentTab),
    })
  if (!mobile.value && tabs.tabs.length > 1)
    items.push({
      name: tabs.partner ? 'Close split view' : 'Split view',
      icon: 'layout-columns',
      detail: 'Workspace',
      run: () => tabs.toggleSplit(),
    })
  for (const s of sources.value) {
    if (isSqlDataSource(s.type, workspace.serverInfo)) {
      if (canAccess(s, true))
        items.push({
          name: 'Run SQL',
          detail: s.name,
          icon: 'terminal-2',
          run: () => openSource(s, 'query'),
        })
      if (supportsTableBrowser(s.type, workspace.serverInfo))
        items.push({
          name: 'Schema explorer',
          detail: s.name,
          icon: 'schema',
          run: () => openSource(s, 'schema'),
        })
    } else if (supportsResourceBrowser(s.type, workspace.serverInfo)) {
      items.push({
        name: s.name,
        detail: s.type,
        icon: 'folder-open',
        run: () => openSource(s, 'browse'),
      })
    }
  }
  const terms = search.value.toLowerCase().trim().split(/\s+/)
  return items
    .concat(resources.value)
    .filter((c) => {
      const text = [c.method, c.name, c.detail].join(' ').toLowerCase()
      return terms.every((term) => text.includes(term))
    })
    .slice(0, 100)
})
watch([visible, sources], async ([show, available], _, cleanup) => {
  if (!show) {
    selected.value = 0
    search.value = ''
  }
  resources.value = []
  failed.value = []
  if (!show) return
  const controller = new AbortController()
  cleanup(() => controller.abort())
  loading.value = true
  const queue = available.filter(
    (s) =>
      supportsTableBrowser(s.type, workspace.serverInfo) ||
      ['mongodb', 'elasticsearch', 'http'].includes(s.type),
  )
  async function load(s: DataSourceRecord) {
    const data = sourceContext(s)
    if (!data) return
    const client = createBackendClient(data.serverUrl)
    const sql = supportsTableBrowser(s.type, workspace.serverInfo)
    const entries: (DataSourceResourceItem | { name: string; path?: string })[] = sql
      ? (
          await client.get<{ name: string; path?: string }[]>(
            `/api/projects/${s.projectId}/sources/${s.id}/tables`,
            { signal: controller.signal },
          )
        ).data
      : (
          await loadDataSourceResources({
            client,
            projectId: s.projectId,
            sourceId: s.id,
            path: s.type === 'mongodb' ? String(s.config.database ?? '') : undefined,
            limit: 100,
          })
        ).items
    if (controller.signal.aborted) return
    resources.value = resources.value.concat(
      entries.map((entry) => {
        const run = () => (sql ? openTable(data, entry.name) : openSource(s, 'browse', entry.path))
        if (s.type === 'http' && 'kind' in entry) {
          const ep = resourceEndpoint(entry)
          return {
            name: ep.name,
            detail: s.name + ' · ' + endpointGroup(ep),
            method: ep.method,
            run,
          }
        }
        return { name: entry.name, detail: s.name, icon: sql ? 'table' : 'folder', run }
      }),
    )
  }
  async function worker() {
    while (queue.length && !controller.signal.aborted) {
      const s = queue.shift()!
      try {
        await load(s)
      } catch {
        if (!controller.signal.aborted) failed.value.push(s.name)
      }
    }
  }
  await Promise.all(Array.from({ length: 3 }, worker))
  if (!controller.signal.aborted) loading.value = false
})
watch(search, () => {
  selected.value = 0
  list.value?.scrollTo(0, 0)
})
function move(step: number) {
  const n = commands.value.length
  if (!n) return
  selected.value = (selected.value + step + n) % n
  nextTick(() => list.value?.children[selected.value]?.scrollIntoView({ block: 'nearest' }))
}
function run(item?: Command) {
  if (!item) return
  visible.value = false
  item.run()
}
</script>
<template>
  <Dialog
    v-model:visible="visible"
    modal
    dismissable-mask
    :show-header="false"
    aria-label="Command palette"
    class="w-[36rem] max-w-[94vw]"
    :pt="{ content: 'p-0' }"
    @show="input?.focus()"
  >
    <div class="flex items-center px-4 gap-3 border-b app-border">
      <i class="ti ti-search opacity-60" />
      <input
        ref="input"
        v-model="search"
        autofocus
        role="combobox"
        aria-controls="command-list"
        aria-expanded="true"
        :aria-activedescendant="'command-' + selected"
        aria-label="Search commands"
        :placeholder="mobile ? 'Search…' : 'Search tabs, tables and actions…'"
        class="min-w-0 flex-1 outline-none text-sm py-4"
        @keydown.down.prevent="move(1)"
        @keydown.up.prevent="move(-1)"
        @keydown.enter.prevent="run(commands[selected])"
      />
      <i v-if="loading" class="ti ti-loader-2 animate-spin opacity-50" />
      <button
        v-if="mobile"
        aria-label="Close search"
        class="ti ti-x size-10"
        @click="visible = false"
      />
      <kbd v-else class="text-xs opacity-50">Esc</kbd>
    </div>
    <div id="command-list" ref="list" role="listbox" class="p-1.5 max-h-[50vh] overflow-auto">
      <button
        v-for="(item, i) in commands"
        :key="i"
        :id="'command-' + i"
        role="option"
        :aria-selected="selected === i"
        class="flex items-center px-3 py-2 gap-3 text-sm w-full rounded-md text-left"
        :class="selected === i ? 'bg-primary-500/10 text-primary-700 dark:text-primary-300' : ''"
        @mousemove="selected = i"
        @click="run(item)"
      >
        <HttpMethod v-if="item.method" :method="item.method" />
        <i v-else :class="'ti ti-' + item.icon" /><span class="truncate flex-1">{{
          item.name
        }}</span
        ><span class="text-xs opacity-60 truncate max-w-[45%]">{{ item.detail }}</span>
      </button>
      <p v-if="!commands.length" class="text-sm opacity-60 p-4">
        {{ loading ? 'Searching…' : 'No matching tabs or actions' }}
      </p>
    </div>
    <div
      v-if="!mobile || failed.length"
      class="flex gap-4 text-xs opacity-60 border-t app-border px-4 py-2.5"
    >
      <template v-if="!mobile"> <span>↑ ↓ Navigate</span><span>↵ Open</span> </template>
      <span v-if="failed.length" class="ml-auto truncate" :title="failed.join(', ')"
        >{{ failed.length }} unavailable</span
      >
    </div>
  </Dialog>
</template>
