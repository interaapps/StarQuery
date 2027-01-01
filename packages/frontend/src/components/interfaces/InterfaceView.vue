<script setup lang="ts">
import { computed, ref, watch, provide, onMounted, onBeforeUnmount } from 'vue'
import { useConfirm } from 'primevue/useconfirm'
import Dialog from 'primevue/dialog'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useAuthStore } from '@/stores/auth-store'
import { useTabsStore } from '@/stores/tabs-store'
import type { InterfaceTab } from '@/types/tabs'
import type { ProjectUserAccessRecord } from '@/types/workspace'
import { getErrorMessage } from '@/services/error-message'
import { createRuntime, runtimeKey } from './runtime'
import { useAgentStore } from '@/stores/agent-store'
import { agentPrefs } from '@/services/agent-settings'
import { interfaceEditors, useInterfaceChanges, canCreateInterface } from './navigation'
import { library, make, uid, type Entry, type Layout, type Widget, type Grant } from './model'
import CanvasGrid from './CanvasGrid.vue'
import InterfaceWizard from './InterfaceWizard.vue'
import Inspector from './WidgetInspector.vue'
import './interface.css'
const props = defineProps<{ tabId: string; data: InterfaceTab }>()
const agent = useAgentStore()
const agentSaving = ref(false)
const ws = useWorkspaceStore(),
  auth = useAuthStore(),
  tabs = useTabsStore(),
  changes = useInterfaceChanges(),
  confirm = useConfirm()
const entry = ref<Entry>(),
  layout = ref<Layout>({ name: '', pages: [] })
const pageId = ref(''),
  selected = ref(''),
  design = ref(false),
  preview = ref(false),
  wide = ref(false),
  palette = ref(true)
const page = computed(
  () => layout.value.pages.find((p) => p.id === pageId.value) ?? layout.value.pages[0],
)
const rt = createRuntime(props.data, page, entry, design)
provide(runtimeKey, rt)
const item = computed(() => rt.widget(selected.value))
const editing = computed(() => entry.value?.editing ?? true)
const owner = computed(() => !entry.value || entry.value.role === 'owner')
const loading = ref(!!props.data.entryId),
  error = ref(''),
  saving = ref(false)
const prior = ref<string[]>([]),
  future = ref<string[]>([]),
  baseline = ref(''),
  documentText = computed(() => JSON.stringify(layout.value))
const dirty = computed(() => !!page.value && baseline.value !== documentText.value)
const tabIndex = () => tabs.tabs.findIndex((t) => t.id === props.tabId)
function updateTab() {
  const index = tabIndex()
  if (index >= 0)
    tabs.updateTab(index, {
      name: layout.value.name || 'New interface',
      dirty: dirty.value,
      data: { ...props.data, entryId: entry.value?.id },
    })
}
watch([dirty, () => layout.value.name], () => {
  if (page.value) updateTab()
})
let replaced = '',
  lastChange = 0
