<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import Drawer from 'primevue/drawer'
import Button from 'primevue/button'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useAuthStore } from '@/stores/auth-store'
import { clearEntities, entity, exploring, followed } from '@/services/entities'
import { preferences, displayRow, sensitive } from '@/services/preferences'
import { createBackendClient } from '@/services/backend-api'
import { canAccess, sourceContext, openTable, openSource } from '@/services/workspace-actions'
import {
  columnRelations,
  columnScope,
  readSettings,
  relationKind,
  resolveRelation,
} from '../table/column-settings'
import { provideColumnRelations } from '../table/use-column-relations'
import { lookupFilter } from '@/datasources/shared-sql/relations'
import { browseSchema } from '@/datasources/shared-sql/lookup-literal'
import type { DataSourceRecord } from '@/types/workspace'
import { display, type Row } from './result-data'
import LookupForm from './LookupForm.vue'
import JsonTree from './JsonTree.vue'
const ws = useWorkspaceStore(),
  auth = useAuthStore()
provideColumnRelations(() => entity.value?.data)
watch(
  () => [
    ws.currentServerId,
    ws.currentServer?.url,
    ws.currentProjectId,
    auth.currentUser?.id,
    preferences.value.masking,
    preferences.value.sensitive,
  ],
  clearEntities,
  { flush: 'sync' },
)
const sources = computed(() =>
  ws.dataSources.filter(
    (s) => s.projectId === ws.currentProjectId && canAccess(s, relationKind(s.type) === 'sql'),
  ),
)
type Target = {
  source: DataSourceRecord
  path: string
  filter?: string
  label: string
  origin: string
}
const revision = ref(0)
const targets = computed(() => {
  const e = entity.value
  const out: Target[] = []
  if (!e) return out
  const data = e.data
  const current = sources.value.find((s) => s.id === data?.sourceId)
  function add(t: Target) {
    if (!out.some((x) => x.source.id === t.source.id && x.path === t.path && x.filter === t.filter))
      out.push(t)
  }
  function sql(
    source: DataSourceRecord,
    from: string[],
    path: string,
    to: string[],
    origin: string,
  ) {
    if (
      [...from, ...to].some(sensitive) ||
      from.some((k) => !Object.prototype.hasOwnProperty.call(e!.row, k) || e!.row[k] == null)
    )
      return
    try {
      const filter = lookupFilter(
        source.type,
        to,
        from.map((k) => e!.row[k]),
      )
      add({ source, path, filter, label: path + ' · ' + filter, origin })
    } catch {
      /* Unsupported key values cannot form a filter. */
    }
  }
  if (current && data)
    for (const link of e.links) {
      if (link.table === data.tableName)
        sql(current, link.columns, link.referencedTable, link.referencedColumns, 'References')
      if (link.referencedTable === data.tableName)
        sql(current, link.referencedColumns, link.table, link.columns, 'Referenced by')
    }
  let settings = e.settings
  if (data) {
    void revision.value
    try {
      settings = readSettings(columnScope(data, auth.currentUser?.id, e.schema))
    } catch {
      settings = []
    }
  }
  for (const setting of settings)
    for (const link of columnRelations(setting)) {
      const source = sources.value.find((s) => s.id === link.sourceId && s.type === link.sourceType)
      if (!source || (link.field && sensitive(link.field))) continue
      const result = resolveRelation(link, setting.field, e.row, sensitive)
      if (!result) continue
      if (relationKind(source.type) === 'sql') {
        try {
          add({
            source,
            path: result.path,
            filter: lookupFilter(source.type, [link.field!], [result.value]),
            label: result.label,
            origin: setting.field,
          })
        } catch {
          continue
        }
      } else add({ source, ...result, origin: setting.field })
    }
  // Also follow a local link in reverse when it maps a simple SQL key.
  if (data && current)
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!
      if (!key.startsWith('starquery.columns.v1.')) continue
      try {
        const parts = JSON.parse(key.slice('starquery.columns.v1.'.length))
        const source = sources.value.find(
          (s) => s.id === parts[4] && relationKind(s.type) === 'sql',
        )
        if (!source) continue
        const scope = columnScope(
          { ...data, sourceId: source.id, tableName: parts[6] },
          auth.currentUser?.id,
          browseSchema(source.type, source.config.schema),
        )
        if (key !== scope) continue
        for (const c of readSettings(key))
          for (const link of columnRelations(c))
            if (
              link.sourceId === current.id &&
              link.sourceType === current.type &&
              link.target === data.tableName &&
              link.field &&
              !link.valuePath
            )
              sql(source, [link.field], parts[6], [c.field], 'Local · referenced by')
      } catch {
        continue
      }
    }
  return out
})
const previews = ref<
  Record<number, { busy?: boolean; error?: string; rows?: Row[]; total?: number }>
