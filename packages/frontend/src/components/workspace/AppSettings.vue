<script setup lang="ts">
import { computed, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import ToggleSwitch from 'primevue/toggleswitch'
import Select from 'primevue/select'
import InputText from 'primevue/inputtext'
import { preferences as prefs } from '@/services/preferences'
import { useTabsStore } from '@/stores/tabs-store'
import { useAgentStore } from '@/stores/agent-store'
import { agentPrefs as ai, settingsSection as section } from '@/services/agent-settings'
import ModelPicker from '@/components/agent/ModelPicker.vue'
import DesktopUpdates from '@/components/workspace/DesktopUpdates.vue'
import ProviderSetup from '@/components/agent/ProviderSetup.vue'

const tabs = useTabsStore(),
  agent = useAgentStore()
const hasUpdates = !!window.starqueryDesktop?.updates
const pages = [
  {
    id: 'general',
    group: 'Application',
    icon: 'adjustments-horizontal',
    title: 'General',
    description: 'Table defaults and the SQL editor.',
  },
  {
    id: 'privacy',
    icon: 'shield-lock',
    title: 'Privacy',
    description: 'Manage saved queries and sensitive data.',
  },
  {
    id: 'updates',
    icon: 'cloud-download',
    title: 'Updates',
    description: 'Manage StarQuery Desktop updates on this computer.',
  },
  {
    id: 'agent',
    group: 'AI & agents',
    icon: 'sparkles',
    title: 'Agent defaults',
    description: 'Set the starting point for new conversations.',
  },
  {
    id: 'providers',
    icon: 'plug',
    title: 'Providers',
    description: 'Set up a local CLI and sign in to use the desktop agent.',
  },
  {
    id: 'access',
    icon: 'database-cog',
    title: 'Workspace access',
    description: 'Choose what the agent can inspect in the active project.',
  },
] as const
const current = computed(() => pages.find((p) => p.id === section.value))
watch(section, (s) => {
  if (agent.available && (s === 'providers' || s === 'agent') && !agent.status && !agent.connecting)
    void agent.connect()
})
watch(
  () => [prefs.value.masking, prefs.value.sensitive],
  () => {
    tabs.baseline = undefined
  },
)
const active = computed(() => agent.providers.find((p) => p.id === agent.provider))
</script>
<template>
  <DesktopUpdates v-if="hasUpdates && !section" />
  <Button
    v-tooltip.right="'App settings'"
    aria-label="App settings"
    icon="ti ti-settings"
    text
    rounded
    severity="secondary"
    @click="section = 'general'"
  />
  <Dialog
    :visible="!!section"
    @update:visible="section = undefined"
    modal
    :draggable="false"
    :dismissable-mask="false"
    aria-label="App settings"
    :style="{
      width: '100vw',
      height: '100dvh',
      maxHeight: '100dvh',
      borderRadius: 0,
      border: 0,
      boxShadow: 'none',
      margin: 0,
    }"
  >
    <template #container>
      <div class="settings app-bg grid w-full h-full text-sm overflow-hidden">
        <aside class="nav border-r app-border overflow-auto">
          <div class="region-drag h-11" />
          <div class="ml-auto w-full max-w-[252px] px-4 pb-8">
            <div class="settings-title px-3 font-semibold text-lg mb-8">Settings</div>
            <template v-for="p in pages" :key="p.id">
              <template
                v-if="
                  p.id === 'updates'
                    ? hasUpdates
                    : agent.available || p.id === 'general' || p.id === 'privacy'
                "
              >
                <h3
                  v-if="'group' in p"
                  class="px-3 mt-6 mb-2 uppercase tracking-widest font-semibold opacity-50 text-[10px]"
                >
                  {{ p.group }}
                </h3>
                <button
                  :aria-current="p.id === section ? 'page' : undefined"
                  @click="section = p.id"
                  class="w-full cursor-pointer text-left flex gap-3 items-center px-3 py-2.5 rounded-lg mb-1"
                  :class="
                    p.id === section
                      ? 'bg-primary-500/10 text-primary-500 font-semibold'
                      : 'hover:bg-neutral-500/10 opacity-75'
                  "
                >
                  <i class="ti text-base" :class="'ti-' + p.icon" />{{ p.title }}
                </button>
              </template>
            </template>
          </div>
        </aside>
        <main class="min-w-0 relative flex flex-col">
          <div class="region-drag shrink-0 h-11" />
          <button
            class="absolute top-7 right-6 flex items-center flex-col text-[10px] opacity-60 hover:opacity-100 cursor-pointer region-no-drag"
            aria-label="Close settings"
            @click="section = undefined"
          >
            <i class="ti ti-x border app-border rounded-full text-lg p-2 mb-1" />ESC
          </button>
          <div class="min-h-0 overflow-y-auto flex-1" :key="section">
            <div class="content max-w-[780px] pb-16">
              <h1 class="font-semibold text-2xl tracking-tight mb-1">{{ current?.title }}</h1>
              <p class="mb-9">{{ current?.description }}</p>
              <DesktopUpdates v-if="section === 'updates' && hasUpdates" settings />
              <template v-if="section === 'general'">
                <h2>Data grid</h2>
                <label
                  >Default rows per page
                  <Select
                    size="small"
                    v-model="prefs.pageSize"
                    :options="[25, 50, 100, 200, 500, 1000]"
                /></label>
                <h2>SQL editor</h2>
                <label
                  >Font size
                  <Select
                    size="small"
                    v-model="prefs.fontSize"
                    :options="[12, 13, 14, 15, 16, 18, 20]"
                /></label>
                <label>Inline query actions <ToggleSwitch v-model="prefs.inline" /></label>
              </template>
              <template v-if="section === 'privacy'">
                <h2>On this device</h2>
                <label
                  ><span
                    >Query history<small
                      >Keep up to 250 recent queries. SQL text may contain private values. Bound
                      parameters are excluded.</small
                    ></span
                  ><ToggleSwitch v-model="prefs.history"
                /></label>
                <label v-if="agent.available"
                  ><span
                    >Save new chats<small
                      >Store conversations, drafts, shared attachments and displayed results locally
                      by workspace and account. Turning this off makes new chats temporary. Existing
                      chats are kept.</small
                    ></span
                  ><ToggleSwitch v-model="ai.save"
                /></label>
                <h2>Sensitive data</h2>
                <label
                  ><span
                    >Data masking<small
                      >Mask matching columns in SQL grids, clipboard copies, result exports and new
                      agent row samples. Pauses query history. Existing chats, SQL text, nested
                      values, errors and backups may contain sensitive data.</small
                    ></span
                  ><ToggleSwitch v-model="prefs.masking"
                /></label>
                <div v-if="prefs.masking" class="pt-4">
                  Column name contains<InputText
                    size="small"
                    class="w-full mt-2"
                    v-model="prefs.sensitive"
                  />
                </div>
              </template>
              <template v-if="section === 'providers'">
                <div class="flex items-center justify-between gap-2">
                  <strong class="text-sm">Local provider</strong>
                  <button
                    type="button"
                    class="text-xs cursor-pointer flex items-center gap-1.5 rounded-lg border app-border px-3 py-1.5 disabled:opacity-50"
                    :class="
                      !agent.provider
                        ? 'bg-primary-500/10 text-primary-500'
                        : 'hover:bg-neutral-500/10'
                    "
                    :aria-pressed="!agent.provider"
                    :disabled="agent.anyRunning || agent.connecting"
                    @click="agent.changeProvider('')"
                  >
                    <i class="ti ti-power" /> No provider
                  </button>
                </div>
                <div class="grid sm:grid-cols-2 gap-3 mt-4">
                  <button
                    v-for="p in agent.providers"
                    :key="p.id"
                    type="button"
                    class="border rounded-xl flex items-center text-left gap-3 px-4 py-3.5 cursor-pointer disabled:cursor-default"
                    :class="
                      agent.provider === p.id
                        ? 'border-primary-500/70 bg-primary-500/5'
                        : 'app-border hover:bg-neutral-500/5'
                    "
                    :aria-label="'Use ' + p.name"
                    :aria-pressed="agent.provider === p.id"
                    :disabled="agent.anyRunning || agent.connecting"
                    @click="agent.changeProvider(p.id)"
                  >
                    <i
                      class="ti text-lg"
                      :class="
                        agent.provider === p.id
                          ? 'ti-circle-check-filled text-primary-500'
                          : 'ti-circle opacity-40'
                      "
                    />
                    <span class="min-w-0 flex-1"
                      ><strong class="block text-sm">{{ p.name }}</strong>
                      <span class="mono text-[11px] opacity-60">{{ p.executable }}</span></span
                    >
                    <span class="text-[11px] opacity-65">{{
                      p.detected ? 'Detected' : p.setup?.install ? 'Not installed' : 'Not found'
                    }}</span>
                  </button>
                </div>
                <p v-if="!agent.provider" class="mt-5 text-sm">
                  AI is optional. No CLI will start until you choose a provider. You can use all
                  other StarQuery features without installing one.
                </p>
                <div v-else class="border app-border rounded-xl mt-5 p-5">
                  <div class="flex items-center gap-3">
                    <i class="ti ti-terminal-2 text-xl" /><strong>{{
                      active?.name ?? 'Local CLI'
                    }}</strong>
                    <span class="ml-auto text-xs flex items-center gap-2"
                      ><i
                        class="size-2 rounded-full"
                        :class="agent.status?.signedIn ? 'bg-emerald-500' : 'bg-neutral-500'"
                      />{{
                        agent.setupStep
                          ? 'Setting up…'
                          : agent.connecting
                            ? 'Connecting…'
                            : agent.status?.signedIn
                              ? 'Connected'
                              : 'Not connected'
                      }}</span
                    >
                  </div>
                  <p v-if="agent.status" class="mt-4">
                    {{ agent.status.version }} · {{ agent.status.models.length }}
                    {{ agent.status.models.length === 1 ? 'model' : 'models' }}
                  </p>
                  <p class="mono break-all text-xs select-text mt-2">{{ agent.status?.path }}</p>
                  <ProviderSetup
                    v-if="agent.setupAction || agent.setupStep || agent.installLog"
                    :key="agent.provider"
                    class="mt-3"
                  />
                  <p
                    v-else-if="!agent.status && !agent.connecting && agent.provider === 'opencode'"
                    class="mt-3"
                  >
                    Sign in locally with <code class="mono select-text">opencode auth login</code>,
                    then reconnect.
                  </p>
                  <p
                    v-else-if="
                      agent.status?.loginHint &&
                      (!agent.status.signedIn || agent.provider === 'opencode')
                    "
                    class="mt-2"
                  >
                    {{ agent.status.loginHint }}
                  </p>
                  <p v-if="agent.provider === 'antigravity'" class="mt-2">
                    Use the Antigravity CLI (agy) with headless mode.
                  </p>
                  <div v-if="!agent.setupStep" class="mt-5 flex flex-wrap gap-2">
                    <Button
                      size="small"
                      label="Reconnect"
                      icon="ti ti-refresh"
                      :severity="agent.setupAction ? 'secondary' : undefined"
                      :loading="agent.connecting"
                      :disabled="agent.anyRunning"
                      @click="agent.connect()"
                    />
                    <Button
                      size="small"
                      label="Choose executable"
                      severity="secondary"
                      :disabled="agent.anyRunning || agent.connecting"
                      @click="agent.connect(true)"
                    />
                    <Button
                      size="small"
                      label="Auto-detect"
                      text
                      severity="secondary"
                      :disabled="agent.anyRunning || agent.connecting"
                      @click="agent.connect('auto')"
                    />
                  </div>
                </div>
                <p class="text-red-500 mt-2" v-if="agent.error">{{ agent.error }}</p>
                <p class="mt-4 text-xs">
                  Choose only a trusted executable. StarQuery remembers each provider’s path and
                  model defaults on this device. The CLI may send data to a remote model. Switching
                  providers clears full access and keeps previous replies with their original
                  provider.
                </p>
              </template>
              <template v-if="section === 'agent'">
                <h2>Model and reasoning</h2>
                <div v-if="agent.status?.signedIn" class="mt-5"><ModelPicker defaults /></div>
                <Button
                  v-else
                  class="mt-4"
                  label="Configure provider"
                  severity="secondary"
                  size="small"
                  @click="section = 'providers'"
                />
                <p class="mt-3">
                  Available models and reasoning levels come from your provider. You can change both
                  in each chat.
                </p>
                <h2>Custom instructions</h2>
                <p class="mt-4 mb-3">
                  Applied to upcoming messages in all workspaces. Leave out passwords and private
                  data.
                </p>
                <textarea
                  aria-label="Custom instructions"
                  class="w-full rounded-xl border app-border p-3 resize-y outline-primary-500"
                  v-model="ai.instructions"
                  rows="6"
                  maxlength="4000"
                  placeholder="Use PostgreSQL conventions, explain joins and answer in German…"
                />
                <div class="text-right text-xs opacity-50">{{ ai.instructions.length }} / 4000</div>
              </template>
              <template v-if="section === 'access'">
                <h2>Scope</h2>
                <label
                  ><span
                    >Workspace access for new chats<small
                      >Discover readable sources, tables, schemas, resources, interfaces and saved
                      SQL across this project. Switch to attachments only from the composer.</small
                    ></span
                  ><ToggleSwitch v-model="ai.workspace"
                /></label>
                <label
                  ><span
                    >Read open SQL editors<small
                      >Includes unsaved text. SQL literals can contain sensitive data.</small
                    ></span
                  ><ToggleSwitch v-model="ai.readEditors"
                /></label>
                <label
                  ><span
                    >Read table and result samples<small
                      >Include readable tables and open SQL results. Data masking follows Privacy
                      settings.</small
                    ></span
                  ><ToggleSwitch v-model="ai.readRows"
                /></label>
                <label
                  >Rows shared per result<Select
                    v-model="ai.sampleRows"
                    :options="[5, 10, 25, 50, 100]"
                    size="small"
                /></label>
                <label
                  ><span
                    >Interface drafts<small
                      >Read dashboard layouts, including SQL and unsaved edits. Full access can save
                      drafts automatically. Publishing stays in the editor.</small
                    ></span
                  ><ToggleSwitch v-model="ai.interfaces"
                /></label>
                <label>
                  <span
                    >Workflows<small
                      >Read and save shared workflows, run them and link them to interface buttons.
                      Linked buttons use the latest saved version. SQL execution and row sharing
                      follow the settings here.</small
                    ></span
                  >
                  <ToggleSwitch v-model="ai.workflows" />
                </label>
                <h2>Execution</h2>
                <label
                  ><span
                    >StarQuery datasource API<small
                      >Redis commands and datasource requests. Suggest asks for each call. Writes
                      require execution access below.</small
                    ></span
                  ><ToggleSwitch v-model="ai.allowApi"
                /></label>
                <label
                  ><span
                    >Local column relations<small
                      >Read and configure links for Entity Explorer. Suggest asks before changing
                      local settings.</small
                    ></span
                  ><ToggleSwitch v-model="ai.allowRelations"
                /></label>
                <label>
                  <span
                    >Allow HTTP requests<small
                      >Applies to saved endpoints and workflow steps. Suggest asks before sending.
                      Full access can send automatically. Writes also require the execution setting
                      below.</small
                    ></span
                  >
                  <ToggleSwitch v-model="ai.allowHttp" />
                </label>
                <label
                  ><span
                    >Allow SQL execution, API and workflow writes<small
                      >Suggest asks before executing. Full access can run automatically. Both
                      require write permission. Row sharing follows your sample settings.</small
                    ></span
                  ><ToggleSwitch v-model="ai.allowSql"
                /></label>
                <p class="mt-4">
                  Access changes cannot retract data already shared. Start a new chat for a separate
                  context.
                </p>
              </template>
            </div>
          </div>
        </main>
      </div>
    </template>
  </Dialog>
