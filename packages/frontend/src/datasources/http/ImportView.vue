<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import type { HttpConfig } from '../../../../types/http.mts'
import EndpointGroup from './EndpointGroup.vue'
import HttpMethod from './HttpMethod.vue'
import { groupEndpoints } from './groups'
import type { importOpenApi } from './openapi'
const props = defineProps<{ config: HttpConfig }>()
const emit = defineEmits<{ imported: [index: number] }>()
const spec = ref(''),
  error = ref(''),
  search = ref(''),
  replace = ref(false)
const parsed = shallowRef<ReturnType<typeof importOpenApi>>()
const selected = ref<string[]>([])
const matches = computed(() => groupEndpoints(parsed.value?.endpoints ?? [], search.value))
const existing = computed(() => new Set(props.config.endpoints.map((e) => e.id)))
const chosen = computed(
  () =>
    parsed.value?.endpoints.filter(
      (ep) => selected.value.includes(ep.id) && (replace.value || !existing.value.has(ep.id)),
    ) ?? [],
)
async function load(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return
  if (file.size > 8 * 1024 * 1024) {
    error.value = 'Specification exceeds 8 MiB.'
    return
  }
  spec.value = await file.text()
  await preview()
}
async function preview() {
  error.value = ''
  try {
    const { importOpenApi } = await import('./openapi')
    parsed.value = importOpenApi(spec.value)
    selected.value = parsed.value.endpoints.map((e) => e.id)
  } catch (e) {
    error.value = (e as Error).message
  }
}
function apply() {
  const c = props.config,
    doc = parsed.value
  if (!doc || !chosen.value.length) return
  if (!c.baseUrl) c.baseUrl = doc.baseUrl
  if (!c.endpoints.length && c.authType === 'none') {
    c.authType = doc.authType
    c.authName = doc.authName
  }
  const ops = chosen.value
  const byId = new Map(c.endpoints.map((e) => [e.id, e]))
  for (const ep of ops) byId.set(ep.id, ep)
  c.endpoints = [...byId.values()]
  emit(
    'imported',
    c.endpoints.findIndex((e) => e.id === ops[0].id),
  )
}
</script>
<template>
  <template v-if="!parsed">
    <label
      >OpenAPI 3.x or Swagger 2.0 · JSON / YAML
      <input type="file" accept=".json,.yaml,.yml" @change="load" />
    </label>
    <label
      >Or paste a specification
      <textarea class="font-mono" v-model="spec" rows="8" placeholder="openapi: 3.0.3" />
    </label>
    <small>Parsed on this device. References must be in the same file.</small>
    <p v-if="error" class="if-danger whitespace-pre-wrap break-all">{{ error }}</p>
    <button class="if-btn justify-self-start" :disabled="!spec.trim()" @click="preview">
      Preview endpoints
    </button>
  </template>
  <template v-else>
    <strong
      >{{ parsed.endpoints.length }}
      {{ parsed.endpoints.length === 1 ? 'endpoint' : 'endpoints' }} ·
      {{ config.baseUrl || parsed.baseUrl || 'No server URL' }}</strong
    >
    <small v-if="parsed.baseUrl && config.baseUrl && config.baseUrl !== parsed.baseUrl"
      >Keeping the current server instead of {{ parsed.baseUrl }}.</small
    >
    <small v-for="note in parsed.warnings" :key="note">{{ note }}</small>
    <div class="flex gap-2">
      <input v-model="search" placeholder="Filter by group, name, method or path" />
      <button
        class="if-btn whitespace-nowrap"
        @click="selected = matches.flatMap((g) => g.items.map((e) => e.id))"
      >
        Select filtered
      </button>
      <button class="if-btn" @click="selected = []">Clear</button>
    </div>
    <div class="overflow-auto max-h-60 rounded-lg border app-border p-3 grid gap-2">
      <EndpointGroup
        v-for="{ label, items } in matches"
        :key="label"
        :label="label"
        :count="items.length"
        :search="search"
      >
        <label v-for="ep in items" :key="ep.id" class="if-check py-1 px-2">
          <input
            type="checkbox"
            v-model="selected"
            :value="ep.id"
            :disabled="existing.has(ep.id) && !replace"
          />
          <HttpMethod :method="ep.method" />
          <code>{{ ep.path }}</code>
          <span v-if="ep.name !== ep.path">{{ ep.name }}</span>
          <small v-if="existing.has(ep.id)">Existing ID</small>
        </label>
      </EndpointGroup>
      <small v-if="!matches.length">No matches</small>
    </div>
    <label v-if="existing.size" class="if-check"
      ><input type="checkbox" v-model="replace" />Replace selected endpoints with matching IDs,
      including local edits</label
    >
    <div class="flex justify-between">
      <button class="if-btn" @click="parsed = undefined">Back</button>
      <button class="if-btn if-primary" :disabled="!chosen.length" @click="apply">
        Import {{ chosen.length }} {{ chosen.length === 1 ? 'endpoint' : 'endpoints' }}
      </button>
    </div>
  </template>
</template>
