<script setup lang="ts">
import { watch, computed, onBeforeUnmount, onMounted, ref, defineAsyncComponent } from 'vue'
import { useMobileLayout } from '@/composables/useMobileLayout'
import EntityExplorer from '@/components/analysis/EntityExplorer.vue'
import { clearEntities } from '@/services/entities'
import StarQueryLinks from '@/components/workspace/StarQueryLinks.vue'
import WorkspaceTabsBar from '@/components/workspace/WorkspaceTabsBar.vue'
import HttpBrowserView from '@/datasources/http/HttpBrowserView.vue'
import ConvexBrowserView from '@/datasources/convex/views/ConvexBrowserView.vue'
import ConvexQueryView from '@/datasources/convex/views/ConvexQueryView.vue'
import ElasticsearchBrowserView from '@/datasources/elasticsearch/views/ElasticsearchBrowserView.vue'
import MongoDbBrowserView from '@/datasources/mongodb/views/MongoDbBrowserView.vue'
import RedisBrowserView from '@/datasources/redis/views/RedisBrowserView.vue'
import RedisQueryView from '@/datasources/redis/views/RedisQueryView.vue'
import ObjectStorageBrowserView from '@/datasources/shared-object-storage/views/ObjectStorageBrowserView.vue'
import DataSourceBrowserView from '@/datasources/shared-resource/views/DataSourceBrowserView.vue'
import SQLQueryView from '@/datasources/shared-sql/views/SQLQueryView.vue'
import SqlTableView from '@/datasources/shared-sql/views/SQLTableView.vue'
import { isElectronDesktop } from '@/services/desktop-config'
import { useTabsStore } from '@/stores/tabs-store.ts'
import {
  isDataSourceQueryTab,
  isResourceBrowserTab,
  isSqlQueryTab,
  isSqlTableTab,
} from '@/types/tabs'
import Button from 'primevue/button'
import { useConfirm } from 'primevue/useconfirm'

