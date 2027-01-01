<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { useEventListener } from '@vueuse/core'

type Option = {
  id: string
  name: string
  icon?: string
  hint?: string
  description?: string
}
const props = defineProps<{
  label: string
  value: string
  options: Option[]
  placeholder?: string
  disabled?: boolean
  search?: string
  width?: number
  compact?: boolean
  help?: string
}>()
const emit = defineEmits<{ select: [value: string] }>()
const id = useId()
const trigger = ref<HTMLButtonElement>()
const menu = ref<HTMLElement>()
const input = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const open = ref(false)
const query = ref('')
const index = ref(0)
const current = computed(() => props.options.find((item) => item.id === props.value))
const items = computed(() => {
  const term = query.value.trim().toLowerCase()
  return term
    ? props.options.filter((item) => (item.name + ' ' + item.id).toLowerCase().includes(term))
    : props.options
})
const activeId = computed(() => (items.value[index.value] ? id + '-' + index.value : undefined))
const longHints = computed(() => props.options.some((item) => (item.description?.length ?? 0) > 27))
const description = computed(() => props.help || items.value[index.value]?.description)
function highlight(i: number) {
  index.value = i
  menu.value?.querySelectorAll('[role=option]')[i]?.scrollIntoView({ block: 'nearest' })
}
function position() {
  const el = menu.value,
    button = trigger.value
  if (!el || !button || !open.value) return
  const rect = button.getBoundingClientRect()
  if (!rect.width) return el.hidePopover()
  const above = rect.top,
    below = innerHeight - rect.bottom
  const up = above >= Math.min(330, innerHeight / 2) || above > below
  el.style.maxHeight = Math.max(80, (up ? above : below) - 16) + 'px'
  el.style.left = Math.max(8, Math.min(rect.left, innerWidth - el.offsetWidth - 8)) + 'px'
  el.style.top = up ? 'auto' : rect.bottom + 6 + 'px'
  el.style.bottom = up ? innerHeight - rect.top + 6 + 'px' : 'auto'
}
function beforeToggle(event: Event) {
  if ((event as ToggleEvent).newState === 'closed') open.value = false
}
async function toggle() {
  open.value = !!menu.value?.matches(':popover-open')
  query.value = ''
  if (!open.value) return
  index.value = Math.max(
    0,
    props.options.findIndex((item) => item.id === props.value),
  )
  await nextTick()
  position()
  const target = input.value ?? list.value
  target?.focus({ preventScroll: true })
  highlight(index.value)
}
function select(item?: Option) {
  if (!item || props.disabled) return
  menu.value?.hidePopover()
  trigger.value?.focus({ preventScroll: true })
  emit('select', item.id)
}
function key(event: KeyboardEvent) {
  if (event.key === 'Tab') {
    menu.value?.hidePopover()
    return
  }
  if (
    event.isComposing ||
    (!['ArrowUp', 'ArrowDown', 'Enter', 'Escape'].includes(event.key) &&
      (event.key !== ' ' || event.target === input.value))
  )
    return
  event.preventDefault()
  event.stopPropagation()
  if (event.key === 'Escape') {
    menu.value?.hidePopover()
    trigger.value?.focus()
  } else if (event.key === 'Enter' || event.key === ' ') select(items.value[index.value])
  else if (items.value.length)
    highlight(
      (index.value + (event.key === 'ArrowDown' ? 1 : -1) + items.value.length) %
        items.value.length,
    )
}
watch(
  query,
  () => {
    if (open.value)
      highlight(
        query.value
          ? 0
          : Math.max(
              0,
              items.value.findIndex((item) => item.id === props.value),
            ),
      )
  },
  { flush: 'post' },
)
watch(
  () => props.disabled,
  (disabled) => {
    if (disabled && open.value) menu.value?.hidePopover()
  },
)
useEventListener(window, 'resize', position)
</script>
<template>
  <div class="agent-choice min-w-0">
    <button
      ref="trigger"
      class="trigger"
      type="button"
      :class="{ compact }"
      :popovertarget="id"
      :aria-label="label"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :title="label + ' · ' + (current?.name || placeholder || value)"
      :disabled="disabled || !options.length"
      @keydown.down.prevent="menu?.showPopover()"
      @keydown.up.prevent="menu?.showPopover()"
    >
      <i v-if="current?.icon" class="ti shrink-0 text-[15px]" :class="'ti-' + current.icon" />
      <span class="truncate">{{ current?.name || placeholder || value }}</span>
      <i class="ti ti-chevron-down text-[10px] opacity-60 shrink-0" />
    </button>
    <div
      :id="id"
      ref="menu"
      popover="auto"
      tabindex="-1"
      class="choice-popover app-bg border app-border"
      :style="{ width: (width ?? 232) + 'px' }"
      @beforetoggle="beforeToggle"
      @toggle="toggle"
      @keydown="key"
    >
      <template v-if="open">
        <div
          v-if="search"
          class="flex items-center gap-2 mx-1.5 px-1 py-2 mb-1 border-b app-border"
        >
          <i class="ti ti-search opacity-60" />
          <input
            ref="input"
            v-model="query"
            type="text"
            role="combobox"
            :aria-controls="id + '-options'"
            aria-expanded="true"
            :aria-activedescendant="activeId"
            autocomplete="off"
            class="min-w-0 flex-1 outline-none bg-transparent"
            :placeholder="search"
            :aria-label="search"
          />
        </div>
        <div v-else class="px-2 pt-1 pb-1.5 font-medium text-[11px] opacity-55">{{ label }}</div>
        <div
          ref="list"
          :id="id + '-options'"
          role="listbox"
          :aria-activedescendant="activeId"
          tabindex="-1"
          :aria-label="label"
          class="min-h-0 overflow-auto max-h-60 outline-none"
        >
          <button
            type="button"
            role="option"
            v-for="(item, i) in items"
            :key="item.id"
            :id="id + '-' + i"
            :title="item.name"
            :aria-label="item.name"
            :aria-selected="value === item.id"
            tabindex="-1"
            class="choice"
            :class="{ active: i === index }"
            @pointermove="index = i"
            @click="select(item)"
          >
            <i v-if="item.icon" class="ti text-[15px] shrink-0" :class="'ti-' + item.icon" />
            <span v-if="item.name.length > 23" class="min-w-0 flex">
              <span class="truncate">{{ item.name.slice(0, -9) }}</span
              ><span class="shrink-0">{{ item.name.slice(-9) }}</span>
            </span>
            <span v-else class="truncate">{{ item.name }}</span>
            <span v-if="item.hint" class="opacity-55 text-[10px]">{{ item.hint }}</span>
            <i v-if="value === item.id" class="ti ti-check text-primary-500 text-sm ml-auto" />
          </button>
          <div v-if="!items.length" class="p-2 opacity-60">No matches</div>
        </div>
        <div
          v-if="description"
          :class="{ 'h-[60px] line-clamp-3': !help && longHints }"
          class="border-t app-border mx-1 mt-1 pt-2 pb-1 px-1 text-[11px] leading-4 opacity-70 whitespace-normal break-words"
        >
          {{ description }}
        </div>
      </template>
    </div>
  </div>
</template>
<style scoped>
.trigger,
.choice {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  width: 100%;
  border-radius: 7px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  line-height: 1.35;
  white-space: nowrap;
}
.trigger {
  padding: 6px 7px;
  height: 28px;
}
.trigger:disabled {
  opacity: 0.55;
  cursor: default;
}
.trigger:not(:disabled):hover,
.trigger[aria-expanded='true'],
.choice.active {
  background-color: rgb(120 120 130/0.12);
}
.choice {
  padding: 7px 8px;
  gap: 8px;
  text-align: left;
}
.choice-popover {
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 5px;
  border-radius: 12px;
  max-width: calc(100vw - 16px);
  font-size: 12px;
  font-weight: 400;
  color: var(--p-text-color, inherit);
  box-shadow:
    0 6px 28px rgb(0 0 0/0.16),
    0 1px 5px rgb(0 0 0/0.07);
  outline: none;
}
.choice-popover:popover-open {
  display: flex;
  flex-direction: column;
}
.trigger.compact {
  gap: 4px;
  padding-inline: 5px;
}
</style>
