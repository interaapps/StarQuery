<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import Button from 'primevue/button'
import { useAgentStore } from '@/stores/agent-store'

defineProps<{ compact?: boolean }>()
const agent = useAgentStore()
const provider = computed(() => agent.providers.find((p) => p.id === agent.provider))
const install = computed(() => agent.setupAction === 'install')
const claudeCommand = computed(() => {
  const path = agent.status?.path
  if (provider.value?.id !== 'claude' || !path || install.value) return
  return provider.value.executable.endsWith('.exe')
    ? "& '" + path.replace(/'/g, "''") + "'"
    : "'" + path.replace(/'/g, "'\\''") + "'"
})
const hasTerminal = computed(
  () => install.value || agent.setupStep === 'install' || !!agent.installLog,
)
const output = computed(() => {
  if (agent.installLog) return agent.installLog
  if (agent.setupStep !== 'install') return 'Select Install & sign in to start.'
  if (!provider.value?.setup?.installPreview)
    return 'Live output is unavailable in this session. Let setup finish, then fully quit and restart StarQuery to enable it for future installations.'
  return 'Waiting for confirmation in the StarQuery dialog…'
})
const expanded = ref(false)
const terminal = ref<HTMLElement>()
const terminalId = useId()
let follow = true
function onScroll() {
  const el = terminal.value
  if (el) follow = el.scrollHeight - el.scrollTop - el.clientHeight < 24
}
watch(
  [expanded, () => agent.installLog],
  ([visible, text]) => {
    if (!text || !visible) follow = true
    const el = terminal.value
    if (visible && follow && el) el.scrollTop = el.scrollHeight
  },
  { flush: 'post' },
)
</script>

<template>
  <div v-if="provider?.setup" class="min-w-0 w-full text-sm">
    <div v-if="agent.setupStep" class="flex flex-wrap gap-3 items-center" role="status">
      <i class="ti ti-loader-2 animate-spin text-primary-500" />
      <span class="flex-1 min-w-32">{{
        agent.setupStep === 'install'
          ? 'Installing ' + provider.name + ' CLI…'
          : 'Finish signing in to ' + provider.name + ' in your browser.'
      }}</span>
      <Button label="Cancel" severity="secondary" size="small" @click="agent.cancelSetup()" />
    </div>
    <div v-else-if="agent.connecting" class="flex gap-2 items-center text-xs opacity-70">
      <i class="ti ti-loader-2 animate-spin" />Connecting to {{ provider.name }}…
    </div>
    <template v-else-if="agent.setupAction">
      <p class="leading-relaxed">
        <template v-if="install">
          Install the {{ provider.name }} CLI on this computer, then sign in through your browser.
        </template>
        <template v-else>Sign in to {{ provider.name }} through your browser.</template>
        StarQuery reconnects automatically.
      </p>
      <p v-if="provider.id === 'codex'" class="text-xs opacity-70 mt-1">
        Codex saves your login in its local auth.json file.
      </p>
    </template>
    <div class="mt-3 flex items-center gap-3 flex-wrap">
      <Button
        v-if="agent.setupAction && !agent.connecting"
        size="small"
        :icon="install ? 'ti ti-download' : 'ti ti-login'"
        :label="install ? 'Install & sign in' : 'Sign in'"
        :disabled="agent.anyRunning"
        @click="agent.setup()"
      />
      <button
        v-if="hasTerminal"
        type="button"
        class="flex items-center gap-1.5 cursor-pointer text-xs opacity-80 hover:opacity-100 py-1"
        :aria-controls="terminalId"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <i class="ti ti-terminal-2 text-sm" />
        {{ expanded ? 'Hide terminal' : 'Show terminal' }}
        <i class="ti" :class="expanded ? 'ti-chevron-up' : 'ti-chevron-down'" />
      </button>
    </div>
    <div
      v-if="expanded && hasTerminal"
      :id="terminalId"
      class="mt-2 overflow-hidden rounded-lg border border-neutral-700 bg-[#141517] text-neutral-200"
    >
      <div class="flex items-center gap-2 border-b border-neutral-700/80 px-3 py-2 text-xs">
        <i class="ti ti-terminal-2 text-neutral-400" />
        {{ provider.name }} · Installer
        <span
          v-if="agent.setupStep === 'install'"
          class="ml-auto flex items-center gap-1.5 tabular-nums"
          :class="agent.installLog ? 'text-emerald-400' : 'text-neutral-400'"
        >
          <template v-if="agent.installLog">
            <span class="size-1.5 rounded-full bg-current animate-pulse" />Live ·
          </template>
          {{ agent.installSeconds }}s
        </span>
      </div>
      <pre
        ref="terminal"
        tabindex="0"
        aria-label="Installer output"
        class="mono max-h-52 overflow-auto overscroll-contain p-3 whitespace-pre-wrap [overflow-wrap:anywhere] select-text text-xs leading-5"
        @scroll="onScroll"
        >{{ output }}</pre
      >
    </div>
    <details
      v-if="!compact && !agent.connecting && agent.setupAction"
      :key="provider.id"
      class="mt-3 text-xs"
    >
      <summary class="cursor-pointer opacity-75 w-fit">Terminal instructions</summary>
      <div class="mt-2 leading-relaxed">
        <template v-if="install && provider.setup.install">
          Run this in {{ provider.executable.endsWith('.exe') ? 'PowerShell' : 'your terminal' }}.
          <code class="mono block my-2 p-2 bg-neutral-500/10 rounded break-all select-all">{{
            provider.setup.install
          }}</code>
        </template>
        <template v-if="claudeCommand">
          Check the same Claude Code installation that StarQuery uses.
          <code class="mono block my-2 p-2 bg-neutral-500/10 rounded break-all select-all"
            >{{ claudeCommand }} auth status</code
          >
          If signed out, run this command. Then select Reconnect.
          <code class="mono block mt-2 p-2 bg-neutral-500/10 rounded break-all select-all"
            >{{ claudeCommand }} auth login</code
          >
        </template>
        <template v-else>
          Sign in using the CLI, then select Reconnect. Use the full executable path if needed.
          <code class="mono block mt-2 p-2 bg-neutral-500/10 rounded break-all select-all">{{
            provider.setup.login
          }}</code>
        </template>
      </div>
    </details>
  </div>
</template>