>({})
let controller = new AbortController()
function reset() {
  controller.abort()
  controller = new AbortController()
  previews.value = {}
}
watch([entity, exploring, targets], reset, { flush: 'sync' })
watch(exploring, (visible) => {
  if (visible) revision.value++
})
onBeforeUnmount(() => controller.abort())
function open(t: Target) {
  const ctx = sourceContext(t.source)
  if (!ctx || !sources.value.includes(t.source)) return
  if (relationKind(t.source.type) === 'sql') openTable(ctx, t.path, t.filter)
  else openSource(t.source, 'browse', t.path, t.filter)
  exploring.value = false
}
async function preview(t: Target, i: number) {
  const ctx = sourceContext(t.source)
  if (!ctx || !sources.value.includes(t.source)) return
  const client = createBackendClient(ctx.serverUrl)
  const base =
    '/api/projects/' +
    encodeURIComponent(ctx.projectId) +
    '/sources/' +
    encodeURIComponent(ctx.sourceId)
  const { signal } = controller
  const opts = { signal, timeout: 15000 }
  previews.value[i] = { busy: true }
  try {
    let rows: Row[] = [],
      total: number | undefined
    if (relationKind(t.source.type) === 'sql') {
      const { data } = await client.get(base + '/tables/' + encodeURIComponent(t.path) + '/rows', {
        ...opts,
        params: { page: 1, pageSize: 5, where: t.filter },
      })
      rows = data.rows
      total = data.total
    } else if (t.source.type === 'mongodb') {
      const [database, collection] = t.path.split('/')
      const { data } = await client.post(
        base + '/mongodb/query',
        { database, collection, filter: JSON.parse(t.filter!), limit: 5 },
        opts,
      )
      rows = data.documents.map((d: { document: Row }) => d.document)
      total = data.total
    } else if (t.source.type === 'elasticsearch') {
      const { data } = await client.post(
        base + '/elasticsearch/search',
        { index: t.path, body: JSON.parse(t.filter!), size: 5 },
        opts,
      )
      rows = data.hits.map((d: { source: Row }) => d.source)
      total = data.total
    } else {
      const { data } = await client.get(base + '/resources', {
        ...opts,
        params: { path: t.path, limit: 5 },
      })
      const p = data.preview
      rows = p?.rows ?? (p ? [{ value: p.value ?? p.text }] : data.items)
    }
    if (!signal.aborted) previews.value[i] = { rows: rows.slice(0, 5).map(displayRow), total }
  } catch {
    if (!signal.aborted)
      previews.value[i] = { error: 'Could not load preview. Check access and relation settings.' }
  }
}
async function refresh() {
  revision.value++
  reset()
  const signal = controller.signal
  const list = targets.value
  for (const [i, t] of list.entries()) {
    if (signal.aborted) break
    if (t.source.type !== 'http') await preview(t, i)
  }
}
const identity = computed(() => {
  const e = entity.value
  if (!e) return ''
  return (e.keys.length ? e.keys : [e.column])
    .filter((k) => !sensitive(k))
    .map((k) => k + ' = ' + display(e.row[k]).slice(0, 100))
    .join(' · ')
})
</script>
<template>
  <Drawer
    position="right"
    v-model:visible="exploring"
    header="Entity Explorer"
    class="!w-[34rem] max-w-full"
  >
    <div v-if="entity" class="space-y-4 text-xs">
      <div class="flex items-center justify-between gap-2">
        <div class="min-w-0">
          <span class="opacity-60"
            >{{ entity.data?.sourceName }} · {{ entity.data?.tableName || 'Result' }}</span
          >
          <p class="font-semibold mono truncate mt-1">{{ identity }}</p>
        </div>
        <Button
          size="small"
          class="shrink-0"
          :outlined="followed !== entity"
          icon="ti ti-focus-2"
          :label="followed === entity ? 'Unfollow' : 'Follow ID'"
          @click="followed = followed === entity ? undefined : entity"
        />
      </div>
      <details class="rounded-md border app-border p-3 break-all">
        <summary class="cursor-pointer">Selected row · snapshot</summary>
        <JsonTree :value="entity.row" />
      </details>
      <div class="flex justify-between items-center">
        <strong>Related resources · {{ targets.length }}</strong>
        <Button
          size="small"
          text
          :disabled="!targets.length"
          label="Refresh previews"
          icon="ti ti-refresh"
          @click="refresh"
        />
      </div>
      <p v-if="!targets.length" class="opacity-65">
        No accessible relationships for this row. Add links under Manage columns or look up a value
        below.
      </p>
      <section v-for="(t, i) in targets" :key="i" class="border app-border rounded-lg p-3">
        <div class="flex gap-1 items-center">
          <div class="min-w-0 flex-1">
            <span class="opacity-65"
              >{{ t.origin }} · {{ t.source.name }} · {{ t.source.type }}</span
            >
            <p class="mono break-all mt-1">{{ t.label }}</p>
          </div>
          <Button
            v-if="t.source.type !== 'http'"
            text
            size="small"
            :loading="previews[i]?.busy"
            label="Preview"
            @click="preview(t, i)"
          />
          <Button
            text
            size="small"
            icon="ti ti-arrow-up-right"
            aria-label="Open related resource"
            @click="open(t)"
          />
        </div>
        <p v-if="previews[i]?.error">{{ previews[i].error }}</p>
        <div v-if="previews[i]?.rows" class="max-h-60 overflow-auto break-all mt-2">
          <p class="opacity-65">
            {{ previews[i].rows?.length }} shown
            <span v-if="previews[i].total != null">of {{ previews[i].total }}</span>
          </p>
          <div v-for="(row, j) in previews[i].rows" :key="j" class="border-t app-border py-1">
            <JsonTree :value="row" />
          </div>
        </div>
      </section>
      <LookupForm
        v-if="!sensitive(entity.column)"
        :column="entity.column"
        :value="entity.row[entity.column]"
        @done="exploring = false"
      />
    </div>
  </Drawer>
</template>
