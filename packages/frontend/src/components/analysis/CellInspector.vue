<script setup lang="ts">
import { displayRow, sensitive } from '@/services/preferences'
import { languages, type ColumnSetting } from '../table/column-settings'
import ColumnLink from '../table/ColumnLink.vue'
import HighlightedCode from '../agent/HighlightedCode.vue'
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import Drawer from 'primevue/drawer'
import Button from 'primevue/button'
import { useToast } from 'primevue/usetoast'
import { useTimeAgo } from '@vueuse/core'
import JsonTree from './JsonTree.vue'
import LookupForm from './LookupForm.vue'
import { createBackendClient } from '@/services/backend-api'
import { getErrorMessage } from '@/services/error-message'
import { openTable } from '@/services/workspace-actions'
import { lookupFilter, type Relation } from '@/datasources/shared-sql/relations'
import type { SQLTableTabData } from '@/types/sql'
import { display, type Row } from './result-data'
const props = defineProps<{
  setting?: ColumnSetting
  column: string
  value: unknown
  row: Row
  links: Relation[]
  data?: SQLTableTabData
}>()
const emit = defineEmits<{ close: [] }>()
const toast = useToast()
const raw = computed(() => display(props.value))
const parsed = computed(() => {
  if (typeof props.value === 'object') return props.value
  if (/^\s*[[{]/.test(raw.value)) {
    try {
      return JSON.parse(raw.value)
    } catch {
      return null
    }
  }
  return null
})
const scalar = computed(() => {
  const v = props.value
  if (parsed.value?.$oid) return String(parsed.value.$oid)
  if (parsed.value?.$numberInt) return Number(parsed.value.$numberInt)
  return typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' ? v : null
})
const time = computed(() => {
  const text = raw.value
  const date = /^\d{4}-\d\d-\d\d([T ]|$)/.test(text)
    ? new Date(text)
    : /^\d{10}(\d{3})?$/.test(text) && /time|date|_at$/i.test(props.column)
      ? new Date(Number(text) * (text.length === 10 ? 1000 : 1))
      : null
  return date && Number.isFinite(date.getTime()) ? date : null
})
const ago = useTimeAgo(computed(() => time.value ?? 0))
const image = computed(() => {
  if (/^data:image\/(png|jpeg|gif|webp);base64,[a-zA-Z0-9+/=]+$/i.test(raw.value)) return raw.value
  const bytes = parsed.value?.type === 'Buffer' ? parsed.value.data : undefined
  if (
    !Array.isArray(bytes) ||
    bytes.length > 5000000 ||
    !bytes.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
  )
    return null
  const mime = bytes[0] === 137 ? 'png' : bytes[0] === 255 ? 'jpeg' : bytes[0] === 71 ? 'gif' : null
  if (mime) {
    let binary = ''
    for (let i = 0; i < bytes.length; i += 8192)
      binary += String.fromCharCode(...bytes.slice(i, i + 8192))
    return 'data:image/' + mime + ';base64,' + btoa(binary)
  }
  return null
})
const point = computed(() => {
  const geometry = parsed.value?.geometry ?? parsed.value
  const coords = geometry?.coordinates
  if (
    geometry?.type === 'Point' &&
    Array.isArray(coords) &&
    coords.length >= 2 &&
    coords.every(Number.isFinite) &&
    Math.abs(coords[0]) <= 180 &&
    Math.abs(coords[1]) <= 90
  )
    return coords
  return null
})
const markdown = ref('')
const language = computed(() =>
  !sensitive(props.column) && props.value != null ? props.setting?.language : undefined,
)
const preview = ref(!language.value)
watch(
  raw,
  async (value) => {
    if (value.length > 100000 || !/^#{1,6} |^[-*] |\*\*.+\*\*/m.test(value)) return
    const { default: MarkdownIt } = await import('markdown-it')
    markdown.value = new MarkdownIt({ html: false, linkify: false })
      .disable(['image', 'link', 'autolink'])
      .render(value)
  },
  { immediate: true },
)
async function copy() {
  try {
    await navigator.clipboard.writeText(raw.value)
    toast.add({ severity: 'success', summary: 'Value copied', life: 1400 })
  } catch {
    toast.add({ severity: 'error', summary: 'Clipboard unavailable', life: 2500 })
  }
}
const target = ref<{ name: string; filter: string; rows: Row[] }>()
const error = ref('')
const loading = ref(false)
let request: AbortController | undefined
async function follow(link: Relation) {
  const data = props.data
  if (!data?.sourceType) return
  request?.abort()
  const controller = (request = new AbortController())
  loading.value = true
  error.value = ''
  target.value = undefined
  try {
    const filter = lookupFilter(
      data.sourceType,
      link.referencedColumns,
      link.columns.map((c) => props.row[c]),
    )
    const name = link.referencedTable
    const response = await createBackendClient(data.serverUrl).get<{ rows: Row[] }>(
      `/api/projects/${data.projectId}/sources/${data.sourceId}/tables/${encodeURIComponent(name)}/rows`,
      { params: { where: filter, page: 1, pageSize: 5 }, signal: controller.signal },
    )
    target.value = { name, filter, rows: response.data.rows.map(displayRow) }
  } catch (e) {
    if (!controller.signal.aborted) error.value = getErrorMessage(e, 'Lookup failed')
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}
onBeforeUnmount(() => request?.abort())
if (props.links.length === 1 && props.value != null) void follow(props.links[0])
function openRelated() {
  if (!props.data || !target.value) return
  openTable(props.data, target.value.name, target.value.filter)
  emit('close')
}
</script>
<template>
  <Drawer
    position="right"
    :visible="true"
    :header="column"
    class="!w-[28rem] max-w-full"
    @update:visible="emit('close')"
  >
    <div class="flex items-center justify-between mb-3">
      <span class="text-xs mono opacity-60">{{
        language
          ? languages[language]
          : value == null
            ? 'NULL'
            : time
              ? 'Timestamp'
              : image
                ? 'Image'
                : point
                  ? 'GeoJSON'
                  : parsed
                    ? 'JSON'
                    : markdown
                      ? 'Markdown'
                      : typeof value
      }}</span>
      <div class="flex gap-1">
        <Button
          v-if="parsed || markdown || image"
          size="small"
          text
          severity="secondary"
          :label="preview ? 'Raw' : 'Preview'"
          @click="preview = !preview"
        />
        <Button
          text
          size="small"
          severity="secondary"
          icon="ti ti-copy"
          label="Copy"
          @click="copy"
        />
      </div>
    </div>
    <div class="max-h-[42vh] overflow-auto rounded-md border app-border p-3 break-words">
      <img v-if="preview && image" :src="image" alt="Cell preview" />
      <template v-else-if="preview && parsed">
        <a
          v-if="point"
          target="_blank"
          rel="noopener noreferrer"
          class="text-primary-500 text-sm"
          :href="
            'https://www.openstreetmap.org/?mlat=' +
            point[1] +
            '&mlon=' +
            point[0] +
            '#map=15/' +
            point[1] +
            '/' +
            point[0]
          "
          >Open point on map ↗</a
        >
        <div class="mono text-xs leading-5"><JsonTree :value="parsed" /></div>
      </template>
      <div v-else-if="preview && markdown" class="markdown text-sm" v-html="markdown" />
      <HighlightedCode
        v-else-if="language"
        :lang="language"
        :code="raw"
        class="!p-0 !bg-transparent"
      />
      <a
        v-else-if="/^https?:\/\/[^\s]+$/i.test(raw)"
        target="_blank"
        rel="noopener noreferrer"
        :href="raw"
        class="text-primary-500 break-all text-sm"
        >{{ raw }} ↗</a
      >
      <pre v-else class="mono text-xs whitespace-pre-wrap break-all">{{ raw }}</pre>
    </div>
    <ColumnLink
      v-if="setting?.relation"
      :link="setting.relation"
      :column="column"
      :row="row"
      expanded
      @opened="emit('close')"
    />
    <div v-if="time" class="text-sm space-y-1 mt-3">
      <p>{{ time.toLocaleString() }} · {{ ago }}</p>
      <p class="opacity-60 mono text-xs">{{ time.toISOString() }}</p>
    </div>
    <div v-if="links.length && data" class="mt-4 border-t app-border pt-4">
      <div class="text-sm font-semibold">Related record</div>
      <Button
        v-for="link in links"
        :key="link.name"
        text
        size="small"
        icon="ti ti-link"
        :label="link.referencedTable + ' · ' + link.referencedColumns.join(', ')"
        @click="follow(link)"
      />
      <div class="text-xs opacity-70" v-if="error || loading">{{ error || 'Loading…' }}</div>
      <template v-if="target">
        <p v-if="!target.rows.length" class="text-xs opacity-60">No matching record</p>
        <div
          v-for="(record, i) in target.rows"
          :key="i"
          class="mono text-xs border-y app-border py-2"
        >
          <JsonTree :value="record" />
        </div>
        <Button
          size="small"
          severity="secondary"
          text
          label="Open table"
          icon="ti ti-arrow-up-right"
          @click="openRelated"
        />
      </template>
    </div>
    <LookupForm
      v-if="(scalar !== null || parsed) && !image && !sensitive(column)"
      :column="column"
      :value="scalar ?? parsed"
      @done="emit('close')"
    />
  </Drawer>
</template>
<style scoped>
.markdown :deep(:is(h1, h2, h3)) {
  font-size: 1.15em;
  font-weight: 600;
  margin-bottom: 0.6em;
}
.markdown :deep(ul) {
  list-style: disc;
  padding-left: 1rem;
}
.markdown :deep(pre) {
  white-space: pre-wrap;
}
</style>
