<script setup lang="ts">
import { computed, ref, watch, shallowRef, onBeforeUnmount } from 'vue'
import MarkdownIt from 'markdown-it'
import Dialog from 'primevue/dialog'
import { useConfirm } from 'primevue/useconfirm'
import { triggerDataExport } from '@/services/data-export'
import { downloadDataSourceResourceObject } from '@/datasources/shared-resource/browser'
import { canAccess, sourceContext } from '@/services/workspace-actions'
import { confirmProduction } from '@/services/production'
import { getErrorMessage } from '@/services/error-message'
import type { Row } from '../analysis/result-data'
import JsonTree from '../analysis/JsonTree.vue'
import { format, metric, type Widget } from './model'
import { empty, useRuntime } from './runtime'
import { useWorkflows, makeStep, makeHttpStep } from '../workflows/workspace'
import ActionButtons from '../workflows/ActionButtons.vue'
import type { RowAction } from '../../../../types/workflows.mts'
import WidgetCards from './WidgetCards.vue'
import WidgetChart from './WidgetChart.vue'
import RunQuery from './RunQuery.vue'
import RecordForm from './RecordForm.vue'

const flows = useWorkflows()
const props = defineProps<{ item: Widget }>()
const emit = defineEmits<{ navigate: [id: string] }>()
const rt = useRuntime(),
  confirm = useConfirm()
