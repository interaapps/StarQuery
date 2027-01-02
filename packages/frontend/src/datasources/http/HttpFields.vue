<script setup lang="ts">
import { computed, ref, nextTick } from 'vue'
import { type Param, type Variable, variableTypes, newVariable } from '../../../../types/http.mts'

const variables = defineModel<Variable[]>('variables')
const params = defineModel<Param[]>('params')
const props = defineProps<{
  global?: boolean
  inactive?: boolean
  location?: Param['in']
  detected?: Variable[]
}>()
const root = ref<HTMLElement>()
const redacted = '__STARQUERY_REDACTED__'
const labels = { query: 'Query parameter', cookie: 'Cookie', form: 'Form field', header: 'Header' }
const rows = computed(
  () =>
    params.value
      ?.map((p, i) => ({ p, i }))
      .filter(({ p }) => !props.location || p.in === props.location) ?? [],
)
const unused = computed(
  () => props.detected?.filter((v) => !variables.value?.some((x) => x.name === v.name)) ?? [],
)
function focusLast() {
  nextTick(() =>
    root.value?.querySelector<HTMLInputElement>('.field-row:last-child input')?.focus(),
  )
}
function addParam() {
  params.value?.push({ in: props.location ?? 'query', name: '', value: '' })
  focusLast()
}
function addVariable(v?: Variable) {
  variables.value?.push(v ? { ...newVariable(v.name), type: v.type } : newVariable())
  focusLast()
}
</script>

<template>
  <div ref="root" class="field-list">
    <template v-if="params">
      <div class="field-heading">
        <strong>{{ location ? labels[location] + 's' : 'Shared parameters' }}</strong>
        <button v-if="!inactive" class="if-btn" @click="addParam">
          <i class="ti ti-plus" />Add {{ location ? labels[location].toLowerCase() : 'parameter' }}
        </button>
      </div>
      <p v-if="inactive">These fields are inactive. Select a form body to send them.</p>
      <p v-else-if="global">
        Sent with every request. An endpoint can replace a shared value by name and location.
      </p>
      <p v-else-if="location === 'header'">
        Keep tokens in Globals. Use a secret variable for custom authentication.
      </p>
      <p v-else-if="location === 'form'">Add text values or variables. Arrays repeat the field.</p>
      <p v-else-if="location === 'query'">Query values are URL-encoded automatically.</p>
      <div v-if="rows.length" class="grid gap-2">
        <div
          v-for="{ p, i } in rows"
          :key="i"
          :data-row="i"
          class="field-row param"
          :class="{ multiple: !location }"
        >
          <select v-if="!location" v-model="p.in" aria-label="Parameter location">
            <option v-for="(_, place) in labels" :key="place" :value="place">{{ place }}</option>
          </select>
          <input v-model="p.name" placeholder="Name" aria-label="Parameter name" />
          <input
            v-model="p.value"
            placeholder="Value or {{variable}}"
            aria-label="Parameter value"
          />
          <button class="if-icon" aria-label="Remove parameter" @click="params.splice(i, 1)">
            <i class="ti ti-x" />
          </button>
        </div>
      </div>
    </template>
    <template v-if="variables">
      <div class="field-heading">
        <strong>{{ global ? 'Global variables' : 'Variable defaults' }}</strong>
        <button class="if-btn" @click="addVariable()"><i class="ti ti-plus" />Add variable</button>
      </div>
      <p v-if="global">
        Reference a variable with <code v-text="'{{name}}'" /> in any endpoint. Mark credentials as
        secret to hide their saved values.
      </p>
      <p v-else>
        Set a default or leave it blank to request a value at run time. Optional fields without a
        value are omitted.
      </p>
      <div v-if="unused.length" class="flex flex-wrap gap-2 items-center">
        <span class="opacity-60">Detected in request</span>
        <button class="if-badge" v-for="v in unused" :key="v.name" @click="addVariable(v)">
          <i class="ti ti-plus" /> {{ v.name }}
        </button>
      </div>
      <div v-if="variables.length" class="grid gap-2">
        <div class="field-row variable headings">
          <span>Name</span><span>Default value</span><span>Type</span
          ><span>{{ global ? 'Secret' : 'Optional' }}</span>
        </div>
        <div v-for="(v, i) in variables" :key="i" :data-row="i" class="field-row variable">
          <input
            v-model="v.name"
            placeholder="Variable name"
            aria-label="Variable name"
            :disabled="v.value === redacted"
          />
          <input
            :value="v.value === redacted ? '' : v.value"
            :type="v.secret ? 'password' : 'text'"
            autocomplete="off"
            :placeholder="v.value === redacted ? 'Saved secret' : 'Default value'"
            aria-label="Variable value"
            @input="v.value = ($event.target as HTMLInputElement).value"
          />
          <select v-model="v.type" aria-label="Variable type" :disabled="v.secret">
            <option v-for="t in variableTypes" :key="t">{{ t }}</option>
          </select>
          <label class="if-check" v-if="global"
            ><input
              type="checkbox"
              v-model="v.secret"
              aria-label="Secret"
              :disabled="v.value === redacted"
            /><span>Secret</span></label
          >
          <label class="if-check" v-else
            ><input type="checkbox" v-model="v.optional" aria-label="Optional" /><span
              >Optional</span
            ></label
          >
          <button class="if-icon" aria-label="Remove variable" @click="variables.splice(i, 1)">
            <i class="ti ti-x" />
          </button>
        </div>
      </div>
    </template>
  </div>
</template>
<style scoped>
.field-list {
  display: grid;
  gap: 10px;
  font-size: 12px;
  container-type: inline-size;
}
.field-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}
.field-heading strong {
  font-size: 13px;
  font-weight: 600;
}
p,
.headings {
  color: var(--if-muted);
}
.field-row {
  display: grid;
  gap: 8px;
  align-items: center;
}
.param {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr) 24px;
}
.param.multiple {
  grid-template-columns: 90px minmax(0, 1fr) minmax(0, 1.6fr) 24px;
}
.variable {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr) 90px 64px 24px;
}
.variable .if-check,
.headings span:nth-child(4) {
  justify-content: center;
  text-align: center;
}
.if-check span {
  display: none;
}
@container (max-width:480px) {
  .variable,
  .param.multiple {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 24px;
  }
  .param.multiple input:last-of-type {
    grid-column: span 2;
  }
  .if-icon {
    grid-row: 1;
    grid-column: 3;
  }
  .headings {
    display: none;
  }
  .if-check span {
    display: inline;
  }
  .field-row + .field-row {
    border-top: 1px solid var(--app-border-color);
    padding-top: 8px;
  }
}
</style>
