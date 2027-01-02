<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { useMobileLayout } from '@/composables/useMobileLayout'
import Button from 'primevue/button'
import EnvironmentBadge from '@/components/workspace/EnvironmentBadge.vue'
import type { Environment } from '@/services/workspace-environment'
import ContextMenu, { type ContextMenuMethods } from 'primevue/contextmenu'

type TabStripItem = {
  id?: string
  label: string
  icon?: string | null
  copyLink?: () => void
  pinned?: boolean
  dirty?: boolean
  secondary?: boolean
  environment?: Environment
}

const currentTab = defineModel<number>('currentTab', { required: true })
const { mobile, browsing } = useMobileLayout()

const props = withDefaults(
  defineProps<{
    tabs: TabStripItem[]
    rootClass?: string
    showCloseButtons?: boolean
    contextMenuEnabled?: boolean
    closeOnMiddleClick?: boolean
    draggable?: boolean
    workspace?: boolean
    splitEnabled?: boolean
  }>(),
  {
    rootClass: undefined,
    showCloseButtons: true,
    contextMenuEnabled: true,
    closeOnMiddleClick: true,
    draggable: true,
  },
)

const emit = defineEmits<{
  pin: [index: number]
  move: [from: number, to: number]
  split: [index: number]
  close: [index: number]
  closeOthers: [index: number]
  closeTabsToRight: [index: number]
}>()

const tabsScroller = useTemplateRef<HTMLDivElement>('tabsScroller')
const tabMenu = useTemplateRef<ContextMenuMethods>('tabMenu')
const selectedTabIndex = ref<number | null>(null)

function scrollActiveTabIntoView() {
  nextTick(() => {
    const scroller = tabsScroller.value
    if (!scroller) {
      return
    }

    const activeTab = scroller.querySelector<HTMLElement>(`[data-tab-index="${currentTab.value}"]`)
    activeTab?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'nearest',
    })
  })
}

watch(
  () => [currentTab.value, props.tabs.length, mobile.value],
  () => {
    scrollActiveTabIntoView()
  },
  { immediate: true },
)

const selectedTab = computed(() =>
  selectedTabIndex.value == null ? null : (props.tabs[selectedTabIndex.value] ?? null),
)

const canCloseOthers = computed(() => selectedTabIndex.value != null && props.tabs.length > 1)
const canCloseTabsToRight = computed(
  () =>
    selectedTabIndex.value != null &&
    selectedTabIndex.value >= 0 &&
    selectedTabIndex.value < props.tabs.length - 1,
)

const over = ref<number>()
function selectTab(index: number) {
  if (props.workspace) browsing.value = false
  currentTab.value = index
}

function drop(event: DragEvent, index: number) {
  over.value = undefined
  const id = event.dataTransfer?.getData('application/x-starquery-tab')
  const from = props.tabs.findIndex((tab) => tab.id === id)
  if (id && from >= 0 && props.workspace) emit('move', from, index)
}
const tabMenuItems = computed(() => [
  ...(props.workspace
    ? [
        {
          label: selectedTab.value?.pinned ? 'Unpin tab' : 'Pin tab',
          icon: 'ti ti-pin',
          command: () => {
            if (selectedTabIndex.value != null) emit('pin', selectedTabIndex.value)
          },
        },
      ]
    : []),
  ...(selectedTab.value?.copyLink
    ? [{ label: 'Copy StarQuery link', icon: 'ti ti-link', command: selectedTab.value.copyLink }]
    : []),
  ...(props.splitEnabled && selectedTabIndex.value !== currentTab.value
    ? [
        {
          label: 'Open alongside current tab',
          icon: 'ti ti-layout-columns',
          command: () => {
            if (selectedTabIndex.value != null) emit('split', selectedTabIndex.value)
          },
        },
      ]
    : []),
  {
    label: selectedTab.value ? `Close ${selectedTab.value.label}` : 'Close tab',
    icon: 'ti ti-x',
    command: () => {
      if (selectedTabIndex.value != null) {
        emit('close', selectedTabIndex.value)
      }
    },
    disabled: selectedTabIndex.value == null,
  },
  {
    label: 'Close other tabs',
    icon: 'ti ti-layout-kanban',
    command: () => {
      if (selectedTabIndex.value != null) {
        emit('closeOthers', selectedTabIndex.value)
      }
    },
    disabled: !canCloseOthers.value,
  },
  {
    label: 'Close tabs to the right',
    icon: 'ti ti-arrow-right-bar',
    command: () => {
      if (selectedTabIndex.value != null) {
        emit('closeTabsToRight', selectedTabIndex.value)
      }
    },
    disabled: !canCloseTabsToRight.value,
  },
])