const w = computed(() => props.item)
const md = computed(() =>
  w.value.kind === 'text'
    ? new MarkdownIt({ html: false, breaks: true }).disable(['image', 'link', 'autolink'])
    : undefined,
)
const data = computed(() => rt.resolve(w.value))
const columns = computed(() =>
  w.value.fields.length
    ? w.value.fields.filter((c) => data.value.columns.includes(c))
    : data.value.columns,
)
const field = computed(() => w.value.field || columns.value[0] || '')
const category = computed(() => w.value.category || columns.value[1] || field.value)
const selected = computed(() => rt.current(w.value))
const first = computed(() => selected.value ?? data.value.rows[0])
const canEdit = computed(() => rt.writable(w.value) && !rt.design.value)
const hasKey = computed(() => data.value.meta?.some((c) => c.primaryKey))
const sql = computed(() => w.value.mode === 'sql' || w.value.mode === 'saved')
const number = computed(() => rt.pages.value[w.value.id] || 1)
const record = shallowRef<{ item: Widget; row?: Row; mode: 'insert' | 'delete' | 'update' }>()
const creating = ref(false)
const source = computed(() => rt.source(w.value))
const request = computed(() => {
  const { source, table, sort, desc, mode, limit, saved, sql } = w.value
  return JSON.stringify([
    source,
    table,
    sort,
    desc,
    mode,
    limit,
    saved,
    sql,
    w.value.httpVariables,
    w.value.to,
    w.value.link,
    w.value.from,
  ])
})
watch([request, () => rt.relationship(w.value)], () => {
  rt.pages.value[w.value.id] = 1
})
watch(
  [
    request,
    number,
    rt.refresh,
    source,
    () =>
      sql.value || (source.value?.type === 'http' && !!w.value.to && w.value.kind !== 'button')
        ? rt.parameter(w.value)
        : rt.relationship(w.value),
  ],
  async (_, __, cleanup) => {
    const item = w.value
    const controller = new AbortController()
    cleanup(() => controller.abort())
    rt.selected[item.id] = undefined
    rt.sets[item.id] = { ...empty(), busy: true }
    try {
      const result = await rt.load(item, controller.signal)
      if (!controller.signal.aborted) rt.sets[item.id] = result
    } catch (e) {
      if (!controller.signal.aborted)
        rt.sets[item.id] = { ...empty(), error: getErrorMessage(e, 'Could not load data.') }
    }
  },
  { immediate: true },
)
let disposed = false
onBeforeUnmount(() => {
  disposed = true
  const id = w.value.id
  if (!rt.widget(id)) {
    delete rt.sets[id]
    delete rt.selected[id]
    delete rt.terms.value[id]
    delete rt.pages.value[id]
  }
})
function select(row: Row) {
  rt.selected[w.value.id] = row
  creating.value = false
}
function show(mode: 'insert' | 'delete' | 'update', item = w.value, row = rt.current(item)) {
  if (!rt.writable(item) || !{ insert: item.create, delete: item.remove, update: item.edit }[mode])
    return rt.notify(new Error('Enable this action on a writable target table.'))
  if (mode !== 'insert' && !row) return rt.notify(new Error('Select a record first.'))
  record.value = { item, mode, row: mode === 'insert' ? undefined : row }
}
function closeRecord() {
  record.value = undefined
  done()
}
function done() {
  if (w.value.kind !== 'button') return
  if (w.value.success) rt.success(w.value.success)
  if (w.value.afterPage) emit('navigate', w.value.afterPage)
}
function change(item: Widget, row: Row, column: string, value: unknown, button?: Widget) {
  if (!column || !rt.sets[item.id]?.columns.includes(column))
    return rt.notify(new Error('Choose a column.'))
  const keys = rt.sets[item.id].meta
    ?.filter((c) => c.primaryKey)
    .map((c) => c.name + ' = ' + format(row[c.name]))
    .join(', ')
  confirm.require({
    header: 'Update record?',
    message: [
      button?.confirm,
      rt.source(item)?.name + ' / ' + item.table,
      keys,
      column + ' → ' + format(value),
    ]
      .filter(Boolean)
      .join(' · '),
    acceptLabel: 'Update',
    rejectLabel: 'Cancel',
    accept: () =>
      rt
        .write(item, 'update', row, { [column]: value }, button)
        .then((ok) => {
          if (ok) done()
        })
        .catch(rt.notify),
  })
}
async function act() {
  const b = w.value
  if (b.action === 'refresh') {
    rt.reload()
    done()
    return
  }
  if (b.action === 'navigate') return emit('navigate', b.target)
  const t = rt.widget(b.target)
  if (!t) return rt.notify(new Error('Choose a target table.'))
  const row = rt.current(t),
    s = rt.source(t)
  try {
    if (b.action === 'export') {
      const result = rt.resolve(t)
      triggerDataExport('csv', {
        fileBaseName: t.title,
        columns: t.fields.length ? t.fields : result.columns,
        rows: result.rows,
      })
      done()
      return
    }
    if (b.action === 'insert') return show('insert', t)
    if (!row) throw new Error('Select a record first.')
    if (b.action === 'update' || b.action === 'delete') return show(b.action, t, row)
    if (b.action === 'set') {
      if (!rt.writable(t) && rt.entry.value?.role !== 'operator')
        throw new Error('Action requires permission.')
      return change(t, row, b.field, b.value, b)
    }
    const path = String(row.path ?? '')
    if (!s || !path || t.mode !== 'resource') throw new Error('Select a resource first.')
    if (b.action === 'download' && ['s3', 'minio'].includes(s.type)) {
      await downloadDataSourceResourceObject({
        client: rt.client,
        projectId: s.projectId,
        sourceId: s.id,
        path,
      })
      done()
      return
    }
    const ctx = sourceContext(s)
    if (
      b.action === 'redis' &&
      s.type === 'redis' &&
      ctx &&
      canAccess(s, true) &&
      !Array.from(path).some((c) => c.charCodeAt(0) < 32)
    ) {
      confirm.require({
        header: 'Delete Redis key?',
        message: s.name + ' · ' + path,
        acceptLabel: 'Delete',
        rejectLabel: 'Cancel',
        accept: async () => {
          try {
            if (!(await confirmProduction(ctx, 'Delete key?', path))) return
            await rt.client.post(rt.base(t) + '/redis/query', {
              command: 'DEL ' + JSON.stringify(path),
            })
            rt.reload()
            rt.success('Key deleted')
            done()
          } catch (e) {
            rt.notify(e)
          }
        },
      })
      return
    }
    throw new Error('Target datasource does not support this action.')
  } catch (e) {
    rt.notify(e)
  }
}
const disabledAction = computed(
  () => rt.design.value || rt.busy.value || !rt.canOperate.value || !!flows.run,
)
function runAction(action?: RowAction, row?: Row) {
  if (disabledAction.value) return
  const widget = w.value
  if (!action && widget.link) {
    const linked = rt.widget(widget.link)
    row = linked && rt.current(linked)
    if (!row) return rt.notify(new Error('Select a record first.'))
  }
  if (action && row) select(row)
  let definition =
    action?.kind === 'sql'
      ? { name: action.label, description: '', steps: [makeStep('sql', action.source, action.sql)] }
      : undefined
  if (action?.kind === 'http' || (!action && widget.action === 'http')) {
    try {
      const step = action
        ? makeHttpStep(
            flows.sources.find((s) => s.id === action.source),
            action.endpointId,
            {},
            action.columns,
          )
        : makeHttpStep(source.value, widget.table, widget.httpVariables, widget.workflowColumns)
      definition = { name: step.name, description: '', steps: [step] }
    } catch (e) {
      return rt.notify(e)
    }
  }
  const snapshot = JSON.stringify(widget)
  flows.run = {
    definition,
    id: action ? action.workflowId : widget.workflowId,
    confirm: action ? action.confirm : widget.confirm,
    row,
    columns: action ? action.columns : widget.workflowColumns,
    valid: () =>
      !disposed &&
      rt.active.value &&
      rt.canOperate.value &&
      !rt.design.value &&
      rt.widget(widget.id) === widget &&
      JSON.stringify(widget) === snapshot,
    done: () => {
      rt.reload()
      if (!action) done()
    },
  }
}
function clickButton() {
  const b = w.value
  if (b.action === 'workflow' || b.action === 'http') return runAction()
  if (b.confirm && b.action !== 'set')
    confirm.require({
      header: b.title,
      message: b.confirm,
      acceptLabel: 'Continue',
      rejectLabel: 'Cancel',
      accept: act,
    })
  else void act()
}
const objectImage = ref(''),
  imageError = ref('')
