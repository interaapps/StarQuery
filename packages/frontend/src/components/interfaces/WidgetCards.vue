<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Row } from '../analysis/result-data'
import { format, type Widget } from './model'
import type { RowAction } from '../../../../types/workflows.mts'
import ActionButtons from '../workflows/ActionButtons.vue'
import { useRuntime } from './runtime'
const props = defineProps<{
  disabledAction: boolean
  item: Widget
  rows: Row[]
  field: string
  category: string
  columns: string[]
}>()
const emit = defineEmits<{
  run: [action: RowAction, row: Row]
  select: [row: Row]
  change: [row: Row, value: unknown]
}>()
const rt = useRuntime()
const groups = computed(() => {
  const map = new Map<unknown, Row[]>()
  for (const row of props.rows) {
    const key = row[props.category]
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(row)
  }
  return map
})
const dragging = ref<Row>()
const canMove = computed(
  () =>
    props.item.edit &&
    rt.writable(props.item) &&
    !rt.design.value &&
    rt.sets[props.item.id]?.meta?.some((c) => c.primaryKey) &&
    !rt.sets[props.item.id]?.meta?.some((c) => c.primaryKey && c.name === props.category),
)
function beginDrag(event: DragEvent, row: Row, index: number) {
  dragging.value = row
  event.dataTransfer?.setData('text/plain', String(index))
}
function drop(value: unknown) {
  if (dragging.value && canMove.value && value !== dragging.value[props.category])
    emit('change', dragging.value, value)
  dragging.value = undefined
}
const offset = ref(0)
const month = computed(() => {
  const first = props.rows.find((r) => !isNaN(Date.parse(String(r[props.category]))))
  const date = first
    ? new Date(String(first[props.category]).slice(0, 10) + 'T12:00:00')
    : new Date()
  const d = isNaN(+date) ? new Date() : date
  return new Date(d.getFullYear(), d.getMonth() + offset.value, 1)
})
const days = computed(() => {
  const m = month.value
  const date = (n: number) =>
    [m.getFullYear(), String(m.getMonth() + 1).padStart(2, '0'), String(n).padStart(2, '0')].join(
      '-',
    )
  return Array.from({ length: new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate() }, (_, i) =>
    props.rows.filter((row) => String(row[props.category]).startsWith(date(i + 1))),
  )
})
</script>
<template>
  <div v-if="item.kind === 'kanban'" class="flex gap-2 overflow-auto min-h-0 flex-1">
    <section
      v-for="[key, list] in groups"
      :key="String(key)"
      class="rounded-lg bg-neutral-500/10 p-2 min-w-44 flex-1 overflow-y-auto"
      @dragover.prevent
      @drop.prevent.stop="drop(key)"
    >
      <div class="font-semibold mb-2">{{ format(key) }} · {{ list.length }}</div>
      <button
        class="if-card"
        v-for="(row, i) in list"
        :key="i"
        :class="{ chosen: rt.selected[item.id] === row }"
        :draggable="canMove"
        @dragstart.stop="beginDrag($event, row, i)"
        @dragend="dragging = undefined"
        @click="emit('select', row)"
      >
        {{ format(row[field]) }}
      </button>
    </section>
  </div>
  <div v-else-if="item.kind === 'calendar'" class="overflow-auto">
    <div class="flex gap-3 justify-center items-center mb-2">
      <button class="if-btn" @click="offset--">‹</button
      >{{ month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
      }}<button class="if-btn" @click="offset++">›</button>
    </div>
    <div class="grid grid-cols-7 min-w-[400px]">
      <span
        v-for="d in ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']"
        :key="d"
        class="text-center opacity-60"
        >{{ d }}</span
      >
      <div
        v-for="(list, i) in days"
        :key="i"
        class="border app-border min-h-14 p-1"
        :style="i ? {} : { gridColumnStart: 1 + ((month.getDay() + 6) % 7) }"
      >
        {{ i + 1 }}
        <button
          v-for="(row, j) in list"
          :key="j"
          class="block truncate bg-primary-500/10 text-primary-500 rounded w-full cursor-pointer"
          @click="emit('select', row)"
        >
          {{ format(row[field]) }}
        </button>
      </div>
    </div>
  </div>
  <div
    v-else
    class="grid gap-2 overflow-auto"
    style="grid-template-columns: repeat(auto-fill, minmax(min(150px, 100%), 1fr))"
  >
    <div
      class="if-card"
      v-for="(row, i) in rows"
      :key="i"
      :class="{ chosen: rt.selected[item.id] === row }"
    >
      <button class="block cursor-pointer w-full text-left" @click="emit('select', row)">
        <img
          v-if="/^https:\/\//i.test(String(row[category]))"
          :src="String(row[category])"
          loading="lazy"
          referrerpolicy="no-referrer"
          class="h-24 w-full object-cover rounded-md mb-2"
          alt=""
        />
        <strong>{{ format(row[field]) }}</strong>
        <div
          class="opacity-60 truncate"
          v-for="c in columns.filter((x) => x !== field && x !== category).slice(0, 3)"
          :key="c"
        >
          {{ item.labels[c] || c }} · {{ format(row[c], item.formats[c]) }}
        </div>
      </button>
      <ActionButtons
        v-if="item.rowActions?.length"
        class="mt-2"
        :actions="item.rowActions"
        :disabled="disabledAction"
        @run="emit('run', $event, row)"
      />
    </div>
  </div>
</template>