watch(documentText, (next, old) => {
  if (next === replaced || !page.value) {
    replaced = ''
    return
  }
  replaced = ''
  if (
    !prior.value.length ||
    Date.now() - lastChange > 400 ||
    next.length - old.length > 25 ||
    old.length - next.length > 25
  )
    prior.value = [...prior.value.slice(-49), old]
  lastChange = Date.now()
  future.value = []
})
function replace(value: Layout) {
  layout.value = JSON.parse(JSON.stringify(value))
  replaced = documentText.value
  if (!layout.value.pages.some((p) => p.id === pageId.value)) pageId.value = page.value.id
  selected.value = ''
  lastChange = 0
}
function undo(redo = false) {
  const from = redo ? future : prior,
    to = redo ? prior : future
  const next = from.value.pop()
  if (next) {
    to.value.push(documentText.value)
    replace(JSON.parse(next))
  }
}
function create(value: Layout) {
  replace(value)
  design.value = true
  selected.value = page.value.widgets[0]?.id ?? ''
}
async function load() {
  error.value = ''
  loading.value = true
  try {
    const { data } = await rt.client.get<Entry>(rt.path + '/' + props.data.entryId)
    entry.value = data
    replace(data.layout)
    baseline.value = documentText.value
    prior.value = []
    future.value = []
  } catch (e) {
    error.value = getErrorMessage(e, 'Could not open interface.')
  } finally {
    loading.value = false
  }
}
function setDesign(enabled: boolean) {
  design.value = enabled
  preview.value = !enabled
  wide.value = false
}
function createWithAgent(table: string) {
  if (page.value || agent.loading) return
  tabs.closeTabsMatching((t) => t.id === props.tabId)
  agent.askInterface(undefined, table)
}
function askAgent() {
  wide.value = false
  agent.askInterface(entry.value?.id ?? props.tabId, layout.value.name)
}
function selectPage(id: string) {
  if (!layout.value.pages.some((p) => p.id === id)) return
  pageId.value = id
  selected.value = ''
}
function addPage() {
  const id = uid()
  layout.value.pages.push({ id, name: 'Page ' + (layout.value.pages.length + 1), widgets: [] })
  selectPage(id)
}
function removePage() {
  const p = page.value
  confirm.require({
    header: 'Delete page?',
    message: p.name,
    acceptLabel: 'Delete',
    rejectLabel: 'Cancel',
    accept: () => {
      layout.value.pages = layout.value.pages.filter((x) => x.id !== p.id)
      selectPage(page.value.id)
    },
  })
}
function add(w: Widget) {
  page.value.widgets.push(w)
  selected.value = w.id
}
function duplicate(w: Widget) {
  const copy = JSON.parse(JSON.stringify(w)) as Widget
  copy.title += ' copy'
  copy.id = uid()
  add(copy)
  if (w.kind === 'group') {
    const children = page.value.widgets.filter((c) => c.parent === w.id)
    const ids = new Map(children.map((c) => [c.id, uid()]))
    for (const child of children)
      page.value.widgets.push({
        ...JSON.parse(JSON.stringify(child)),
        id: ids.get(child.id)!,
        parent: copy.id,
        link: ids.get(child.link) ?? child.link,
        target: ids.get(child.target) ?? child.target,
      })
  }
}
function remove(w: Widget) {
  page.value.widgets = page.value.widgets.filter((x) => x.id !== w.id)
  for (const x of page.value.widgets) {
    if (x.parent === w.id) x.parent = ''
    if (x.link === w.id) x.link = ''
    if (x.target === w.id) x.target = ''
  }
  selected.value = ''
}
const sharing = ref(false),
  users = ref<ProjectUserAccessRecord[]>([]),
  access = ref<Record<string, Grant>>({})
