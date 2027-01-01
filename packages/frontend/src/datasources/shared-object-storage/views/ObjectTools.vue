<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Select from 'primevue/select'
import { createBackendClient } from '@/services/backend-api'
import { confirmProduction } from '@/services/production'
import { getErrorMessage } from '@/services/error-message'
import type { DataSourceBrowserTabData, DataSourceResourceItem } from '@/types/datasources'
const props = defineProps<{
  data: DataSourceBrowserTabData
  items: DataSourceResourceItem[]
  path: string
  canWrite: boolean
}>()
const emit = defineEmits<{ select: [item: DataSourceResourceItem]; refresh: [] }>()
type Version = {
  versionId: string
  lastModified: string
  etag: string
  size: number
  deleted: boolean
  latest: boolean
}
type Preview = { image?: string; lines?: string[]; message?: string }
const client = createBackendClient(props.data.serverUrl)
const base =
  '/api/projects/' + props.data.projectId + '/sources/' + props.data.sourceId + '/resources/'
const image = /\.(png|jpe?g|gif|webp|avif|bmp)$/i
const images = computed(() =>
  props.items.filter((item) => item.kind === 'item' && image.test(item.name)),
)
const mode = ref(''),
  page = ref(0),
  busy = ref(false),
  error = ref(''),
  confirming = ref(false)
const versions = ref<Version[]>([]),
  truncated = ref(false),
  left = ref(''),
  right = ref('')
