<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch, toRef } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import AgentPicker from './AgentPicker.vue'
import { useAgentStore } from '@/stores/agent-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { labelFor } from '@/services/agent-context'
import { maxPrompt, type AgentAttachment } from '../../../../types/agent.mts'
import AgentReply from './AgentReply.vue'
import ProviderUsage from './ProviderUsage.vue'
import ProviderSetup from './ProviderSetup.vue'
import AgentComposerMenu from './AgentComposerMenu.vue'
import SchemaPicker from './SchemaPicker.vue'

import ModelPicker from './ModelPicker.vue'
import ChatHistory from './ChatHistory.vue'
import { agentPrefs, effortName, settingsSection } from '@/services/agent-settings'
import type { ChatMessage } from '@/services/agent-history'
import type { AgentOutput } from '../../../../types/agent.mts'
import { useElementSize, useResizeObserver } from '@vueuse/core'
const props = defineProps<{ sidebar?: boolean }>()
const agent = useAgentStore()
const workspace = useWorkspaceStore()
const container = ref<HTMLElement>()
const { width } = useElementSize(container)
const compact = computed(() => !!props.sidebar || width.value < 740)
const history = toRef(agent, 'historyOpen')
const timeline = ref<HTMLElement>()
useResizeObserver(timeline, () => {
  if (follow && !agent.loading) scroll()
})
function select() {
  if (compact.value) history.value = false
  follow = true
  void nextTick(() => {
    scroll()
    input.value?.focus()
  })
}
function create() {
  agent.newChat()
  select()
}
watch(
  () => agent.chat.id,
  () => {
    preview.value = undefined
    select()
  },
)
function settings() {
  settingsSection.value = 'providers'
}
const preview = ref<AgentAttachment>()
const input = ref<HTMLTextAreaElement>()
const completions = ref<InstanceType<typeof AgentComposerMenu>>()
const log = ref<HTMLElement>()
const providerName = computed(
  () =>
    agent.providers.find((p) => p.id === agent.provider)?.name ??
    (agent.provider ? 'Agent' : 'No provider'),
)
const env = computed(() => agent.projectEnvironment)
const sources = computed(() => [
  { id: '', name: agent.chat.workspace ? 'All sources' : 'Choose source' },
  ...agent.sources.map((s) => ({ id: s.id, name: s.name, icon: 'database', hint: s.type })),
])
const modes = [
  { id: 'suggest', name: 'Suggest', icon: 'shield-check' },
  { id: 'full', name: 'Full access', icon: 'shield-bolt' },
]
const modeHelp = computed(() => {
  if (agent.mode === 'full')
    return agent.running && agent.latest?.mode === 'full'
      ? 'Switching to Suggest stops this task. Changes already made will remain.'
      : 'Switch to Suggest to review requests, SQL runs, local relation changes, interface saves and workflow actions.'
  const prefs = agentPrefs.value
  const actions = [
    prefs.allowApi && 'send StarQuery API requests and Redis commands',
    prefs.allowRelations && 'change local column relations',
    prefs.allowHttp && 'send requests to configured HTTP endpoints',
    prefs.allowSql && 'run SQL that can change or delete data',
    prefs.interfaces && 'save interface drafts including unsaved edits',
    prefs.workflows && 'save and run workflows',
  ]
    .filter(Boolean)
    .join(' and ')
  return (
    'Full access lets this chat ' +
    actions +
    ' across ' +
    (workspace.currentProject?.name ?? 'this project') +
    ' without further prompts for this session.' +
    (agent.running ? ' Applies from your next message.' : '')
  )
})
const ready = computed(() => agent.status?.signedIn && !agent.connecting)
const prompts = computed(() =>
  agent.chat.workspace
    ? [
        {
          icon: 'ti ti-schema',
          title: 'Map this workspace',
          text: 'Explore the sources in this workspace. Map the key tables and explain how they relate.',
        },
        {
          icon: 'ti ti-chart-bar',
          title: 'Find a trend',
          text: 'Find a table with dates and amounts, inspect a sample and chart the trend. Explain what we can infer from this sample.',
        },
        ...(agentPrefs.value.interfaces
          ? [
              {
                icon: 'ti ti-layout-dashboard',
                title: 'Build a dashboard',
                text: 'Create a dashboard with linked metrics, a chart, a filter and a table for ',
              },
            ]
          : []),
        {
          icon: 'ti ti-file-type-sql',
          title: 'Review open SQL',
          text: 'Review the queries in my open editors. Flag correctness and performance issues and propose SQL improvements.',
        },
      ]
    : [
        { icon: 'ti ti-file-type-sql', title: 'Draft a query', text: 'Write a query that ' },
        {
          icon: 'ti ti-chart-bar',
          title: 'Visualize selected cells',
          text: 'Plot the attached cells and explain the main pattern.',
        },
        {
          icon: 'ti ti-schema',
          title: 'Explain a schema',
          text: 'Explain the attached tables, their keys and how to join them.',
        },
      ],
)
let follow = true
function scroll() {
  const el = log.value
  if (el) el.scrollTop = el.scrollHeight
}
function onScroll() {
  const el = log.value
  if (el) follow = el.scrollHeight - el.scrollTop - el.clientHeight < 60
}
watch(
  () => [
    agent.latest?.blocks.length,
    agent.latest?.blocks[agent.latest.blocks.length - 1],
    agent.latest?.status,
  ],
  () => {
    if (follow) scroll()
  },
  { deep: true, flush: 'post' },
)
watch(
  () => agent.attachments,
  () => input.value?.focus(),
  { flush: 'post' },
)
onMounted(() => {
  scroll()
  input.value?.focus()
})
function suggest(text: string) {
  agent.draft = text
  input.value?.focus()
}
async function submit() {
  follow = true
  completions.value?.close()
  if (!agent.status?.signedIn) return
  void agent.send()
  await nextTick()
  scroll()
}
function key(event: KeyboardEvent) {
  if (completions.value?.key(event)) return
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    void submit()
  }
}
function restore(m: ChatMessage) {
  agent.sourceId = m.sourceId
  agent.draft = m.prompt
  agent.chat.references = agent.chat.workspace ? m.references : undefined
  agent.attachments = [...m.attachments]
}
function activity(m: ChatMessage) {
  return m.blocks.filter((b) => b.type === 'activity')
}

