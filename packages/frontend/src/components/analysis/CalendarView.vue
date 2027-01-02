<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Select from 'primevue/select'
import Button from 'primevue/button'
import { dayOf } from './views'
import { display, type Snapshot, type Row } from './result-data'
import JsonTree from './JsonTree.vue'
const props = defineProps<{ data: Snapshot }>()
const field = ref(
  props.data.columns.find((c) => props.data.rows.slice(0, 30).some((r) => dayOf(r[c]))) ??
    props.data.columns[0],
)
const label = ref(
  props.data.columns.find((c) => /^(title|name|event|subject)$/i.test(c)) ?? props.data.columns[0],
)
const events = computed(() => {
  const map = new Map<string, Row[]>()
  let valid = 0
  for (const row of props.data.rows) {
    const key = dayOf(row[field.value])
    if (!key) continue
    const list = map.get(key) ?? []
    list.push(row)
    map.set(key, list)
    valid++
  }
  return { map, valid }
})
const selected = ref('')
const month = ref(new Date())
const iso = (date: Date) => date.toISOString().slice(0, 10)
function go(key: string) {
  selected.value = key
  month.value = new Date(key.slice(0, 7) + '-01T00:00:00Z')
}
watch(field, () => go([...events.value.map.keys()].sort()[0] ?? iso(new Date())), {
  immediate: true,
})
function step(n: number) {
  const d = new Date(month.value)
  d.setUTCMonth(d.getUTCMonth() + n)
  go(iso(d))
}
const days = computed(() =>
  Array.from({ length: 42 }, (_, i) => {
    const d = new Date(month.value)
    d.setUTCDate(i + 1 - ((d.getUTCDay() + 6) % 7))
    const key = iso(d)
    return {
      key,
      day: d.getUTCDate(),
      current: d.getUTCMonth() === month.value.getUTCMonth(),
      rows: events.value.map.get(key) ?? [],
    }
  }),
)
</script>
<template>
  <div class="flex flex-wrap gap-2 items-center text-xs mb-3">
    Date
    <Select size="small" aria-label="Date column" v-model="field" :options="data.columns" /> Label
    <Select size="small" aria-label="Event label" v-model="label" :options="data.columns" />
    <span class="opacity-65"
      >{{ events.valid }} / {{ data.rows.length }} rows · ISO dates or Unix time (UTC)</span
    >
  </div>
  <div class="flex items-center gap-2 mb-2">
    <Button
      size="small"
      text
      icon="ti ti-chevron-left"
      aria-label="Previous month"
      @click="step(-1)"
    />
    <span class="text-sm font-bold">{{
      month.toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })
    }}</span>
    <Button size="small" text icon="ti ti-chevron-right" aria-label="Next month" @click="step(1)" />
    <Button size="small" text label="Today" @click="go(iso(new Date()))" />
  </div>
  <div class="grid md:grid-cols-[minmax(0,1fr)_16rem] gap-3 text-xs">
    <div class="grid grid-cols-7 border-l border-t app-border">
      <div
        v-for="d in ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']"
        :key="d"
        class="p-1 text-center opacity-60 border-b border-r app-border"
      >
        {{ d }}
      </div>
      <button
        v-for="day in days"
        :key="day.key"
        class="flex flex-col p-1 min-w-0 border-b border-r app-border h-[8vh] min-h-14 hover:bg-primary-500/10"
        :class="{ 'opacity-45': !day.current, 'bg-primary-500/15': day.key === selected }"
        @click="selected = day.key"
      >
        <span>{{ day.day }}</span>
        <span
          v-if="day.rows.length"
          class="text-primary-500 truncate w-full text-left font-semibold"
          >{{ display(day.rows[0][label]) }}</span
        >
        <span v-if="day.rows.length > 1" class="opacity-70">+{{ day.rows.length - 1 }}</span>
      </button>
    </div>
    <section class="overflow-auto max-h-[52vh] break-all">
      <h3 class="font-semibold mb-2">{{ selected }}</h3>
      <p v-if="!events.map.has(selected)" class="opacity-60">No events on this day</p>
      <div v-for="(r, i) in events.map.get(selected)" :key="i" class="py-2 border-t app-border">
        <JsonTree :value="r" />
      </div>
    </section>
  </div>
</template>
