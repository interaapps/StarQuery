<script setup lang="ts">
import { computed, ref } from 'vue'
import { library, make, moveWidget, type Kind, type Widget } from './model'
import { useRuntime } from './runtime'
import WidgetBody from './WidgetBody.vue'
const props = defineProps<{ parent: string; selected: string }>()
const emit = defineEmits<{
  select: [id: string]
  navigate: [id: string]
  duplicate: [item: Widget]
  remove: [item: Widget]
}>()
const rt = useRuntime(),
  design = rt.design
const list = computed(() => rt.page.value.widgets.filter((w) => w.parent === props.parent))
const drag = 'application/x-starquery-widget'
const over = ref('')
function hover(e: DragEvent, id: string) {
  if (!design.value || !e.dataTransfer?.types.includes(drag)) return
  e.preventDefault()
  e.stopPropagation()
  over.value = id
}
function drop(e: DragEvent, before?: Widget) {
  over.value = ''
  const data = e.dataTransfer?.getData(drag)
  if (!design.value || !data) return
  e.preventDefault()
  e.stopPropagation()
  const item =
    rt.widget(data) ??
    (Object.prototype.hasOwnProperty.call(library, data) ? make(data as Kind) : undefined)
  if (!item) return
  moveWidget(rt.page.value, item, before, props.parent)
  emit('select', item.id)
}
function resize(e: PointerEvent, w: Widget) {
  const handle = e.currentTarget as HTMLElement
  const grid = handle.parentElement!.parentElement!
  const width = w.width,
    height = w.height
  handle.setPointerCapture(e.pointerId)
  handle.onpointermove = (move) => {
    w.width = Math.min(
      12,
      Math.max(1, width + Math.round(((move.clientX - e.clientX) * 12) / (grid.clientWidth + 12))),
    )
    w.height = Math.min(24, Math.max(1, height + Math.round((move.clientY - e.clientY) / 52)))
  }
  handle.onlostpointercapture = () => {
    handle.onpointermove = null
  }
}
</script>
<template>
  <div
    class="if-grid"
    @dragover="hover($event, 'end')"
    @dragleave.self="over = ''"
    @drop="drop($event)"
  >
    <section
      v-for="w in list"
      :key="w.id"
      class="if-widget"
      :style="{ gridColumn: 'span ' + w.width, gridRow: 'span ' + w.height }"
      :class="{ active: design && selected === w.id, over: over === w.id, compact: w.height < 3 }"
      @click.stop="design && emit('select', w.id)"
      @dragover="hover($event, w.id)"
      @dragleave="over = ''"
      @drop="drop($event, w)"
    >
      <header
        v-if="design || (w.kind !== 'button' && w.title)"
        class="flex shrink-0 items-center gap-1"
      >
        <button
          v-if="design"
          class="if-icon cursor-grab"
          draggable="true"
          title="Drag to move"
          @dragstart.stop="$event.dataTransfer?.setData(drag, w.id)"
        >
          <i class="ti ti-grip-vertical" />
        </button>
        <strong class="truncate flex-1">{{ w.title }}</strong>
        <template v-if="design && w.id === selected">
          <button class="if-icon" title="Duplicate" @click.stop="emit('duplicate', w)">
            <i class="ti ti-copy" />
          </button>
          <button class="if-icon" title="Remove" @click.stop="emit('remove', w)">
            <i class="ti ti-x" />
          </button>
        </template>
      </header>
      <div class="overflow-auto" v-if="w.kind === 'group'">
        <CanvasGrid
          :parent="w.id"
          :selected="selected"
          @select="emit('select', $event)"
          @navigate="emit('navigate', $event)"
          @duplicate="emit('duplicate', $event)"
          @remove="emit('remove', $event)"
        />
      </div>
      <WidgetBody v-else :item="w" @navigate="emit('navigate', $event)" />
      <button
        v-if="design"
        class="if-resize"
        title="Resize component"
        @pointerdown.stop.prevent="resize($event, w)"
      >
        <i class="ti ti-grip-horizontal" />
      </button>
    </section>
    <div
      v-if="design"
      class="if-drop"
      :class="{ over: over === 'end', empty: !list.length }"
      @dragleave="over = ''"
    >
      <i class="ti ti-square-rounded-plus text-lg" />
      {{
        list.length ? 'Drop here to append' : 'Drag components here or click a component to add it'
      }}
    </div>
  </div>
</template>