import { zen, useOpenCommandPalette } from '@/services/workspace-actions'
import CommandPalette from '@/components/workspace/CommandPalette.vue'
import { useWorkflows } from '@/components/workflows/workspace'
import ProductionGuard from '@/components/workspace/ProductionGuard.vue'
import { useAgentStore } from '@/stores/agent-store'
import { useStorage } from '@vueuse/core'
const WorkflowEditor = defineAsyncComponent(
  () => import('@/components/workflows/WorkflowEditor.vue'),
)
const WorkflowRun = defineAsyncComponent(() => import('@/components/workflows/WorkflowRun.vue'))
const workflows = useWorkflows()
const AgentChat = defineAsyncComponent(() => import('@/components/agent/AgentChat.vue'))
const agent = useAgentStore()
const width = useStorage('starquery.agent.width', 400)
function resizeAgent(event: PointerEvent) {
  const handle = event.currentTarget as HTMLElement
  const parent = handle.parentElement!.getBoundingClientRect()
  handle.setPointerCapture(event.pointerId)
  handle.onpointermove = (move) => {
    width.value = Math.max(310, Math.min(800, parent.right - move.clientX))
  }
  handle.onlostpointercapture = () => {
    handle.onpointermove = null
  }
}
const InterfaceView = defineAsyncComponent(
  () => import('@/components/interfaces/InterfaceView.vue'),
)
const SchemaExplorer = defineAsyncComponent(
  () => import('@/components/workspace/SchemaExplorer.vue'),
)
const palette = ref(false)
useOpenCommandPalette().on(() => {
  palette.value = true
})
const split = ref(50)
function resize(event: PointerEvent) {
  const handle = event.currentTarget as HTMLElement
  const rect = handle.parentElement!.getBoundingClientRect()
  handle.setPointerCapture(event.pointerId)
  handle.onpointermove = (move) => {
    split.value = Math.max(25, Math.min(75, (100 * (move.clientX - rect.left)) / rect.width))
  }
  handle.onlostpointercapture = () => {
    handle.onpointermove = null
  }
}
const tabsStore = useTabsStore()
const { mobile, explorer } = useMobileLayout()
watch(
  () => [tabsStore.tabs.length, mobile.value],
  () => {
    if (!tabsStore.tabs.length || mobile.value) zen.value = false
  },
)
const partner = computed(() => (mobile.value ? undefined : tabsStore.partner))
const confirm = useConfirm()
const dropSide = ref<'left' | 'right'>()
const dragType = 'application/x-starquery-tab'
function dragOver(event: DragEvent) {
  if (!event.dataTransfer?.types.includes(dragType)) return
  event.preventDefault()
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect()
  dropSide.value = event.clientX < bounds.left + bounds.width / 2 ? 'left' : 'right'
}
function dropTab(event: DragEvent) {
  const side = dropSide.value
  dropSide.value = undefined
  if (!side) return
  event.preventDefault()
  const id = event.dataTransfer?.getData(dragType)
  const index = tabsStore.tabs.findIndex((tab) => tab.id === id)
  if (index < 0) return
  if (index === tabsStore.currentTab) tabsStore.focusPane(index === 0 ? 1 : index - 1)
  tabsStore.toggleSplit(index)
  tabsStore.activeOnRight = side === 'left'
  tabsStore.focusPane(index)
}
function requestClose(index: number, mode: 'single' | 'others' | 'right' = 'single') {
  const affected = tabsStore.tabs.filter((_, i) =>
    mode === 'single' ? i === index : mode === 'right' ? i > index : i !== index,
  )
  const close = () =>
    mode === 'single'
      ? tabsStore.closeTab(index)
      : mode === 'right'
        ? tabsStore.closeTabsToRight(index)
        : tabsStore.closeOtherTabs(index)
  if (
    !affected.some((tab) => (tab.dirty || tab.transaction) && (mode === 'single' || !tab.pinned))
  ) {
    close()
    return
  }
  confirm.require({
    header: 'Discard unsaved changes?',
    message: affected.some((t) => t.transaction)
      ? 'Closing these tabs rolls back open transactions and discards pending edits.'
      : 'Closing these tabs will discard your pending edits.',
    acceptLabel: 'Discard',
    rejectLabel: 'Cancel',
    acceptClass: 'p-button-danger',
    accept: close,
  })
}

function handleWindowKeydown(event: KeyboardEvent) {
  if (
    !mobile.value &&
    !document.querySelector('.p-dialog-mask') &&
    ((event.key === 'Escape' && zen.value) ||
      ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'j'))
  ) {
    event.preventDefault()
    zen.value = !zen.value
    return
  }
  if (
    (event.metaKey || event.ctrlKey) &&
    event.shiftKey &&
    !event.altKey &&
    event.key.toLowerCase() === 't' &&
    tabsStore.closed.length &&
    !document.querySelector('.p-dialog-mask')
  ) {
    event.preventDefault()
    event.stopPropagation()
    tabsStore.restore()
    return
  }
  if (
    (event.ctrlKey || event.metaKey) &&
    event.key.toLowerCase() === 'k' &&
    !event.altKey &&
    !event.shiftKey
  ) {
    if (!palette.value && document.querySelector('.p-dialog-mask')) return
    event.preventDefault()
    event.stopPropagation()
    palette.value = !palette.value
    return
  }
  if (!isElectronDesktop() || !tabsStore.tabs.length) {
    return
  }

  const isCloseShortcut =
    (event.ctrlKey || event.metaKey) &&
    !event.shiftKey &&
    !event.altKey &&
    event.key.toLowerCase() === 'w'

  if (!isCloseShortcut) {
    return
  }

  event.preventDefault()
  event.stopPropagation()
  requestClose(tabsStore.currentTab)
}

onMounted(() => {
  window.addEventListener('keydown', handleWindowKeydown, true)
})

onBeforeUnmount(() => {
  zen.value = false
  clearEntities()
  window.removeEventListener('keydown', handleWindowKeydown, true)
})
</script>

