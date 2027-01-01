<script setup lang="ts">
import { computed, ref } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Textarea from 'primevue/textarea'
import { historyEntries, preferences } from '@/services/preferences'
import { openSql } from '@/services/workspace-actions'
import { snippets } from '@/components/editors/sql-actions'
import type { SQLQueryTabData } from '@/types/sql'

const props = defineProps<{ scope: string; data: SQLQueryTabData }>()
const custom = defineModel<typeof snippets>({ required: true })
const emit = defineEmits<{ insert: [text: string] }>()
const history = ref(false),
  library = ref(false),
  search = ref(''),
  label = ref(''),
  body = ref('')
const entries = computed(() =>
  historyEntries.value.filter(
    (e) =>
      e.scope === props.scope &&
      [e.sql, e.status].join(' ').toLowerCase().includes(search.value.toLowerCase()),
  ),
)
function reopen(sql: string) {
  openSql(props.data, sql)
  history.value = false
}
function clear() {
  historyEntries.value = historyEntries.value.filter((e) => e.scope !== props.scope)
}
function add() {
  custom.value = [
    { label: label.value.trim(), body: body.value },
    ...custom.value.filter((i) => i.label !== label.value.trim()),
  ]
  label.value = body.value = ''
}
function insert(text: string) {
  library.value = false
  emit('insert', text)
}
</script>
<template>
  <Button
    v-tooltip.bottom="'Query history'"
    aria-label="Query history"
    severity="secondary"
    text
    size="small"
    icon="ti ti-history"
    @click="history = true"
  />
  <Button
    v-tooltip.bottom="'SQL snippets'"
    aria-label="SQL snippets"
    severity="secondary"
    text
    size="small"
    icon="ti ti-code"
    @click="library = true"
  />
  <Dialog v-model:visible="history" modal header="Query history" class="w-[45rem] max-w-[94vw]">
    <div class="flex items-center gap-2 mb-3">
      <InputText
        v-model="search"
        autofocus
        placeholder="Search SQL or status"
        class="flex-1"
        size="small"
      />
      <Button label="Clear history" severity="secondary" text size="small" @click="clear" />
    </div>
    <p class="text-xs opacity-60 mb-2">
      {{ data.sourceName }} ·
      {{
        preferences.masking || !preferences.history ? 'Recording paused' : 'Stored on this device'
      }}
      · Click to open a new tab
    </p>
    <div class="overflow-auto max-h-[55vh] text-xs">
      <button
        v-for="(entry, i) in entries"
        :key="i"
        class="border-t app-border block w-full text-left py-3 px-1 hover:bg-neutral-500/10"
        @click="reopen(entry.sql)"
      >
        <span class="flex gap-3 mb-2"
          ><span :class="entry.status === 'Error' ? 'text-red-500' : 'text-primary'">{{
            entry.status
          }}</span
          ><span class="opacity-60"
            >{{ new Date(entry.time).toLocaleString() }} · {{ entry.ms }} ms</span
          ></span
        >
        <pre class="mono whitespace-pre-wrap break-all line-clamp-3">{{ entry.sql }}</pre>
      </button>
      <p v-if="!entries.length" class="py-8 text-center opacity-60">No matching queries</p>
    </div>
  </Dialog>
  <Dialog v-model:visible="library" modal header="SQL snippets" class="w-[36rem] max-w-[94vw]">
    <div class="max-h-[36vh] overflow-auto">
      <div
        v-for="(item, i) in [...custom, ...snippets]"
        :key="i"
        class="flex gap-2 py-2 items-center border-b app-border text-xs"
      >
        <button
          class="min-w-0 flex-1 text-left flex gap-2 hover:text-primary"
          @click="insert(item.body)"
        >
          <b class="w-16 truncate">{{ item.label }}</b
          ><span class="mono truncate">{{ item.body }}</span>
        </button>
        <Button
          v-if="i < custom.length"
          size="small"
          text
          severity="secondary"
          icon="ti ti-trash"
          aria-label="Delete snippet"
          @click="custom.splice(i, 1)"
        />
      </div>
    </div>
    <p class="my-3 text-xs opacity-70">
      Use #{field} for placeholders. Press Tab to jump between fields.
    </p>
    <Textarea
      class="w-full mono text-sm"
      v-model="body"
      placeholder="SELECT * FROM #{table}"
      rows="4"
    />
    <div class="flex gap-2 mt-3">
      <InputText placeholder="Shortcut" v-model="label" size="small" class="flex-1" /><Button
        label="Save snippet"
        size="small"
        :disabled="!body.trim() || !/^\w+$/.test(label)"
        @click="add"
      />
    </div>
  </Dialog>
</template>
