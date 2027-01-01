import type { Snapshot } from '@/components/analysis/result-data'
import { useAuthStore } from './auth-store'
import { useWorkspaceStore } from './workspace-store'
import { computed, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import type { WorkspaceTab } from '@/types/tabs'

function generateUniqueId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }

  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export const useTabsStore = defineStore('tabs', () => {
  const tabs = ref<WorkspaceTab[]>([])

  const closed = ref<{ tab: WorkspaceTab; index: number }[]>([])
  function remember(tab: WorkspaceTab, index: number) {
    closed.value.unshift({
      tab: { ...tab, transaction: false, dirty: tab.draftSql !== undefined && tab.dirty },
      index,
    })
    closed.value.splice(25)
  }
  function restore() {
    while (closed.value.length) {
      const entry = closed.value.shift()!
      if (tabs.value.some((t) => t.id === entry.tab.id)) continue
      const boundary = tabs.value.filter((t) => t.pinned).length
      const index = entry.tab.pinned
        ? Math.min(boundary, entry.index)
        : Math.min(tabs.value.length, Math.max(boundary, entry.index))
      tabs.value.splice(index, 0, entry.tab)
      focusPane(index)
      return
    }
  }
  function move(from: number, to: number) {
    const tab = tabs.value[from],
      selected = active.value
    if (!tab || !selected) return
    tabs.value.splice(from, 1)
    const boundary = tabs.value.filter((t) => t.pinned).length
    tabs.value.splice(tab.pinned ? Math.min(to, boundary) : Math.max(to, boundary), 0, tab)
    currentTab.value = tabs.value.indexOf(selected)
  }
  function pin(index: number) {
    const tab = tabs.value[index]
    if (!tab) return
    tab.pinned = !tab.pinned
    move(index, tab.pinned ? tabs.value.length : 0)
  }
  const currentTab = ref(0)
  const baseline = shallowRef<Snapshot>()
  const workspace = useWorkspaceStore()
  const auth = useAuthStore()
  watch(
    () => [workspace.currentServerId, workspace.currentProjectId, auth.currentUser?.id],
    () => {
      baseline.value = undefined
      closed.value = []
    },
  )
  watch(
    () => auth.currentUser?.id,
    (id, previous) => {
      if (previous && previous !== id) applyTabsState([])
    },
  )

  const partnerId = ref<string>()
  const activeOnRight = ref(false)
  const partner = computed(() => tabs.value.find((tab) => tab.id === partnerId.value))
  const active = computed(() => tabs.value[currentTab.value])
  function toggleSplit(index?: number) {
    if (partner.value && index === undefined) {
      partnerId.value = undefined
      return
    }
    const next = index ?? (currentTab.value + 1) % tabs.value.length
    if (next === currentTab.value) return
    partnerId.value = tabs.value[next]?.id
    activeOnRight.value = false
  }
  function focusPane(index: number) {
    if (tabs.value[index]?.id === partnerId.value && partner.value) {
      partnerId.value = active.value?.id
      activeOnRight.value = !activeOnRight.value
    }
    currentTab.value = index
  }
  watch(active, (tab, old) => {
    if (partnerId.value && tab?.id === partnerId.value && old && tabs.value.includes(old)) {
      partnerId.value = old.id
      activeOnRight.value = !activeOnRight.value
    }
    if (!partner.value || partner.value === tab) partnerId.value = undefined
  })
  watch(partner, (tab) => {
    if (!tab) partnerId.value = undefined
  })

  const createTransientTabId = (prefix = 'tab') => `${prefix}:${generateUniqueId()}`

  const applyTabsState = (nextTabs: WorkspaceTab[], nextCurrentIndex = currentTab.value) => {
    tabs.value = nextTabs

    if (!nextTabs.length) {
      currentTab.value = 0
      return
    }

    currentTab.value = Math.max(0, Math.min(nextCurrentIndex, nextTabs.length - 1))
  }

  const openNewTab = (data: WorkspaceTab) => {
    if (data.id) {
      const existingIndex = tabs.value.findIndex((tab) => tab.id === data.id)
      if (existingIndex !== -1) {
        tabs.value[existingIndex] = { ...tabs.value[existingIndex], ...data }
        currentTab.value = existingIndex
        return
      }
    }

    currentTab.value = tabs.value.push(data) - 1
  }

  const closeTab = (index: number) => {
    if (!tabs.value[index]) {
      return
    }

    remember(tabs.value[index], index)
    const nextTabs = tabs.value.filter((_tab, tabIndex) => tabIndex !== index)
    let nextCurrentIndex = currentTab.value

    if (index < currentTab.value) {
      nextCurrentIndex -= 1
    } else if (index === currentTab.value) {
      nextCurrentIndex = index
    }

    applyTabsState(nextTabs, nextCurrentIndex)
  }

  const closeCurrentTab = () => {
    closeTab(currentTab.value)
  }

  const updateTab = (index: number, patch: Partial<WorkspaceTab>) => {
    if (!tabs.value[index]) return
    tabs.value[index] = {
      ...tabs.value[index],
      ...patch,
    }
  }

  const closeTabsMatching = (predicate: (tab: WorkspaceTab) => boolean) => {
    closed.value = closed.value.filter((entry) => !predicate(entry.tab))
    const remainingTabs = tabs.value.filter((tab) => !predicate(tab))
    if (remainingTabs.length === tabs.value.length) {
      return
    }

    const currentTabRecord = tabs.value[currentTab.value]
    const nextCurrentIndex = currentTabRecord
      ? remainingTabs.findIndex((tab) => tab.id === currentTabRecord.id)
      : -1

    applyTabsState(remainingTabs, nextCurrentIndex === -1 ? currentTab.value : nextCurrentIndex)
  }

  const closeOtherTabs = (index: number) => {
    const tab = tabs.value[index]
    if (!tab) {
      return
    }

    tabs.value.forEach((item, i) => {
      if (!item.pinned && item !== tab) remember(item, i)
    })
    const keep = tabs.value.filter((item) => item.pinned || item === tab)
    applyTabsState(keep, keep.indexOf(tab))
  }

  const closeTabsToRight = (index: number) => {
    if (!tabs.value[index]) {
      return
    }

    tabs.value.forEach((item, i) => {
      if (!item.pinned && i > index) remember(item, i)
    })
    const keep = tabs.value.filter((item, i) => item.pinned || i <= index)
    applyTabsState(keep, Math.min(currentTab.value, keep.length - 1))
  }

  return {
    tabs,
    baseline,
    restore,
    move,
    pin,
    closed,
    partner,
    activeOnRight,
    toggleSplit,
    focusPane,
    currentTab,
    createTransientTabId,
    openNewTab,
    closeTab,
    closeCurrentTab,
    closeOtherTabs,
    closeTabsToRight,
    updateTab,
    closeTabsMatching,
  }
})