</template>
<style scoped>
.settings {
  grid-template-columns: clamp(210px, 26vw, 420px) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
}
.nav {
  background: rgb(120 120 130/0.055);
}
.content {
  padding-left: clamp(24px, 5vw, 76px);
  padding-right: clamp(64px, 6vw, 96px);
}
.content h2 {
  font-weight: 600;
  font-size: 15px;
  margin-top: 2rem;
  padding-bottom: 0.8rem;
  border-bottom: 1px solid var(--app-border-color);
}
.content label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 2rem;
  padding: 1.15rem 0;
  border-bottom: 1px solid var(--app-border-color);
  font-weight: 500;
}
.content label :deep(.p-toggleswitch) {
  flex-shrink: 0;
}
.content p,
.content small {
  display: block;
  opacity: 0.64;
  font-weight: 400;
  line-height: 1.65;
}
.content small {
  margin-top: 0.25rem;
  font-size: 12px;
  max-width: 31rem;
}
@media (max-width: 680px) {
  .settings {
    grid-template-columns: 155px minmax(0, 1fr);
  }
  .nav > div {
    padding-inline: 6px;
  }
  .content {
    padding: 42px 14px;
  }
  .content label {
    gap: 0.65rem;
    flex-wrap: wrap;
  }
}
.mobile .settings {
  position: relative;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
}
.mobile .settings .nav {
  border: 0;
  border-bottom: 1px solid var(--app-border-color);
}
.mobile .settings .region-drag,
.mobile .settings .nav h3,
.mobile .settings .settings-title {
  display: none;
}
.mobile .settings .nav > div:last-child {
  display: flex;
  max-width: none;
  padding: 0.5rem 3.5rem 0.5rem 0.75rem;
}
.mobile .settings .nav button {
  width: auto;
  gap: 0.375rem;
  margin: 0;
}
.mobile .settings main {
  position: static;
  min-height: 0;
}
.mobile .settings main > button {
  top: 0.5rem;
  right: 0.75rem;
  font-size: 0;
}
.mobile .settings .content {
  padding: 1.25rem 1rem 2rem;
}
.mobile .settings .content label {
  flex-wrap: nowrap;
}
</style>