<template>
  <div
    class="flex flex-col w-full h-full transition-all"
    :class="tabsStore.tabs.length ? 'app-bg' : 'app-bg-no-mac'"
  >
    <CommandPalette v-model="palette" />
    <ProductionGuard />
    <StarQueryLinks />
    <EntityExplorer />
    <WorkflowEditor v-if="workflows.edit" />
    <WorkflowRun v-if="workflows.run" />
    <WorkspaceTabsBar
      :current-tab="tabsStore.currentTab"
      @update:current-tab="tabsStore.focusPane"
      :tabs="tabsStore.tabs"
      @close="requestClose($event)"
      @close-others="requestClose($event, 'others')"
      @close-tabs-to-right="requestClose($event, 'right')"
    />

    <div v-show="!explorer" class="flex flex-1 min-h-0 min-w-0 overflow-hidden">
      <div class="flex flex-col flex-1 min-w-0 min-h-0">
        <div v-if="!tabsStore.tabs.length" class="w-full h-full flex items-center justify-center">
          <div class="flex flex-col items-center">
            <div
              class="relative animate-[spin_60s_linear_infinite] select-none opacity-20 hidden dark:block"
            >
              <img
                src="@/assets/logo-part-outline.svg"
                class="w-[4rem] relative"
                style="animation: first-star 10s; transform: rotate(106deg)"
              />
              <img
                src="@/assets/logo-part-outline.svg"
                class="w-[4rem] absolute top-0"
                style="animation: second-star 10s"
              />
            </div>
            <div
              class="relative animate-[spin_60s_linear_infinite] select-none opacity-20 block dark:hidden"
            >
              <img
                src="@/assets/logo-part-outline-dark.svg"
                class="w-[4rem] relative"
                style="animation: first-star 10s; transform: rotate(106deg)"
              />
              <img
                src="@/assets/logo-part-outline-dark.svg"
                class="w-[4rem] absolute top-0"
                style="animation: second-star 10s"
              />
            </div>
          </div>
        </div>

        <!-- To center the icon -->
        <Button
          v-if="!tabsStore.tabs.length"
          size="small"
          icon="ti ti-home"
          text
          rounded
          class="opacity-0"
        />

        <div
          v-if="tabsStore.tabs.length"
          class="relative flex flex-1 min-h-0 min-w-0 overflow-hidden"
          @dragover="dragOver"
          @dragleave="dropSide = undefined"
          @drop="dropTab"
        >
          <div
            v-if="dropSide"
            class="pointer-events-none absolute inset-y-0 w-1/2 z-40 bg-primary-500/10 border-2 border-primary-500/60"
            :class="dropSide === 'left' ? 'left-0' : 'right-0'"
          />
          <div
            v-if="partner"
            role="separator"
            aria-label="Resize panes"
            aria-orientation="vertical"
            tabindex="0"
            :aria-valuenow="Math.round(split)"
            class="order-1 w-1.5 app-border-bg hover:bg-primary-500/60 touch-none cursor-col-resize shrink-0"
            @pointerdown="resize"
            @dblclick="split = 50"
            @keydown.left.prevent="split = Math.max(25, split - 5)"
            @keydown.right.prevent="split = Math.min(75, split + 5)"
          />
          <template v-for="(tab, index) of tabsStore.tabs" :key="tab.id">
            <div
              v-show="index === tabsStore.currentTab || tab === partner"
              :data-workspace-tab="tab.id"
              class="h-full min-w-0 overflow-auto"
              :class="
                partner && (index === tabsStore.currentTab) === tabsStore.activeOnRight
                  ? 'order-2 flex-1'
                  : 'order-0'
              "
              :style="{ width: partner ? split + '%' : '100%' }"
              @pointerdown.capture="tabsStore.focusPane(index)"
              @focusin="tabsStore.focusPane(index)"
            >
              <AgentChat v-if="tab.type === 'agent.chat'" />
              <InterfaceView
                v-else-if="tab.type === 'interface'"
                :tab-id="tab.id!"
                :data="tab.data"
              />
              <SchemaExplorer v-else-if="tab.type === 'database.sql.schema'" :data="tab.data" />
              <SqlTableView
                class="h-full"
                v-else-if="isSqlTableTab(tab)"
                :tab-id="tab.id"
                :data="tab.data"
              />
              <SQLQueryView
                class="h-full"
                v-else-if="isSqlQueryTab(tab)"
                :tab-id="tab.id"
                :data="tab.data"
              />
              <RedisQueryView
                class="h-full"
                v-else-if="isDataSourceQueryTab(tab) && tab.data.sourceType === 'redis'"
                :data="tab.data"
              />
              <ConvexQueryView
                class="h-full"
                v-else-if="isDataSourceQueryTab(tab) && tab.data.sourceType === 'convex'"
                :data="tab.data"
              />
              <ElasticsearchBrowserView
                @dirty="tabsStore.updateTab(index, { dirty: $event })"
                class="h-full"
                v-else-if="isResourceBrowserTab(tab) && tab.data.sourceType === 'elasticsearch'"
                :data="tab.data"
              />
              <MongoDbBrowserView
                @dirty="tabsStore.updateTab(index, { dirty: $event })"
                class="h-full"
                v-else-if="isResourceBrowserTab(tab) && tab.data.sourceType === 'mongodb'"
                :data="tab.data"
              />
              <RedisBrowserView
                class="h-full"
                v-else-if="isResourceBrowserTab(tab) && tab.data.sourceType === 'redis'"
                :data="tab.data"
              />
              <HttpBrowserView
                class="h-full"
                v-else-if="isResourceBrowserTab(tab) && tab.data.sourceType === 'http'"
                :data="tab.data"
              />
              <ConvexBrowserView
                class="h-full"
                v-else-if="isResourceBrowserTab(tab) && tab.data.sourceType === 'convex'"
                :data="tab.data"
              />
              <ObjectStorageBrowserView
                class="h-full"
                v-else-if="
                  isResourceBrowserTab(tab) &&
                  (tab.data.sourceType === 's3' || tab.data.sourceType === 'minio')
                "
                :data="tab.data"
              />
              <DataSourceBrowserView
                class="h-full"
                v-else-if="isResourceBrowserTab(tab)"
                :data="tab.data"
              />
              <div class="flex items-center justify-center w-full h-full" v-else>
                <span class="opacity-60"> There is no view for this type yet. </span>
              </div>
            </div>
          </template>
        </div>
      </div>
      <template v-if="agent.sidebar && !agent.inTab">
        <div
          role="separator"
          aria-label="Resize agent"
          aria-orientation="vertical"
          tabindex="0"
          :aria-valuenow="width"
          aria-valuemin="310"
          aria-valuemax="800"
          class="w-1 shrink-0 border-l app-border hover:bg-primary-500/60 touch-none cursor-col-resize"
          @pointerdown="resizeAgent"
          @dblclick="width = 400"
          @keydown.left.prevent="width = Math.min(800, width + 20)"
          @keydown.right.prevent="width = Math.max(310, width - 20)"
        />
        <aside class="shrink-0 max-w-[calc(100%-4px)] min-w-0" :style="{ width: width + 'px' }">
          <AgentChat sidebar />
        </aside>
      </template>
    </div>
  </div>
</template>

<style>
@keyframes first-star {
  0% {
    transform: rotate(0deg);
    opacity: 0;
  }

  30% {
    opacity: 1;
    transform: rotate(calc(360deg * 4));
  }
  100% {
    transform: rotate(calc(360deg * 4));
  }
}

@keyframes second-star {
  0% {
    opacity: 0;
    transform: rotate(0deg);
  }

  30% {
    opacity: 1;
  }

  50% {
    transform: rotate(calc(360deg * 7 + 106deg));
  }
  100% {
    transform: rotate(calc(360deg * 7 + 106deg));
  }
}
</style>
