<script setup lang="ts">
import { ref } from 'vue'
import Dialog from 'primevue/dialog'
import { parseSql, type Bindings } from '../../../../types/sql.mts'
import { sourceContext, canAccess } from '@/services/workspace-actions'
import { savedSqlApi } from '@/datasources/shared-sql/saved-sql'
import { confirmProduction } from '@/services/production'
import type { SQLExecutionResult } from '@/types/sql'
import type { Widget } from './model'
import { useRuntime } from './runtime'
const props = defineProps<{ item: Widget }>()
const rt = useRuntime()
const emit = defineEmits<{ done: [] }>()
const visible = ref(false),
  busy = ref(false),
  sql = ref(''),
  params = ref<Bindings>({})
const snapshot = ref('')
async function review() {
  const w = props.item,
    s = rt.source(w),
    ctx = s && sourceContext(s)
  if (!ctx || !canAccess(s, true))
    return rt.notify(new Error('SQL requires datasource write access.'))
  busy.value = true
  try {
    snapshot.value = JSON.stringify(w)
    if (w.mode === 'saved' && !/^[\w-]+$/.test(w.saved)) throw new Error('Choose a saved query.')
    sql.value =
      w.mode === 'saved'
        ? (await savedSqlApi(ctx).get(w.saved, new AbortController().signal)).query
        : w.sql
    const statements = parseSql(sql.value, s.type)
    if (!statements.length) throw new Error('Enter SQL first.')
    const names = new Set(statements.flatMap((x) => x.names))
    params.value = Object.fromEntries([...names].map((n) => [n, '']))
    if (w.link) {
      const value = rt.parameter(w)
      if (!names.has(w.to) || value === undefined || (typeof value === 'object' && value !== null))
        throw new Error('Check the parameter name and selected value.')
      params.value[w.to] = value as Bindings[string]
    }
    visible.value = true
  } catch (e) {
    rt.notify(e)
  } finally {
    busy.value = false
  }
}
async function run() {
  const w = props.item,
    s = rt.source(w),
    ctx = s && sourceContext(s)
  if (!ctx || busy.value || snapshot.value !== JSON.stringify(w)) return
  busy.value = true
  try {
    if (!(await confirmProduction(ctx, 'Execute SQL?', sql.value))) return
    const { data } = await rt.client.post<{ results: SQLExecutionResult[] }>(
      rt.base(w) + '/query',
      { query: sql.value, parameters: params.value, pageSize: w.limit },
    )
    visible.value = false
    if (w.kind === 'button') {
      rt.success('SQL executed')
      rt.reload()
      emit('done')
      return
    }
    if (snapshot.value !== JSON.stringify(props.item)) return
    const result = data.results[data.results.length - 1]
    rt.selected[w.id] = undefined
    rt.sets[w.id] =
      result?.type === 'SELECT'
        ? { rows: result.rows, columns: result.columns, total: result.total }
        : { rows: [], columns: [], error: 'SQL executed without a result table.' }
  } catch (e) {
    rt.notify(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <button
    class="if-btn"
    :disabled="busy || (item.kind === 'button' && (rt.design.value || !rt.canOperate.value))"
    @click="review"
  >
    <i class="ti ti-player-play" />{{ item.kind === 'button' ? item.title : 'Review SQL' }}
  </button>
  <Dialog
    modal
    v-model:visible="visible"
    header="Review SQL before running"
    class="max-w-[94vw] w-[38rem]"
  >
    <form class="if-ui if-fields" @submit.prevent="run">
      <strong>{{ rt.source(item)?.name }} · May change data</strong>
      <p>{{ item.confirm }}</p>
      <pre
        class="mono whitespace-pre-wrap break-all overflow-auto max-h-80 border rounded-md p-3 app-border"
        >{{ sql }}</pre
      >
      <label v-for="(_, name) in params" :key="name"
        >:{{ name
        }}<input v-model="params[name]" :disabled="!!item.link && item.to === String(name)"
      /></label>
      <button class="if-btn if-primary" :disabled="busy">Run SQL</button>
    </form>
  </Dialog>
</template>
