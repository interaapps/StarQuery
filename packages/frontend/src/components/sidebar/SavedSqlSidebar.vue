<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import Button from 'primevue/button'
import { useToast } from 'primevue/usetoast'
import {
  savedSqlApi,
  savedSqlGroups,
  useSavedSqlChanged,
  useViewAction,
  sameSource,
} from '@/datasources/shared-sql/saved-sql'
import { getErrorMessage } from '@/services/error-message'
import { sourceContext } from '@/services/workspace-actions'
import { useTabsStore } from '@/stores/tabs-store'
import { useAuthStore } from '@/stores/auth-store'
import type { SavedSql } from '@/types/sql'
import { isSqlQueryTab } from '@/types/tabs'
import type { DataSourceRecord } from '@/types/workspace'

const props = defineProps<{ source: DataSourceRecord }>()
const emit = defineEmits<{ create: [kind: SavedSql['kind']] }>()
const tabs = useTabsStore()
const auth = useAuthStore()
const toast = useToast()
const context = computed(() => sourceContext(props.source))
const entries = ref<Omit<SavedSql, 'query'>[]>([])
const groups = computed(() =>
  savedSqlGroups
    .map((group) => ({
      ...group,
      entries: entries.value.filter((entry) => entry.kind === group.kind),
    }))
    .filter((group) => group.entries.length > 0),
)
const expanded = ref({ view: true, script: true })
const version = ref(0)
const failed = ref(false)
const opening = ref<string>()
let pending: AbortController | undefined

const viewAction = useViewAction()
useSavedSqlChanged().on((data) => {
  if (context.value && sameSource(data, context.value)) version.value++
})

watch(
  [context, () => auth.currentUser?.id],
  (_, __, cleanup) => {
    entries.value = []
    cleanup(() => pending?.abort())
  },
  { immediate: true },
)
watch(
  [context, () => auth.currentUser?.id, version],
  async ([data], _, cleanup) => {
    if (!data) return
    const controller = new AbortController()
    cleanup(() => controller.abort())
    failed.value = false
    try {
      const list = await savedSqlApi(data).list(controller.signal)
      if (!controller.signal.aborted) entries.value = list
    } catch {
      if (!controller.signal.aborted) failed.value = true
    }
  },
  { immediate: true },
)

async function open(entry: Omit<SavedSql, 'query'>, runView = false) {
  const { id, kind } = entry
  const data = context.value
  if (!data) return
  pending?.abort()
  const controller = new AbortController()
  pending = controller
  opening.value = id
  try {
    const existing = tabs.tabs.findIndex(
      (tab) => isSqlQueryTab(tab) && sameSource(data, tab.data) && tab.data.savedSql?.id === id,
    )
    if (existing >= 0) {
      tabs.focusPane(existing)
      const tabId = tabs.tabs[existing]?.id
      if (tabId && kind === 'view') viewAction.emit({ tabId, run: runView })
      return
    }
    const savedSql = await savedSqlApi(data).get(id, controller.signal)
    if (controller.signal.aborted) return
    const tabId = tabs.createTransientTabId('database.sql.query')
    tabs.openNewTab({
      id: tabId,
      name: savedSql.name,
      type: 'database.sql.query',
      data: {
        ...data,
        savedSql,
        initialQuery: savedSql.query,
      },
    })
    if (runView && savedSql.kind === 'view') {
      await nextTick()
      if (!controller.signal.aborted) viewAction.emit({ tabId, run: true })
    }
  } catch (error) {
    if (controller.signal.aborted) return
    version.value++
    toast.add({
      severity: 'error',
      summary: 'Could not open SQL',
      detail: getErrorMessage(error, 'Try again.'),
      life: 3500,
    })
  } finally {
    if (pending === controller) opening.value = undefined
  }
}
</script>

<template>
  <div v-if="groups.length || failed" class="mb-1 border-b app-border pb-1">
    <div v-for="group in groups" :key="group.kind">
      <div class="flex items-center">
        <button
          class="flex flex-1 items-center gap-1 px-2 py-1 text-xs font-medium opacity-70 hover:opacity-100"
          :aria-expanded="expanded[group.kind]"
          @click="expanded[group.kind] = !expanded[group.kind]"
        >
          <i class="ti" :class="expanded[group.kind] ? 'ti-chevron-down' : 'ti-chevron-right'" />
          {{ group.label }}
        </button>
        <Button
          text
          size="small"
          severity="secondary"
          icon="ti ti-plus"
          class="size-7"
          :aria-label="group.create"
          v-tooltip.bottom="group.create"
          @click="emit('create', group.kind)"
        />
      </div>
      <div v-if="expanded[group.kind]" class="pl-3">
        <div
          v-for="entry in group.entries"
          :key="entry.id"
          class="group flex items-center rounded-md hover:bg-primary-500/10"
        >
          <button
            class="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-sm"
            :title="entry.kind === 'view' ? 'Open and run ' + entry.name : entry.name"
            @click="open(entry, entry.kind === 'view')"
          >
            <i class="ti" :class="opening === entry.id ? 'ti-loader-2 animate-spin' : group.icon" />
            <span class="truncate">{{ entry.name }}</span>
          </button>
          <Button
            v-if="entry.kind === 'view'"
            text
            size="small"
            severity="secondary"
            icon="ti ti-pencil"
            class="size-7"
            aria-label="Edit virtual view"
            v-tooltip.bottom="'Edit without running'"
            @click="open(entry)"
          />
        </div>
      </div>
    </div>
    <button v-if="failed" class="px-2 text-xs text-red-500" @click="version++">
      Could not load saved SQL. Retry
    </button>
  </div>
</template>
