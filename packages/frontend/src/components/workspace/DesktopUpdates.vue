<script setup lang="ts">
import { computed } from 'vue'
import Button from 'primevue/button'
import Select from 'primevue/select'
import { useDesktopUpdates } from '@/stores/desktop-updates'
import { useAgentStore } from '@/stores/agent-store'
import { useTabsStore } from '@/stores/tabs-store'
import { useWorkflows } from '@/components/workflows/workspace'
import { settingsSection } from '@/services/agent-settings'
import { activeRequests } from '@/services/backend-api'
import type { UpdatePreferences } from '../../../../types/updates.mts'

defineProps<{ settings?: boolean }>()
const updates = useDesktopUpdates()
const bridge = window.starqueryDesktop!.updates!
const state = computed(() => updates.state)
const agent = useAgentStore()
const tabs = useTabsStore()
const workflows = useWorkflows()
const blocker = computed(() => {
  if (state.value?.status !== 'ready') return ''
  if (tabs.tabs.some((tab) => tab.transaction))
    return 'Commit or roll back open transactions before restarting.'
  if (tabs.tabs.some((tab) => tab.dirty))
    return 'Save or discard your unsaved tab changes before restarting.'
  if (agent.anyRunning || agent.connecting)
    return 'Finish the active agent session or provider setup before restarting.'
  if (workflows.edit || workflows.run)
    return 'Close the workflow editor or run dialog before restarting.'
  if (activeRequests.value) return 'Wait for active requests to finish before restarting.'
  return ''
})
const title = computed(() => {
  const s = state.value
  if (!s) return ''
  switch (s.status) {
    case 'checking':
      return 'Checking for updates…'
    case 'available':
      return 'StarQuery Desktop ' + s.version + ' is available'
    case 'downloading':
      return 'Downloading StarQuery Desktop ' + s.version + '…'
    case 'ready':
      return 'StarQuery Desktop ' + s.version + ' is ready'
    case 'current':
      return 'StarQuery Desktop is up to date'
    case 'error':
      return s.version ? 'Could not download the update' : 'Could not check for updates'
    case 'restarting':
      return 'Restarting StarQuery…'
    default:
      return s.mode === 'off' ? 'Update checks are off' : 'StarQuery Desktop'
  }
})
const key = computed(() => state.value?.version + '/' + state.value?.status)
const notice = computed(
  () =>
    updates.dismissed !== key.value && ['available', 'ready'].includes(state.value?.status ?? ''),
)
const busy = computed(
  () =>
    updates.wait || ['checking', 'downloading', 'restarting'].includes(state.value?.status ?? ''),
)
const modes = computed(() => [
  ...(state.value?.native ? [{ label: 'Download automatically', value: 'automatic' }] : []),
  { label: 'Notify only', value: 'notify' },
  { label: 'Off', value: 'off' },
])
function configure(change: Partial<UpdatePreferences>) {
  const { mode, channel } = state.value!
  void updates.invoke(() => bridge.configure({ mode, channel, ...change }))
}
function restart() {
  if (!blocker.value && !busy.value) void updates.invoke(bridge.restart)
}
</script>

<template>
  <div v-if="settings && !state" role="status">{{ updates.error || 'Loading…' }}</div>
  <section
    v-else-if="state && (settings || notice)"
    :class="
      settings
        ? ''
        : 'notice app-bg app-border border shadow-xl rounded-xl p-4 text-sm region-no-drag'
    "
    aria-label="Desktop updates"
  >
    <div class="flex items-start gap-3">
      <i
        class="ti text-xl text-primary-500"
        :class="
          busy
            ? 'ti-loader-2 animate-spin'
            : state.status === 'current'
              ? 'ti-circle-check'
              : 'ti-cloud-download'
        "
      />
      <div class="flex-1 min-w-0">
        <h2 class="font-semibold" aria-live="polite">{{ title }}</h2>
        <div v-if="settings" class="opacity-65 text-xs mt-1">
          Installed {{ state.current }}
          <span v-if="state.checkedAt">
            · Last checked {{ new Date(state.checkedAt).toLocaleString() }}</span
          >
        </div>
        <p v-if="state.current === 'dev'" class="mt-2 opacity-70">
          Update checks are disabled in development builds.
        </p>
        <p v-else-if="state.status === 'ready'" class="mt-1 opacity-70">
          Restart now or update the next time you open StarQuery.
        </p>
        <p v-else-if="state.manual" class="mt-1 opacity-70">
          This release needs a manual upgrade. Read the release notes first.
        </p>
        <p v-else-if="!state.native" class="mt-1 opacity-70">
          Install updates from your original package source or GitHub Releases.
        </p>
        <p v-if="blocker" class="mt-2" role="status">{{ blocker }}</p>
        <p v-if="updates.error" role="alert" class="mt-2 text-red-500">{{ updates.error }}</p>
      </div>
      <Button
        v-if="!settings"
        severity="secondary"
        text
        rounded
        icon="ti ti-settings"
        aria-label="Update settings"
        size="small"
        @click="settingsSection = 'updates'"
      />
    </div>
    <div class="mt-4 flex flex-wrap items-center gap-2">
      <Button
        v-if="state.status === 'ready'"
        size="small"
        label="Restart now"
        icon="ti ti-refresh"
        :disabled="!!blocker || busy"
        @click="restart"
      />
      <Button
        v-else-if="state.status === 'available' && state.native && !state.manual"
        size="small"
        label="Download update"
        icon="ti ti-download"
        :disabled="busy"
        @click="updates.invoke(bridge.download)"
      />
      <Button
        v-else-if="settings && state.mode !== 'off'"
        size="small"
        label="Check for updates"
        :disabled="busy"
        @click="updates.invoke(bridge.check)"
      />
      <Button
        v-if="state.version || settings"
        severity="secondary"
        size="small"
        outlined
        icon="ti ti-external-link"
        :label="
          state.version && (!state.native || state.manual)
            ? 'View release & downloads'
            : 'Release notes'
        "
        @click="updates.invoke(bridge.notes)"
      />
      <Button
        v-if="!settings"
        severity="secondary"
        text
        size="small"
        label="Later"
        @click="updates.dismissed = key"
      />
    </div>
    <div v-if="settings && state.current !== 'dev'" class="mt-7 border-t app-border">
      <label class="flex flex-wrap justify-between items-center py-4 gap-3 border-b app-border">
        Updates
        <Select
          size="small"
          :model-value="state.mode"
          :options="modes"
          option-label="label"
          option-value="value"
          :disabled="busy"
          @update:model-value="configure({ mode: $event })"
        />
      </label>
      <label class="flex flex-wrap justify-between items-center py-4 gap-3 border-b app-border">
        Release channel
        <Select
          size="small"
          :model-value="state.channel"
          :options="[
            { label: 'Stable', value: 'stable' },
            { label: 'Preview', value: 'preview' },
          ]"
          option-label="label"
          option-value="value"
          :disabled="busy"
          @update:model-value="configure({ channel: $event })"
        />
      </label>
      <p class="opacity-65 text-xs leading-relaxed mt-4">
        Preview includes alpha, beta and release candidates. Switching back to Stable keeps the
        current version until a newer stable release is available. Changes apply to future
        downloads.
      </p>
    </div>
  </section>
</template>
<style scoped>
.notice {
  position: fixed;
  bottom: 1.25rem;
  right: 1.25rem;
  z-index: 999;
  width: min(26rem, calc(100vw - 2.5rem));
}
</style>