function onChart(m: ChatMessage, i: number, chart: AgentOutput) {
  if (m.blocks[i].type === 'result') m.blocks.splice(i + 1, 0, chart)
  else m.blocks[i] = chart
  agent.save(agent.chat)
}
</script>
<template>
  <section
    ref="container"
    class="agent app-bg h-full min-w-0 flex relative overflow-hidden text-[13px]"
    aria-label="Agent chat"
  >
    <button
      v-if="history && compact"
      class="absolute inset-0 bg-black/20 z-10"
      aria-label="Close history"
      @click="history = false"
    />
    <aside
      v-if="history"
      class="w-56 shrink-0 border-r app-border max-w-[86%]"
      :class="compact ? 'absolute inset-y-0 left-0 z-20 shadow-xl' : ''"
    >
      <ChatHistory @selected="select" />
    </aside>
    <div class="flex flex-col min-w-0 flex-1">
      <header class="shrink-0 flex items-center gap-1 border-b app-border px-2 py-2">
        <Button
          size="small"
          text
          severity="secondary"
          :icon="history ? 'ti ti-layout-sidebar-left-collapse' : 'ti ti-history'"
          aria-label="Chat history"
          v-tooltip.bottom="'Chat history'"
          @click="history = !history"
        />
        <button
          class="truncate min-w-0 flex-1 text-left pl-1 font-semibold cursor-pointer"
          @click="history = !history"
        >
          {{ agent.chat.title || 'New chat' }}
          <i v-if="agent.chat.temporary" class="ti ti-eye-off opacity-60" title="Temporary chat" />
        </button>
        <Button
          size="small"
          text
          severity="secondary"
          icon="ti ti-edit"
          aria-label="New chat"
          v-tooltip.bottom="'New chat'"
          @click="create"
        />
        <Button
          size="small"
          text
          severity="secondary"
          icon="ti ti-settings"
          aria-label="Provider settings"
          v-tooltip.bottom="'Provider settings'"
          @click="settings"
        />
        <Button
          size="small"
          text
          severity="secondary"
          :icon="sidebar ? 'ti ti-maximize' : 'ti ti-layout-sidebar-right'"
          :aria-label="sidebar ? 'Open as tab' : 'Dock right'"
          v-tooltip.bottom="sidebar ? 'Open as tab' : 'Dock right'"
          @click="agent.show(!!sidebar)"
        />
        <Button
          v-if="sidebar"
          size="small"
          text
          severity="secondary"
          icon="ti ti-x"
          aria-label="Close chat"
          @click="agent.sidebar = false"
        />
      </header>
      <div class="overflow-auto min-h-0 flex-1 flex flex-col" ref="log" @scroll="onScroll">
        <div v-if="agent.loading" class="m-auto opacity-60">Loading conversations…</div>
        <div
          v-else-if="!agent.messages.length"
          class="my-auto mx-auto px-6 py-6 w-full max-w-[34rem]"
        >
          <div class="flex items-center gap-2 text-xs font-medium opacity-70 mb-4">
            <i class="ti ti-stack-2 text-lg" />{{ workspace.currentProject?.name || 'Workspace' }}
          </div>
          <h2 class="font-semibold tracking-tight text-[1.45rem] leading-tight mb-3">
            {{ agent.chat.workspace ? 'What are you working on?' : 'Ask about your attachments' }}
          </h2>
          <p class="opacity-60 mb-5 leading-relaxed">
            {{
              agent.chat.workspace
                ? 'Explore your databases, inspect data or work on a query together.'
                : 'Attach a schema, share SQL from an editor or right-click selected cells.'
            }}
          </p>
          <div v-if="!ready" class="flex flex-col gap-3 items-start">
            <ProviderSetup
              v-if="agent.setupAction || agent.setupStep || agent.installLog"
              :key="agent.provider"
              compact
            />
            <div v-else-if="agent.connecting" class="flex gap-2 items-center text-xs opacity-70">
              <i class="ti ti-loader-2 animate-spin" />Connecting to {{ providerName }}…
            </div>
            <p v-else-if="!agent.provider" class="text-xs opacity-70">
              To use chat, choose a local CLI in Settings → Providers. All providers are optional.
            </p>
            <p v-else-if="agent.status">{{ agent.status.loginHint }}</p>
            <Button
              v-if="!agent.connecting"
              size="small"
              :text="!!agent.setupAction"
              label="Configure provider"
              icon="ti ti-plug"
              @click="settings"
            />
          </div>
          <div v-else class="grid gap-1">
            <button
              v-for="p in prompts"
              :key="p.title"
              class="flex items-center gap-3 text-left py-2.5 px-3 rounded-lg bg-neutral-500/5 hover:bg-neutral-500/10 cursor-pointer"
              @click="suggest(p.text)"
            >
              <i :class="p.icon" class="text-primary-500 text-base" />{{ p.title
              }}<i class="ti ti-arrow-up-right opacity-45 ml-auto" />
            </button>
          </div>
        </div>
        <div v-else ref="timeline" class="w-full max-w-3xl mx-auto px-4 py-6 flex flex-col gap-8">
          <article v-for="m in agent.messages" :key="m.id" class="flex flex-col gap-3 min-w-0">
            <div
              class="ml-auto rounded-2xl rounded-br-sm bg-neutral-500/10 px-3.5 py-2.5 max-w-[94%] min-w-0"
            >
              <div class="whitespace-pre-wrap select-text [overflow-wrap:anywhere]">
                {{ m.prompt }}
              </div>
              <button
                v-for="(a, i) in m.attachments"
                :key="i"
                @click="preview = a"
                class="block text-xs opacity-70 truncate max-w-full mt-1 cursor-pointer hover:underline"
              >
                <i class="ti ti-paperclip" /> {{ labelFor(a) }}
              </button>
            </div>
            <div class="flex items-center gap-1.5 font-semibold text-xs">
              <i class="ti ti-sparkles text-primary-500" />{{
                agent.providers.find((p) => p.id === (m.provider ?? 'codex'))?.name ??
                (m.provider || 'Codex')
              }}
              <span v-if="m.mode === 'full'" class="font-medium text-amber-700 dark:text-amber-400"
                ><i class="ti ti-shield-bolt" /> Full access</span
              >
              <span class="font-normal opacity-55 truncate"
                >{{ m.model }} {{ m.effort ? '· ' + effortName(m.effort) : '' }}</span
              >
            </div>
            <details v-if="activity(m).length" class="text-xs">
              <summary class="opacity-60 hover:opacity-100 cursor-pointer">
                Tool activity · {{ activity(m).length }}
              </summary>
              <div
                v-for="(step, i) in activity(m)"
                :key="i"
                class="border-l app-border ml-1 pl-3 pt-2 opacity-70"
              >
                <i class="ti ti-tool mr-1" />{{ step.name.replace(/_/g, ' ') }}
              </div>
            </details>
            <template v-for="(block, i) in m.blocks" :key="i">
              <AgentReply
                v-if="block.type !== 'activity'"
                :block="block"
                :source-id="m.sourceId"
                :attachments="m.attachments"
                @chart="onChart(m, i, $event)"
              />
            </template>
            <span v-if="m.status === 'running'" role="status" class="opacity-65 text-xs"
              ><i class="ti ti-loader-2 animate-spin inline-block mr-1" />
              {{
                m.blocks.some((b) => 'state' in b && b.state === 'pending')
                  ? 'Waiting for approval'
                  : 'Working…'
              }}</span
            >
            <span v-if="m.status === 'interrupted'" class="opacity-60 text-xs">Stopped</span>
            <div v-if="m.status === 'failed'" role="alert" class="text-red-500 break-words">
              {{ m.error }}
              <Button size="small" text label="Restore prompt" @click="restore(m)" />
            </div>
          </article>
        </div>
      </div>
      <footer class="w-full max-w-3xl mx-auto p-3 shrink-0">
        <p
          v-if="agent.error || agent.storageError"
          class="text-xs text-red-500 break-words select-text mb-2"
          role="alert"
        >
          {{ agent.error || agent.storageError }}
        </p>
        <div class="flex items-center gap-1.5 mb-2 text-xs">
          <button
            type="button"
            class="flex gap-1.5 items-center rounded-md px-2 py-1.5 hover:bg-neutral-500/10 cursor-pointer shrink-0"
            :disabled="agent.running"
            :aria-pressed="agent.chat.workspace"
            aria-label="Workspace access"
            v-tooltip.top="
              agent.chat.workspace ? 'Switch to attachments only' : 'Enable workspace access'
            "
            @click="agent.access(!agent.chat.workspace)"
          >
            <i
              class="ti"
              :class="agent.chat.workspace ? 'ti-stack-2 text-primary-500' : 'ti-paperclip'"
            />{{ agent.chat.workspace ? 'Workspace' : 'Attachments' }}
          </button>
          <span class="opacity-30">/</span>
          <AgentPicker
            label="Chat datasource"
            :value="agent.sourceId"
            :options="sources"
            :disabled="!!agent.attachments.length"
            :search="sources.length > 5 ? 'Find a source' : undefined"
            :width="242"
            class="source flex-1"
            @select="agent.sourceId = $event"
          />
          <span
            v-if="env !== 'Default'"
            :class="env === 'Production' ? 'text-red-500' : 'opacity-65'"
            >{{ env }}</span
          >
          <button
            type="button"
            class="input-tool"
            aria-label="Mention"
            title="Mention a workspace item (@)"
            @mousedown.prevent
            @click="completions?.trigger('@')"
          >
            <i class="ti ti-at" />
          </button>
          <button
            type="button"
            class="input-tool"
            aria-label="Commands"
            title="Commands (/)"
            @mousedown.prevent
            @click="completions?.trigger('/')"
          >
            <i class="ti ti-slash" />
          </button>
          <SchemaPicker />
        </div>
        <form
          class="composer relative border app-border rounded-2xl focus-within:border-primary-500/70 p-2"
          @submit.prevent="submit"
        >
          <div
            v-if="agent.attachments.length"
            class="flex flex-wrap gap-1 max-h-24 overflow-auto pb-2"
          >
            <span
              v-for="(a, i) in agent.attachments"
              :key="i"
              class="bg-primary-500/10 rounded-md px-2 py-1 text-xs flex items-center gap-2 max-w-full"
            >
              <button
                type="button"
                class="truncate hover:underline cursor-pointer"
                @click="preview = a"
              >
                {{ labelFor(a) }}
              </button>
              <button
                type="button"
                aria-label="Remove attachment"
                class="ti ti-x cursor-pointer"
                @click="agent.attachments.splice(i, 1)"
              />
            </span>
          </div>
          <AgentComposerMenu ref="completions" :input="input" />
          <textarea
            v-model="agent.draft"
            ref="input"
            rows="3"
            :maxlength="maxPrompt"
            :disabled="agent.loading"
            :placeholder="
              agent.messages.length
                ? 'Ask a follow-up…'
                : 'Ask about your data…  @ mention  / commands'
            "
            aria-label="Message"
            aria-autocomplete="list"
            :aria-controls="completions?.listId"
            :aria-activedescendant="completions?.activeId"
            class="resize-none bg-transparent px-2 py-1 w-full outline-none leading-relaxed"
            @keydown="key"
            @input="completions?.sync()"
            @keyup="completions?.move($event)"
            @click="completions?.sync()"
            @blur="completions?.close()"
          />
          <div class="flex items-center gap-1">
            <ModelPicker v-if="ready" />
            <button
              v-else
              type="button"
              class="text-xs opacity-70 hover:opacity-100 cursor-pointer px-2"
              @click="settings"
            >
              {{ agent.connecting ? 'Connecting…' : 'Configure provider' }}
            </button>
            <AgentPicker
              v-if="
                ready &&
                agent.chat.workspace &&
                (agentPrefs.interfaces ||
                  agentPrefs.workflows ||
                  agentPrefs.allowApi ||
                  agentPrefs.allowRelations ||
                  agentPrefs.allowHttp ||
                  agentPrefs.allowSql ||
                  agent.mode === 'full')
              "
              label="Agent mode"
              :value="agent.mode"
              :options="modes"
              :width="252"
              compact
              :help="modeHelp"
              :disabled="agent.loading || agent.connecting"
              class="mode ml-auto shrink-0"
              :class="{ 'automatic text-amber-700 dark:text-amber-400': agent.mode === 'full' }"
              @select="agent.setMode($event === 'full' ? 'full' : 'suggest')"
            />
            <Button
              v-if="agent.running"
              class="send shrink-0"
              size="small"
              rounded
              severity="secondary"
              icon="ti ti-player-stop-filled"
              aria-label="Stop"
              @click="agent.stop()"
            />
            <Button
              v-else
              type="submit"
              class="send shrink-0"
              size="small"
              rounded
              icon="ti ti-arrow-up"
              aria-label="Send message"
              :disabled="!ready || !agent.draft.trim() || agent.loading"
            />
          </div>
        </form>
        <div
          class="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 justify-center text-[11px] opacity-70"
        >
          <button
            class="inline-flex items-center gap-1 hover:underline cursor-pointer"
            @click="settings"
          >
            <i
              class="size-1.5 rounded-full"
              :class="ready ? 'bg-emerald-500' : 'bg-neutral-500'"
            />{{ providerName }}
          </button>
          <ProviderUsage v-if="ready" />
          <button
            class="hover:underline text-left cursor-pointer"
            :title="
              agent.chat.workspace
                ? 'Workspace data may be sent to your provider'
                : 'Only messages and attachments are shared'
            "
            @click="settingsSection = 'access'"
          >
            <i
              v-if="compact"
              class="ti ti-shield-lock text-sm"
              aria-label="Data sharing settings"
            /><span v-else>{{
              agent.chat.workspace
                ? 'Workspace data may be sent to your provider'
                : 'Only messages and attachments are shared'
            }}</span>
          </button>
        </div>
      </footer>
    </div>
    <Dialog
      modal
      header="Shared context"
      :visible="!!preview"
      @update:visible="preview = undefined"
      class="w-[36rem] max-w-[94vw]"
    >
      <pre class="mono text-xs whitespace-pre-wrap break-all select-text">{{
        JSON.stringify(preview, null, 2)
      }}</pre>
    </Dialog>
  </section>