const choices = computed(() =>
  versions.value
    .filter((v) => !v.deleted)
    .map((v) => ({
      label:
        (v.latest ? 'Current · ' : '') +
        new Date(v.lastModified).toLocaleString() +
        ' · ' +
        v.versionId.slice(0, 8),
      value: v.versionId,
    })),
)
const current = computed(() => images.value.slice(page.value * 8, page.value * 8 + 8))
const previews = ref<Record<string, Preview>>(Object.create(null))
let controller: AbortController | undefined
function clear() {
  controller?.abort()
  for (const entry of Object.values(previews.value))
    if (entry.image) URL.revokeObjectURL(entry.image)
  previews.value = Object.create(null)
  confirming.value = false
}
onBeforeUnmount(clear)
async function preview(path: string, size: number, signal: AbortSignal, versionId?: string) {
  const key = versionId ?? path
  const isImage = image.test(path)
  if (
    !isImage &&
    !/\.(jsonl?|txt|csv|xml|md|log|html|yaml|yml|sql|ts|js|css|toml|svg)$/i.test(path)
  ) {
    previews.value[key] = { message: 'Binary object · compare metadata' }
    return
  }
  if (size > (isImage ? 8 * 1024 * 1024 : 256 * 1024)) {
    previews.value[key] = { message: 'Too large to preview' }
    return
  }
  try {
    const { data } = await client.get<Blob>(base + 'download', {
      params: { path, versionId, preview: true },
      responseType: 'blob',
      signal,
    })
    const lines = isImage ? undefined : (await data.text()).split(/\r?\n/).slice(0, 500)
    if (!signal.aborted)
      previews.value[key] = isImage ? { image: URL.createObjectURL(data) } : { lines }
  } catch {
    if (!signal.aborted) previews.value[key] = { message: 'Preview unavailable' }
  }
}
watch([mode, page, left, right], () => {
  clear()
  const { signal } = (controller = new AbortController())
  if (mode.value === 'Gallery') {
    for (const item of current.value) void preview(item.path, Number(item.metadata?.size), signal)
  } else if (mode.value === 'Versions') {
    for (const id of new Set([left.value, right.value])) {
      const v = versions.value.find((item) => item.versionId === id)
      if (v) void preview(props.path, v.size, signal, id)
    }
  }
})
async function load() {
  mode.value = 'Versions'
  busy.value = true
  error.value = ''
  versions.value = []
  left.value = ''
  right.value = ''
  try {
    const { data } = await client.post(base + 'versions', { path: props.path })
    versions.value = data.versions
    truncated.value = data.truncated
    left.value = choices.value[1]?.value ?? choices.value[0]?.value ?? ''
    right.value = choices.value[0]?.value ?? ''
  } catch (e) {
    error.value = getErrorMessage(e, 'Could not list versions')
  } finally {
    busy.value = false
  }
}
async function restore() {
  const path = props.path,
    versionId = left.value
  if (
    !props.canWrite ||
    !versionId ||
    !(await confirmProduction(props.data, 'Restore this object version?', path + ' · ' + versionId))
  )
    return
  busy.value = true
  try {
    await client.post(base + 'versions', { path, versionId, action: 'restore' })
    confirming.value = false
    await load()
    emit('refresh')
  } catch (e) {
    error.value = getErrorMessage(e, 'Restore failed')
  } finally {
    busy.value = false
  }
}
function select(item: DataSourceResourceItem) {
  mode.value = ''
  emit('select', item)
}
function gallery() {
  error.value = ''
  page.value = 0
  mode.value = 'Gallery'
}
const selected = computed(() =>
  [left.value, right.value].map((id) => versions.value.find((v) => v.versionId === id)),
)
</script>
<template>
  <Button
    v-if="images.length"
    text
    severity="secondary"
    size="small"
    icon="ti ti-photo"
    aria-label="Gallery"
    v-tooltip.bottom="'Gallery'"
    @click="gallery"
  />
  <Button
    v-if="path"
    text
    severity="secondary"
    size="small"
    icon="ti ti-history"
    aria-label="Versions"
    v-tooltip.bottom="'Versions'"
    @click="load"
  />
  <Dialog
    modal
    :visible="!!mode"
    :header="mode"
    class="w-[56rem] max-w-[94vw]"
    @update:visible="mode = ''"
  >
    <template v-if="mode === 'Gallery'">
      <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
        <button
          v-for="item in current"
          :key="item.path"
          class="border rounded app-border text-left overflow-hidden hover:border-primary-500"
          @click="select(item)"
        >
          <img
            v-if="previews[item.path]?.image"
            :src="previews[item.path].image"
            :alt="item.name"
            class="h-36 w-full object-contain"
          />
          <div v-else class="grid place-items-center h-36 text-xs opacity-70">
            {{ previews[item.path]?.message ?? 'Loading…' }}
          </div>
          <div class="truncate p-2 text-xs mono">{{ item.name }}</div>
        </button>
      </div>
      <div class="flex justify-end gap-3 mt-4 items-center text-xs">
        <span>{{ images.length }} images in loaded files</span>
        <Button
          text
          severity="secondary"
          icon="ti ti-arrow-left"
          aria-label="Previous"
          :disabled="page === 0"
          @click="page--"
        />
        <Button
          text
          severity="secondary"
          icon="ti ti-arrow-right"
          aria-label="Next"
          :disabled="(page + 1) * 8 >= images.length"
          @click="page++"
        />
      </div>
    </template>
    <template v-if="mode === 'Versions'">
      <div class="text-sm mono truncate mb-3">{{ path }}</div>
      <p v-if="busy" class="text-sm opacity-65">Loading…</p>
      <p v-else-if="choices.length < 2" class="text-sm opacity-65">
        No previous content versions are available.
      </p>
      <template v-else>
        <div class="grid grid-cols-2 gap-3">
          <Select
            size="small"
            v-model="left"
            :options="choices"
            option-label="label"
            option-value="value"
            aria-label="Source version"
          />
          <Select
            size="small"
            v-model="right"
            :options="choices"
            option-label="label"
            option-value="value"
            aria-label="Comparison version"
          />
          <div v-for="(v, i) in selected" :key="i" class="min-w-0 text-xs space-y-2">
            <template v-if="v">
              <div class="mono truncate" :title="v.versionId">
                {{ v.size.toLocaleString() }} B · {{ v.etag }}
              </div>
              <div class="border app-border rounded overflow-auto max-h-[45vh] p-2">
                <img
                  v-if="previews[v.versionId]?.image"
                  class="w-full object-contain"
                  :src="previews[v.versionId].image"
                  alt="Object version"
                />
                <pre
                  v-else-if="previews[v.versionId]?.lines"
                ><div v-for="(line,n) in previews[v.versionId].lines" :key="n" class="min-h-4 w-max min-w-full" :class="line!==previews[i?left:right]?.lines?.[n]?'bg-amber-500/15':''">{{line}}</div></pre>
                <span v-else>{{ previews[v.versionId]?.message ?? 'Loading…' }}</span>
              </div></template
            >
          </div>
        </div>
        <p class="text-xs opacity-60 mt-2">
          Text comparison by line · first 500 lines{{ truncated ? ' · first 100 versions' : '' }}
        </p>
        <div
          v-if="canWrite && !selected[0]?.latest"
          class="flex mt-4 items-center justify-between gap-3"
        >
          <span class="text-xs">{{
            confirming
              ? 'Create a new current version from the left side? Existing versions are preserved.'
              : ''
          }}</span>
          <Button
            size="small"
            :label="confirming ? 'Confirm restore' : 'Restore left version'"
            :disabled="busy"
            @click="confirming ? restore() : (confirming = true)"
          />
        </div>
      </template>
    </template>
    <p v-if="error" class="text-red-500 mt-3 text-sm">{{ error }}</p>
  </Dialog>
</template>