function startDrag(event: DragEvent, index: number) {
  const id = props.tabs[index]?.id
  if (!id || !props.splitEnabled || !event.dataTransfer) return
  event.dataTransfer.setData('application/x-starquery-tab', id)
  event.dataTransfer.effectAllowed = 'move'
}
function handleAuxClick(event: MouseEvent, index: number) {
  if (!props.closeOnMiddleClick || event.button !== 1) {
    return
  }

  event.preventDefault()
  event.stopPropagation()
  emit('close', index)
}

function showTabMenu(event: MouseEvent, index: number) {
  if (!props.contextMenuEnabled) {
    return
  }

  event.preventDefault()
  selectedTabIndex.value = index
  tabMenu.value?.show(event)
}
</script>

<template>
  <div
    ref="tabsScroller"
    :class="[
      'w-full min-w-0 overflow-x-auto overflow-y-hidden whitespace-nowrap tabs-scroll',
      rootClass,
      draggable ? 'region-drag' : null,
    ]"
  >
    <div class="flex min-w-max" :class="{ 'min-h-full': workspace }">
      <div
        v-for="(tab, index) of props.tabs"
        :key="tab.id ?? `tab:${index}`"
        :data-tab-index="index"
        class="group flex flex-none min-w-[11rem] max-w-[18rem] items-center gap-1 border-r border-neutral-200 px-2 py-1.5 transition-colors dark:border-neutral-800 select-none"
        :class="
          currentTab === index
            ? 'bg-primary-500/10 text-primary-700 dark:text-primary-300'
            : 'hover:bg-neutral-100/80 dark:hover:bg-neutral-900/80'
        "
        @dragover.prevent="over = index"
        @dragleave="over = undefined"
        @drop.stop.prevent="drop($event, index)"
        :style="
          over === index && workspace
            ? { boxShadow: 'inset 0 -2px var(--p-primary-color)' }
            : undefined
        "
        @auxclick="handleAuxClick($event, index)"
        @contextmenu="showTabMenu($event, index)"
      >
        <button
          type="button"
          :class="[
            'flex min-w-0 flex-1 items-center gap-2 text-left',
            draggable ? 'region-no-drag' : null,
          ]"
          :draggable="splitEnabled && draggable"
          @dragstart="startDrag($event, index)"
          @click="selectTab(index)"
        >
          <i v-if="tab.pinned" class="ti ti-pin-filled text-xs" />
          <i v-if="tab.secondary" class="ti ti-layout-columns text-primary-500" />
          <EnvironmentBadge v-if="tab.environment" :value="tab.environment" />
          <i v-if="tab.icon" :class="`ti ti-${tab.icon} flex-none text-sm`" />
          <span class="truncate min-w-0 max-w-[15rem] text-sm">{{ tab.label }}</span>
          <span
            v-if="tab.dirty"
            class="w-1.5 h-1.5 rounded-full bg-amber-500 inline-block flex-none"
          />
        </button>
        <Button
          v-if="mobile && workspace && currentTab === index"
          icon="ti ti-dots"
          aria-label="Tab options"
          text
          severity="secondary"
          size="small"
          @click.stop="showTabMenu($event, index)"
        />
        <Button
          v-if="showCloseButtons && !tab.pinned"
          :aria-label="'Close ' + tab.label"
          rounded
          icon="ti ti-x"
          text
          size="small"
          class="h-5 w-5 flex-none p-0 opacity-0 transition-opacity group-hover:opacity-100"
          :class="[
            draggable ? 'region-no-drag' : null,
            currentTab === index ? 'opacity-100' : null,
          ]"
          @click.stop="emit('close', index)"
        />
      </div>
    </div>

    <ContextMenu v-if="contextMenuEnabled" ref="tabMenu" :model="tabMenuItems" class="text-sm" />
  </div>
</template>

<style scoped>
.tabs-scroll {
  scrollbar-width: none;
  -ms-overflow-style: none;
}

.tabs-scroll::-webkit-scrollbar {
  display: none;
}
</style>