</template>
<style scoped>
.input-tool {
  display: grid;
  place-items: center;
  cursor: pointer;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  font-size: 15px;
  opacity: 0.75;
}
.input-tool:hover {
  opacity: 1;
  background: rgb(120 120 130/0.1);
}
.agent :deep(.p-button-icon-only) {
  width: 1.9rem;
  height: 1.9rem;
}
.composer {
  container: composer / inline-size;
  box-shadow: 0 2px 6px rgb(0 0 0/0.04);
}
.composer textarea {
  field-sizing: content;
  min-height: 4.2rem;
  max-height: 24vh;
}
.mode :deep(.trigger) {
  border-radius: 8px;
  padding-inline: 8px;
  background: rgb(120 120 130 / 0.07);
}
.mode.automatic :deep(.trigger) {
  background: color-mix(in srgb, currentColor 11%, transparent);
}
.source :deep(.trigger) {
  width: fit-content;
  max-width: 100%;
}
.send {
  margin-left: auto;
}
.mode + .send {
  margin-left: 3px;
}
@container composer (max-width: 380px) {
  .mode :deep(.trigger) {
    padding-inline: 5px;
  }
}
@container composer (max-width: 310px) {
  .composer :deep(.trigger .ti-cpu) {
    display: none;
  }
}
</style>