const objectPath = computed(() => {
  const t = w.value.source ? w.value : rt.widget(w.value.link)
  if (w.value.kind !== 'image' || !t || !['s3', 'minio'].includes(rt.source(t)?.type ?? ''))
    return undefined
  const path = w.value.source ? t.table : first.value?.path
  if (typeof path === 'string' && path) return { url: rt.base(t) + '/resources/download', path }
  return undefined
})
watch(
  objectPath,
  async (object, _, cleanup) => {
    objectImage.value = ''
    imageError.value = ''
    if (!object) return
    const abort = new AbortController()
    let local = ''
    cleanup(() => {
      abort.abort()
      if (local) URL.revokeObjectURL(local)
    })
    try {
      const { data } = await rt.client.get<Blob>(object.url, {
        responseType: 'blob',
        params: { path: object.path, preview: true },
        signal: abort.signal,
      })
      if (!abort.signal.aborted) {
        if (!/^image\/(png|jpeg|webp|gif|avif)$/i.test(data.type))
          throw new Error('Unsupported image type.')
        local = URL.createObjectURL(data)
        objectImage.value = local
      }
    } catch (e) {
      if (!abort.signal.aborted) imageError.value = getErrorMessage(e, 'Image preview unavailable.')
    }
  },
  { immediate: true },
)
const image = computed(() => String(first.value?.[w.value.field] ?? w.value.content))
function json(value: unknown) {
  if (typeof value === 'string')
    try {
      return JSON.parse(value)
    } catch {
      return value
    }
  return value
}
</script>
<template>
  <div
    v-if="w.kind === 'text'"
    class="if-prose overflow-auto"
    v-html="md?.render(w.content || 'Add Markdown in the inspector.')"
  />
  <template v-else-if="w.kind === 'filter'">
    <select v-if="w.display === 'select'" v-model="rt.terms.value[w.id]" :aria-label="w.title">
      <option value="">All</option>
      <option v-for="v in w.content.split('\n').filter(Boolean)" :key="v">{{ v }}</option>
    </select>
    <input
      v-else
      :value="rt.terms.value[w.id] || ''"
      @input="rt.terms.value[w.id] = ($event.target as HTMLInputElement).value"
      :type="['search', 'number', 'date'].includes(w.display) ? w.display : 'search'"
      :aria-label="w.title"
      :placeholder="w.title + '…'"
    />
  </template>
  <template v-else-if="w.kind === 'button'">
    <RunQuery v-if="w.action === 'sql'" :item="w" @done="done" />
    <button
      v-else
      class="if-btn if-primary my-auto"
      :disabled="
        rt.design.value ||
        rt.busy.value ||
        (!rt.canOperate.value && !['refresh', 'navigate', 'export', 'download'].includes(w.action))
      "
      @click="clickButton"
    >
      {{ w.title }}
    </button>
  </template>
  <template v-else>
    <RunQuery v-if="sql && w.source" :item="w" />
    <small v-if="data.busy">Loading…</small>
    <p v-else-if="data.error" class="text-red-500 overflow-auto">{{ data.error }}</p>
    <small v-else-if="data.manual">Run the query to load results.</small>
    <template v-else-if="objectPath"
      ><img
        v-if="objectImage"
        :src="objectImage"
        class="min-h-0 flex-1 object-contain"
        :alt="w.title"
      /><small v-else>{{ imageError || 'Loading image…' }}</small></template
    >
    <img
      v-else-if="w.kind === 'image' && /^https:\/\//i.test(image)"
      :src="image"
      referrerpolicy="no-referrer"
      class="min-h-0 flex-1 object-contain rounded-md"
      :alt="w.title"
    />
    <div
      v-else-if="(!w.source && !w.link) || (w.source && w.mode === 'table' && !w.table)"
      class="if-placeholder"
    >
      <i class="ti ti-plug-connected text-lg" />Choose a datasource or connection
    </div>
    <template v-else>
      <template v-if="w.kind === 'stat'"
        ><div class="text-3xl tracking-tight font-semibold truncate my-auto">
          {{ format(metric(data.rows, w.field, w.display), w.formats[w.field]) }}
        </div>
        <small v-if="data.total != null && data.total > data.rows.length"
          >Based on {{ data.rows.length }} of {{ data.total }} rows</small
        ></template
      >
      <template v-else>
        <div
          v-if="w.kind === 'table' || (canEdit && (w.create || w.edit || w.remove))"
          class="flex gap-1 items-center flex-wrap"
        >
          <input
            v-if="w.kind === 'table'"
            type="search"
            class="flex-1"
            style="min-width: 72px"
            v-model="rt.terms.value[w.id]"
            placeholder="Search rows…"
          />
          <template v-if="canEdit">
            <button
              v-if="w.create"
              class="if-btn"
              @click="w.kind === 'form' ? (creating = true) : show('insert')"
            >
              + New
            </button>
            <button
              v-if="w.edit && hasKey && w.kind !== 'form'"
              class="if-btn"
              :disabled="!selected"
              @click="show('update')"
            >
              Edit
            </button>
            <button
              v-if="w.remove && hasKey"
              class="if-btn if-danger"
              :disabled="!selected"
              @click="show('delete')"
            >
              Delete
            </button>
          </template>
        </div>
        <template v-if="w.kind === 'form' && rt.writable(w) && (w.create || (w.edit && hasKey))">
          <select
            v-if="w.edit && hasKey"
            :value="selected && !creating ? data.rows.indexOf(selected) : -1"
            @change="select(data.rows[Number(($event.target as HTMLSelectElement).value)])"
          >
            <option :value="-1" disabled>Select record…</option>
            <option v-for="(row, i) in data.rows" :key="i" :value="i">
              {{ format(row[field]) }}
            </option>
          </select>
          <RecordForm
            class="overflow-auto"
            v-if="(selected && !creating && w.edit) || w.create"
            :item="w"
            :row="creating ? undefined : selected"
            :mode="selected && !creating && w.edit ? 'update' : 'insert'"
            @done="creating = false"
          />
        </template>
        <div v-else-if="!data.rows.length" class="if-placeholder">
          {{
            w.link && rt.widget(w.link)?.kind !== 'filter'
              ? 'Select a matching record'
              : 'No matching rows'
          }}
        </div>
        <div v-else-if="w.kind === 'table'" class="min-h-0 flex-1 overflow-auto">
          <table>
            <thead>
              <tr>
                <th v-for="c in columns" :key="c">{{ w.labels[c] || c }}</th>
                <th v-if="w.rowActions?.length" class="if-action-cell">Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(row, i) in data.rows"
                :key="i"
                :class="{ chosen: selected === row }"
                tabindex="0"
                @click="select(row)"
                @keydown.enter="select(row)"
                @dblclick="canEdit && w.edit && hasKey && show('update', w, row)"
              >
                <td v-for="c in columns" :key="c">
                  <progress v-if="w.formats[c] === 'progress'" :value="Number(row[c])" max="100" />
                  <img
                    v-else-if="w.formats[c] === 'image' && /^https:\/\//i.test(String(row[c]))"
                    :src="String(row[c])"
                    alt=""
                    class="rounded-full size-7"
                    loading="lazy"
                    referrerpolicy="no-referrer"
                  />
                  <JsonTree v-else-if="w.formats[c] === 'json'" :value="json(row[c])" />
                  <span
                    v-else
                    :class="{ 'if-badge': w.formats[c] === 'badge' }"
                    :title="format(row[c])"
                    >{{ format(row[c], w.formats[c]) }}</span
                  >
                </td>
                <td v-if="w.rowActions?.length" class="if-action-cell">
                  <ActionButtons
                    :actions="w.rowActions"
                    :disabled="disabledAction"
                    @run="runAction($event, row)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <WidgetChart
          v-else-if="w.kind === 'chart'"
          :item="w"
          :rows="data.rows"
          :category="category"
        />
        <div v-else-if="w.kind === 'json'" class="mono overflow-auto">
          <JsonTree :value="json(w.field ? first?.[w.field] : first)" />
        </div>
        <WidgetCards
          v-else-if="['gallery', 'kanban', 'calendar'].includes(w.kind)"
          :item="w"
          :field="field"
          :columns="columns"
          :category="category"
          :rows="data.rows"
          @select="select"
          @run="runAction"
          :disabled-action="disabledAction"
          @change="(row, value) => change(w, row, category, value)"
        />
        <div v-else-if="w.kind === 'image'" class="if-placeholder">Choose an HTTPS image URL.</div>
        <dl v-else class="overflow-auto">
          <div
            v-for="c in columns"
            :key="c"
            class="grid grid-cols-[36%_1fr] gap-2 py-2 border-b app-border break-words"
          >
            <dt class="opacity-60">{{ w.labels[c] || c }}</dt>
            <dd class="min-w-0">{{ format(first?.[c], w.formats[c]) }}</dd>
          </div>
        </dl>
      </template>
      <div
        v-if="data.total != null && w.source && (w.kind === 'table' || data.total > w.limit)"
        class="flex gap-2 items-center text-xs opacity-70"
      >
        <span>{{ data.rows.length }} shown · {{ data.total }} total</span>
        <template v-if="w.mode === 'table' && (data.total > w.limit || number > 1)">
          <button
            class="if-btn ml-auto"
            :disabled="number === 1"
            @click="rt.pages.value[w.id] = number - 1"
          >
            ‹</button
          >{{ number
          }}<button
            class="if-btn"
            :disabled="number * w.limit >= data.total"
            @click="rt.pages.value[w.id] = number + 1"
          >
            ›
          </button>
        </template>
      </div>
    </template>
  </template>
  <Dialog
    modal
    :visible="!!record"
    :header="
      record?.mode === 'insert'
        ? 'New record'
        : record?.mode === 'delete'
          ? 'Delete record'
          : 'Edit record'
    "
    class="w-[30rem] max-w-[94vw]"
    @update:visible="record = undefined"
  >
    <RecordForm v-if="record" class="if-ui" v-bind="record" @done="closeRecord" />
  </Dialog>
</template>
