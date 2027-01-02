<script setup lang="ts">
import { useId } from 'vue'
defineProps<{ inputs: string[]; fields: string[]; optional?: string[] }>()
const map = defineModel<Record<string, string>>()
const list = useId()
function mapped(name: string) {
  return map.value && Object.prototype.hasOwnProperty.call(map.value, name)
}
function change(name: string, value?: string) {
  const next = { ...map.value }
  if (value === undefined) delete next[name]
  else next[name] = value
  map.value = next
}
</script>
<template>
  <div v-if="inputs.length" class="if-fields">
    <h4>Row values</h4>
    <small
      >Auto matches an input to a column with the same name. Otherwise you’ll be asked at run
      time.</small
    >
    <datalist :id="list"><option v-for="field in fields" :key="field" :value="field" /></datalist>
    <div v-for="name in inputs" :key="name" class="grid gap-1">
      <label class="mono"
        >:{{ name }}
        <select
          :aria-label="'Map ' + name"
          :value="!mapped(name) ? 'auto' : map?.[name] ? 'field' : 'prompt'"
          @change="
            change(
              name,
              ($event.target as HTMLSelectElement).value === 'auto'
                ? undefined
                : ($event.target as HTMLSelectElement).value === 'prompt'
                  ? ''
                  : fields.includes(name)
                    ? name
                    : fields[0] || name,
            )
          "
        >
          <option value="auto" v-if="optional?.includes(name)">Use default</option>
          <option value="auto" v-else>Auto{{ fields.includes(name) ? ' · ' + name : '' }}</option>
          <option value="field">Row column</option>
          <option value="prompt">Ask when running</option>
        </select>
      </label>
      <input
        v-if="mapped(name) && map?.[name]"
        :list="list"
        :aria-label="'Column for ' + name"
        :value="map[name]"
        @change="change(name, ($event.target as HTMLInputElement).value)"
      />
    </div>
  </div>
</template>
