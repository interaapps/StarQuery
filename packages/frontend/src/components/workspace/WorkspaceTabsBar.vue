<script setup lang="ts">
import { computed, ref } from 'vue'
import { useMobileLayout } from '@/composables/useMobileLayout'
import Button from 'primevue/button'
import { followed, explore } from '@/services/entities'
import { linkForTab, useCopyLink } from '@/services/link-actions'
import { isElectronDesktop } from '@/services/desktop-config'
import { zen } from '@/services/workspace-actions'
import ConnectionHealth from './ConnectionHealth.vue'
import TabStrip from '@/components/common/TabStrip.vue'
import { isSqlQueryTab, type WorkspaceTab } from '@/types/tabs'
import { useAuthStore } from '@/stores/auth-store.ts'
import { adminPermissionTargets } from '@/services/permissions.ts'
import Popover from 'primevue/popover'
import { getErrorMessage } from '@/services/error-message.ts'
import { useToast } from 'primevue/usetoast'
import router from '@/router'
import { useWorkspaceStore } from '@/stores/workspace-store.ts'

import { useTabsStore } from '@/stores/tabs-store'
import { useAgentStore } from '@/stores/agent-store'
import { environment } from '@/services/production'
const agent = useAgentStore()
const { mobile, explorer, browsing } = useMobileLayout()
const tabsStore = useTabsStore()
const currentTab = defineModel<number>('currentTab', { required: true })

const workspaceStore = useWorkspaceStore()
const showConnectionHealth = computed(() => {
  const server = workspaceStore.currentServer
  return (
    !mobile.value && server && !(isElectronDesktop() && workspaceStore.isBuiltInLocalServer(server))
  )
})

const authStore = useAuthStore()
const props = defineProps<{
  tabs: WorkspaceTab[]
}>()

const emit = defineEmits<{
  close: [index: number]
  closeOthers: [index: number]
  closeTabsToRight: [index: number]
}>()

const toast = useToast()

function getTabIcon(tab: WorkspaceTab) {
  if (isSqlQueryTab(tab) && (tab.data.savedSql?.kind ?? tab.data.draftKind) === 'view')
    return 'table-alias'
  return {
    'agent.chat': 'sparkles',
    interface: 'layout-dashboard',
    'database.sql.schema': 'schema',
    'database.sql.query': 'file-type-sql',
    'database.sql.table': 'table',
    'datasource.query': 'terminal-2',
    'datasource.resource.browser': 'folders',
  }[tab.type]
}

const copyLink = useCopyLink()
function copyAction(tab: WorkspaceTab) {
  const target = linkForTab(tab)
  return target
    ? () => {
        void copyLink(target)
      }
    : undefined
}
const userPopover = ref()
const tabItems = computed(() =>
  props.tabs.map((tab) => ({
    id: tab.id,
    label: tab.name,
    pinned: tab.pinned,
    copyLink: copyAction(tab),
    icon: getTabIcon(tab),
    dirty: tab.dirty,
    environment: environment(tab.data),
    secondary: !mobile.value && tabsStore.partner?.id === tab.id,
  })),
)

const authButtonTooltip = computed(() => {
  if (!authStore.status.enabled) {
    return null
  }

  if (authStore.currentUser) {
    return authStore.currentUser.email
  }

  return authStore.requiresOnboarding ? 'Create the first admin user' : 'Sign in'
})

const toggleUserPopover = async (event: Event) => {
  if (!authStore.status.enabled) {
    return
  }

  if (!authStore.currentUser) {
    await router.push({ name: authStore.requiresOnboarding ? 'onboarding' : 'login' })
    return
  }

  userPopover.value?.toggle(event)
}

const logout = async () => {
  userPopover.value?.hide()

  try {
    await authStore.logout()
  } catch (error) {
    toast.add({
      severity: 'error',
      summary: 'Logout failed',
      detail: getErrorMessage(error, 'The session could not be closed cleanly.'),
      life: 3200,
    })
  }
}
</script>

