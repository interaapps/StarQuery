<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import {
  linkDialog,
  openSource,
  openTable,
  sourceContext,
  canAccess,
} from '@/services/workspace-actions'
import { parseLink } from '@/services/links'
import { linkForTab, useCopyLink, pendingLink } from '@/services/link-actions'
import { isElectronDesktop } from '@/services/desktop-config'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useTabsStore } from '@/stores/tabs-store'
import { sensitive } from '@/services/preferences'
import { createBackendClient } from '@/services/backend-api'
import { supportsTableBrowser, supportsResourceBrowser } from '@/datasources/registry'
import { lookupFilter } from '@/datasources/shared-sql/relations'
import type { SQLTableDetails } from '@/types/sql'
import { useWorkflows } from '../workflows/workspace'
import { openInterface } from '../interfaces/navigation'
const copy = useCopyLink()
const ws = useWorkspaceStore(),
  tabs = useTabsStore(),
  flows = useWorkflows()
const error = ref(''),
  busy = ref(false)
const current = computed(() => linkForTab(tabs.tabs[tabs.currentTab]))
watch(
  pendingLink,
  (value) => {
    error.value = ''
    if (value) linkDialog.value = true
  },
  { immediate: true },
)
watch(linkDialog, (value) => {
  if (!value) {
    pendingLink.value = ''
    error.value = ''
  }
})
const parsed = computed(() => {
  try {
    const text = pendingLink.value.trim()
    const url = new URL(text)
    return parseLink(
      url.hash.startsWith('#sq=') && url.origin === location.origin
        ? decodeURIComponent(url.hash.slice(4))
        : text,
    )
  } catch {
    return undefined
  }
})
const source = computed(() =>
  ws.dataSources.find(
    (s) =>
      parsed.value &&
      'source' in parsed.value &&
      s.id === parsed.value.source &&
      s.projectId === parsed.value.project,
  ),
)
async function open() {
  const link = parsed.value,
    server = ws.currentServer,
    s = source.value
  if (!link || !server || busy.value) return
  if (ws.currentProjectId !== link.project) {
    error.value = 'Select the linked workspace on the correct server first.'
    return
  }
  const client = createBackendClient(server.url)
  const root = '/api/projects/' + encodeURIComponent(link.project)
  const valid = () =>
    server === ws.currentServer && link.project === ws.currentProjectId && link === parsed.value
  busy.value = true
  try {
    if (link.kind === 'workflow') {
      if (!flows.api) throw new Error()
      const items = await flows.api.list(new AbortController().signal)
      if (!valid() || !items.some((item) => item.id === link.name) || flows.run || flows.edit)
        throw new Error()
      if (flows.canEdit) flows.edit = { id: link.name }
      else flows.run = { id: link.name }
    } else if (link.kind === 'interface') {
      const { data } = await client.get<{ id: string; name: string }[]>(root + '/interfaces')
      const item = data.find((i) => i.id === link.name)
      if (!item || !valid()) throw new Error()
      openInterface(item)
    } else {
      if (!s || !canAccess(s)) throw new Error()
      const ctx = sourceContext(s)
      if (!ctx) throw new Error()
      if (link.kind === 'table') {
        if (!supportsTableBrowser(s.type)) throw new Error()
        const { data } = await client.get<SQLTableDetails>(
          root +
            '/sources/' +
            encodeURIComponent(s.id) +
            '/tables/' +
            encodeURIComponent(link.name),
        )
        if (!valid() || source.value !== s || !canAccess(s, !!link.keys)) throw new Error()
        const keys = link.keys
        if (
          keys &&
          (keys.length !== data.primaryKeys.length ||
            keys.some(([k], i) => data.primaryKeys[i] !== k || sensitive(k)))
        )
          throw new Error()
        openTable(
          ctx,
          link.name,
          keys
            ? lookupFilter(
                s.type,
                keys.map((k) => k[0]),
                keys.map((k) => k[1]),
              )
            : undefined,
        )
      } else {
        if (!supportsResourceBrowser(s.type)) throw new Error()
        openSource(s, 'browse', link.name)
      }
    }
    linkDialog.value = false
  } catch {
    error.value = 'Unavailable target. Check the workspace, permissions and key fields.'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <Dialog
    v-model:visible="linkDialog"
    modal
    header="StarQuery links"
    class="w-[30rem] max-w-[95vw]"
  >
    <div class="space-y-3 text-sm">
      <div v-if="current" class="border-b app-border pb-3">
        <p class="truncate mb-2">{{ tabs.tabs[tabs.currentTab]?.name }} · {{ current.kind }}</p>
        <Button
          size="small"
          text
          icon="ti ti-copy"
          label="Copy StarQuery link"
          @click="copy(current)"
        />
        <Button
          v-if="!isElectronDesktop()"
          size="small"
          text
          label="Copy web link"
          @click="copy(current, true)"
        />
        <p class="text-xs opacity-70">
          Links include the target name or path. Filters and SQL are excluded.
        </p>
      </div>
      <InputText
        v-model="pendingLink"
        fluid
        size="small"
        aria-label="StarQuery link"
        placeholder="starquery://open/…"
      />
      <p v-if="parsed" class="mono text-xs break-all">
        {{ parsed.kind }} · {{ source?.name }} · {{ parsed.name }}
        {{ parsed.kind === 'table' && parsed.keys ? JSON.stringify(parsed.keys) : '' }}
      </p>
      <p v-else-if="pendingLink" class="text-red-500">Invalid link.</p>
      <p v-if="error" class="text-red-500">{{ error }}</p>
      <Button
        size="small"
        label="Open in current workspace"
        :loading="busy"
        :disabled="!parsed"
        @click="open"
      />
    </div>
  </Dialog>
</template>