async function publishDialog() {
  access.value = { ...entry.value?.access }
  sharing.value = true
  if (auth.status.enabled) {
    try {
      users.value = (await ws.listProjectUsers(props.data.projectId)).filter(
        (u) =>
          u.id !== auth.currentUser?.id && (u.workspaceAccess !== 'none' || !!access.value[u.id]),
      )
    } catch (e) {
      rt.notify(e)
    }
  }
}
function describeTarget(button: Widget) {
  const target = layout.value.pages.flatMap((p) => p.widgets).find((t) => t.id === button.target)
  if (!target || target.mode !== 'table' || target.kind !== 'table') return 'Missing table'
  return (rt.source(target)?.name || 'Unavailable datasource') + ' / ' + target.table
}
function grant(id: string, event: Event) {
  const role = (event.target as HTMLSelectElement).value as Grant
  if (role) access.value[id] = role
  else delete access.value[id]
}
async function save(publish = false, copy = false) {
  if (!editing.value || !rt.active.value || saving.value) return
  const previous = copy ? undefined : entry.value
  const body = {
    layout: JSON.parse(documentText.value),
    revision: previous?.revision,
    publish,
    access: publish ? access.value : undefined,
  }
  if (!body.layout.name.trim() || layout.value.pages.some((p) => !p.name.trim()))
    return rt.notify(new Error('Enter interface and page names.'))
  saving.value = true
  try {
    const { data } = previous
      ? await rt.client.put<Entry>(rt.path + '/' + previous.id, body)
      : await rt.client.post<Entry>(rt.path, body)
    entry.value = data
    baseline.value = JSON.stringify(body.layout)
    updateTab()
    changes.emit()
    sharing.value = false
    rt.success(publish ? 'Interface published' : copy ? 'Saved a private copy' : 'Draft saved')
    if (publish) {
      design.value = false
      preview.value = false
    }
  } catch (e) {
    rt.notify(e)
  } finally {
    saving.value = false
  }
}
function destroy() {
  const old = entry.value!
  confirm.require({
    header: 'Delete interface?',
    message:
      'Delete “' +
      old.name +
      '” including its published versions? Datasource records are unaffected.',
    acceptLabel: 'Delete',
    rejectLabel: 'Cancel',
    accept: async () => {
      try {
        await rt.client.delete(rt.path + '/' + old.id, { data: { revision: old.revision } })
        tabs.closeTabsMatching(
          (t) =>
            t.type === 'interface' &&
            'entryId' in t.data &&
            t.data.entryId === old.id &&
            t.data.serverUrl === props.data.serverUrl,
        )
        changes.emit()
      } catch (e) {
        rt.notify(e)
      }
    },
  })
}
function restore(event: Event) {
  const select = event.target as HTMLSelectElement
  if (!select.value) return
  const snapshot = entry.value?.history?.[Number(select.value)]
  if (snapshot) {
    prior.value.push(documentText.value)
    future.value = []
    replace(snapshot.layout)
  }
  select.value = ''
}
function beforeUnload(event: BeforeUnloadEvent) {
  if (!dirty.value) return
  event.preventDefault()
  event.returnValue = true
}
function key(event: KeyboardEvent) {
  if (tabs.tabs[tabs.currentTab]?.id !== props.tabId) return
  if (event.target instanceof Element && event.target.closest('[role="dialog"]')) return
  if (event.key === 'Escape') wide.value = false
  if ((event.ctrlKey || event.metaKey) && event.key === 's' && design.value) {
    event.preventDefault()
    void save()
  }
}
onMounted(() => {
  interfaceEditors.set(props.tabId, {
    snapshot: () => {
      if (
        !rt.active.value ||
        !page.value ||
        loading.value ||
        saving.value ||
        sharing.value ||
        rt.busy.value
      )
        return
      return {
        text: documentText.value,
        revision: entry.value?.revision,
        edit: editing.value,
        dirty: dirty.value,
        pageId: pageId.value,
        widgetId: selected.value,
      }
    },
    saving: (active) => {
      saving.value = active
      agentSaving.value = active
    },
    apply: (data) => {
      prior.value = [...prior.value.slice(-49), documentText.value]
      future.value = []
      entry.value = data
      replace(data.layout)
      baseline.value = documentText.value
      setDesign(true)
      updateTab()
    },
  })
  if (props.data.entryId) void load()
  window.addEventListener('keydown', key)
  window.addEventListener('beforeunload', beforeUnload)
})
onBeforeUnmount(() => {
  interfaceEditors.delete(props.tabId)
  window.removeEventListener('keydown', key)
  window.removeEventListener('beforeunload', beforeUnload)
})
</script>
<template>
  <div class="if-ui if-root" :class="{ wide }" :inert="agentSaving">
    <div v-if="!rt.active.value" class="if-placeholder">
      Return to this interface’s project to continue.
    </div>
    <div v-else-if="loading" class="if-placeholder">Loading interface…</div>
    <div v-else-if="error" class="if-placeholder">
      {{ error }}<button class="if-btn" @click="load">Retry</button>
    </div>
    <InterfaceWizard
      v-else-if="!page"
      :seed="data.seed"
      @create="create"
      @agent="createWithAgent"
    />
    <template v-else>
      <header class="if-toolbar">
        <button v-if="design" class="if-icon" title="Toggle components" @click="palette = !palette">
          <i class="ti ti-layout-sidebar" />
        </button>
        <input
          v-if="design"
          v-model="layout.name"
          class="if-name"
          aria-label="Interface name"
          maxlength="120"
        />
        <strong v-else class="truncate mr-auto">{{ layout.name }}</strong>
        <span v-if="editing" class="if-badge">{{
          dirty
            ? 'Unsaved'
            : preview
              ? 'Preview'
              : entry?.published
                ? 'Draft · published version available'
                : 'Draft'
        }}</span>
        <button
          v-if="editing && agent.available && agentPrefs.interfaces"
          class="if-icon"
          title="Edit with agent"
          aria-label="Edit with agent"
          :disabled="saving || agent.loading"
          @click="askAgent"
        >
          <i class="ti ti-sparkles" />
        </button>
        <template v-if="design">
          <button class="if-icon" title="Undo" :disabled="!prior.length" @click="undo()">
            <i class="ti ti-arrow-back-up" />
          </button>
          <button class="if-icon" title="Redo" :disabled="!future.length" @click="undo(true)">
            <i class="ti ti-arrow-forward-up" />
          </button>
          <button class="if-btn" @click="setDesign(false)">
            <i class="ti ti-player-play" />Preview
          </button>
          <button class="if-btn" :disabled="saving || !dirty" @click="save()">Save draft</button>
          <button
            v-if="owner && canCreateInterface()"
            class="if-btn if-primary"
            :disabled="saving"
            @click="publishDialog"
          >
            Publish
          </button>
        </template>
        <template v-else>
          <button title="Refresh data" class="if-icon" @click="rt.reload">
            <i class="ti ti-refresh" />
          </button>
          <button
            class="if-icon"
            :title="wide ? 'Exit app mode' : 'App mode'"
            @click="wide = !wide"
          >
            <i class="ti" :class="wide ? 'ti-minimize' : 'ti-maximize'" />
          </button>
          <button v-if="editing" class="if-btn" @click="setDesign(true)">
            <i class="ti ti-pencil" />Edit
          </button>
        </template>
      </header>
      <nav class="if-pages">
        <button
          v-for="p in layout.pages"
          :key="p.id"
          :class="{ current: p.id === page.id }"
          @click="selectPage(p.id)"
        >
          {{ p.name }}
        </button>
        <button v-if="design" title="Add page" @click="addPage"><i class="ti ti-plus" /></button>
      </nav>
      <div class="if-work">
        <aside v-if="design && palette" class="if-palette">
          <h4>Components</h4>
          <button
            v-for="([label, icon], kind) in library"
            :key="kind"
            draggable="true"
            @dragstart="$event.dataTransfer?.setData('application/x-starquery-widget', kind)"
            @click="add(make(kind))"
          >
            <i class="ti" :class="'ti-' + icon" />{{ label }}
          </button>
        </aside>
        <main class="if-canvas" @click="selected = ''">
          <CanvasGrid
            :key="page.id"
            parent=""
            :selected="selected"
            @select="selected = $event"
            @navigate="selectPage"
            @duplicate="duplicate"
            @remove="remove"
          />
        </main>
        <aside v-if="design" class="if-inspector">
          <div class="flex items-center justify-between mb-3">
            <h4>{{ item ? library[item.kind][0] : 'Page settings' }}</h4>
            <button class="if-icon" v-if="item" title="Page settings" @click="selected = ''">
              <i class="ti ti-x" />
            </button>
          </div>
          <Inspector v-if="item" :key="item.id" :item="item" :layout="layout" @add="add" />
          <div v-else class="if-fields">
            <label>Page name<input v-model="page.name" maxlength="120" /></label>
            <button v-if="layout.pages.length > 1" class="if-btn if-danger" @click="removePage">
              Remove page
            </button>
            <h4>Interface</h4>
            <select v-if="entry?.history?.length" @change="restore">
              <option value="">Restore published version…</option>
              <option v-for="(h, i) in entry.history" :key="h.at" :value="i">
                {{ new Date(h.at).toLocaleString() }}
              </option>
            </select>
            <button
              v-if="entry && canCreateInterface()"
              class="if-btn"
              :disabled="saving"
              @click="save(false, true)"
            >
              Save as private copy
            </button>
            <button
              v-if="entry && owner"
              class="if-btn if-danger"
              :disabled="saving"
              @click="destroy"
            >
              Delete interface
            </button>
            <small
              >Select a component to configure it. Preview uses live data, including writes.</small
            >
          </div>
        </aside>
      </div>
    </template>
    <Dialog
      v-model:visible="sharing"
      modal
      header="Publish interface"
      class="w-[32rem] max-w-[94vw]"
    >
      <div class="if-ui if-fields">
        <p>
          Save a version of {{ layout.name }}. Published layouts include SQL and configuration. Do
          not include secrets.
        </p>
        <template v-if="auth.status.enabled">
          <p>
            Viewers see the latest publication. Editors can change drafts. Operators can run
            published “Set column value” actions on any row of the target table with read access.
            Other writes require datasource write access.
          </p>
          <div v-for="u in users" :key="u.id" class="if-pair items-center">
            <span class="truncate" :title="u.email">{{ u.name }} · {{ u.email }}</span>
            <select :value="access[u.id] || ''" @change="grant(u.id, $event)">
              <option value="">No access</option>
              <option value="viewer">Viewer</option>
              <option value="operator">Operator</option>
              <option value="editor">Editor</option>
            </select>
          </div>
        </template>
        <div
          v-for="b in layout.pages
            .flatMap((p) => p.widgets)
            .filter((w) => w.kind === 'button' && w.action === 'set')"
          :key="b.id"
          class="border app-border p-2 rounded-md"
        >
          {{ b.title }} · {{ describeTarget(b) }} · {{ b.field }} → {{ b.value }}
        </div>
        <button class="if-btn if-primary" :disabled="saving" @click="save(true)">
          Publish version
        </button>
      </div>
    </Dialog>
  </div>
</template>