<template>
  <div
    class="workspace-tabs app-border flex min-w-0 shrink-0"
    :class="{ 'border-b': props.tabs.length, 'sidebar-collapsed': zen }"
  >
    <template v-if="mobile">
      <Button
        v-if="tabs.length"
        text
        :severity="explorer ? 'primary' : 'secondary'"
        :icon="explorer ? 'ti ti-arrow-left' : 'ti ti-layout-sidebar'"
        :aria-label="explorer ? 'Back to tab' : 'Open explorer'"
        :aria-expanded="explorer"
        @click="browsing = !explorer"
      />
      <div v-else class="flex items-center gap-2 pl-3 font-semibold">
        <img src="@/assets/logo.svg" alt="" class="size-8" />StarQuery
      </div>
    </template>
    <Button
      v-else-if="zen"
      class="region-no-drag mx-1 h-6 w-7 shrink-0 self-center p-0"
      severity="secondary"
      text
      size="small"
      icon="ti ti-layout-sidebar-left-expand text-base"
      aria-label="Expand sidebar"
      aria-expanded="false"
      aria-controls="source-explorer"
      v-tooltip.bottom="'Show sidebar · Exit Zen mode · Esc'"
      @click="zen = false"
    />
    <TabStrip
      v-model:current-tab="currentTab"
      :tabs="tabItems"
      root-class="flex-1"
      workspace
      @pin="tabsStore.pin"
      @move="tabsStore.move"
      :split-enabled="!mobile && tabs.length > 1"
      @split="tabsStore.toggleSplit($event)"
      @close="emit('close', $event)"
      @close-others="emit('closeOthers', $event)"
      @close-tabs-to-right="emit('closeTabsToRight', $event)"
    />
    <div
      v-if="followed || agent.available || tabs.length || authStore.status.enabled"
      class="region-no-drag flex justify-end items-center px-1 gap-0.5 shrink-0"
    >
      <ConnectionHealth v-if="showConnectionHealth" />
      <Button
        v-if="followed"
        class="h-6 py-0"
        icon="ti ti-focus-2"
        text
        size="small"
        :label="mobile ? undefined : 'Follow ID'"
        aria-label="Show followed entity"
        @click="explore(followed)"
      />
      <Button
        v-if="agent.available"
        size="small"
        class="h-6 w-7 p-0"
        icon="ti ti-sparkles"
        aria-label="Open agent"
        text
        :severity="agent.sidebar || agent.anyRunning || agent.inTab ? 'primary' : 'secondary'"
        v-tooltip.bottom="'Open agent in full width'"
        @click="agent.show(true)"
      />
      <Button
        v-if="!mobile && tabs.length > 1"
        size="small"
        class="size-7 p-0"
        text
        :severity="tabsStore.partner ? 'primary' : 'secondary'"
        :icon="tabsStore.partner ? 'ti ti-layout-distribute-vertical' : 'ti ti-layout-columns'"
        :aria-label="tabsStore.partner ? 'Close split view' : 'Split view'"
        v-tooltip.bottom="tabsStore.partner ? 'Close split view' : 'Split view'"
        @click="tabsStore.toggleSplit()"
      />
      <template v-if="authStore.status.enabled">
        <Button
          v-if="authStore.currentUser"
          class="size-7 p-0"
          v-tooltip="authButtonTooltip || undefined"
          icon="ti ti-user"
          aria-label="Account"
          severity="secondary"
          rounded
          text
          size="small"
          @click="toggleUserPopover"
        />

        <Button
          v-else
          label="Login"
          size="small"
          class="size-7 p-0"
          as="router-link"
          :to="{ name: authStore.requiresOnboarding ? 'onboarding' : 'login' }"
        />
      </template>

      <Popover v-if="authStore.status.enabled && authStore.currentUser" ref="userPopover">
        <div class="w-[18rem] flex flex-col gap-3">
          <div>
            <div class="font-semibold">{{ authStore.currentUser.name }}</div>
            <div class="text-sm opacity-70">{{ authStore.currentUser.email }}</div>
          </div>

          <div class="rounded-xl border app-border px-3 py-2 text-xs opacity-70">
            {{ workspaceStore.currentServer?.name || 'Current server' }}
          </div>

          <Button
            size="small"
            v-if="authStore.hasPermission(adminPermissionTargets('access', 'read'))"
            label="Admin page"
            icon="ti ti-shield"
            severity="secondary"
            text
            class="justify-start"
            as="router-link"
            :to="{ name: 'admin' }"
          />
          <Button
            size="small"
            label="Sign out"
            icon="ti ti-logout-2"
            severity="secondary"
            text
            class="justify-start"
            @click="logout"
          />
        </div>
      </Popover>
    </div>
  </div>
</template>
