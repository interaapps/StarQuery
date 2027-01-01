<script setup lang="ts">
import { ref, onBeforeUnmount } from 'vue'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import { parseSql, type Bindings } from '../../../../../types/sql.mts'
const types = ['Text', 'Number', 'Boolean', 'Date', 'Null']
type Field = { name: string; type: string; value: string }
const fields = ref<Field[]>([])
const visible = ref(false)
const previous = new Map<string, Field>()
let done: ((result?: Bindings) => void) | undefined
function ask(sql: string, dialect: string): Promise<Bindings | undefined> {
  const names = [...new Set(parseSql(sql, dialect).flatMap((s) => s.names))]
  if (!names.length) return Promise.resolve({})
  const defaults = new Map(
    [
      ...sql.matchAll(
        /^\s*--\s*@param\s+(\w+)\s+(text|number|boolean|date|null)(?:[ \t]*=[ \t]*(.*))?$/gim,
      ),
    ].map((m) => [
      m[1],
      {
        name: m[1],
        type: types.find((t) => t.toLowerCase() === m[2].toLowerCase())!,
        value: m[3]?.trim() ?? '',
      },
    ]),
  )
  fields.value = names.map((name) => ({
    ...(defaults.get(name) ?? previous.get(name) ?? { name, type: 'Text', value: '' }),
  }))
  visible.value = true
  return new Promise((resolve) => {
    done = resolve
  })
}
function finish(result?: Bindings) {
  visible.value = false
  done?.(result)
  done = undefined
}
function submit() {
  const entries = fields.value.map((f) => {
    previous.set(f.name, { ...f })
    return [
      f.name,
      f.type === 'Null'
        ? null
        : f.type === 'Number'
          ? Number(f.value)
          : f.type === 'Boolean'
            ? f.value === 'true'
            : f.value,
    ]
  })
  finish(Object.fromEntries(entries))
}
onBeforeUnmount(() => finish())
defineExpose({ ask })
</script>
<template>
  <Dialog
    :visible="visible"
    @update:visible="finish()"
    header="Query parameters"
    modal
    class="w-[32rem] max-w-[94vw]"
  >
    <form @submit.prevent="submit" class="grid gap-3 text-sm">
      <div
        v-for="field in fields"
        :key="field.name"
        class="query-parameter grid grid-cols-[1fr_7rem_1.4fr] gap-2 items-center"
      >
        <label class="mono truncate" :title="field.name">:{{ field.name }}</label>
        <Select
          size="small"
          :options="types"
          v-model="field.type"
          @change="field.value = field.type === 'Boolean' ? 'false' : ''"
        />
        <Select
          size="small"
          v-if="field.type === 'Boolean'"
          v-model="field.value"
          :options="['true', 'false']"
        />
        <InputText
          v-else
          size="small"
          class="w-full min-w-0"
          :aria-label="field.name"
          :type="field.type === 'Number' ? 'number' : field.type === 'Date' ? 'date' : 'text'"
          step="any"
          :required="field.type !== 'Text'"
          :disabled="field.type === 'Null'"
          v-model="field.value"
        />
      </div>
      <p class="text-xs opacity-60">
        Set a default in SQL with <code>-- @param customerId number = 42</code>
      </p>
      <div class="flex justify-end gap-2">
        <Button size="small" text severity="secondary" label="Cancel" @click="finish()" /><Button
          size="small"
          type="submit"
          label="Run query"
          icon="ti ti-player-play"
        />
      </div>
    </form>
  </Dialog>
</template>
