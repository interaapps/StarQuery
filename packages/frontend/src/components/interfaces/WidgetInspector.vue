<script setup lang="ts">
import EndpointSelect from '@/datasources/http/EndpointSelect.vue'
import { httpInputs, isRead, type HttpConfig } from '../../../../types/http.mts'
import InputMapping from '../workflows/InputMapping.vue'
import { computed, ref, watch } from 'vue'
import { isSqlDataSource } from '@/datasources/registry'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { canAccess, sourceContext } from '@/services/workspace-actions'
import { savedSqlApi } from '@/datasources/shared-sql/saved-sql'
import { loadRelations, type Relation } from '@/datasources/shared-sql/relations'
import type { SavedSql } from '@/types/sql'
import WorkflowPicker from '../workflows/WorkflowPicker.vue'
import RowActionSettings from '../workflows/RowActionSettings.vue'
import { useRuntime } from './runtime'
import { displays } from '../../../../types/interfaces.mts'
import { make, type Widget, type Layout } from './model'
const captions: Record<string, string> = {
  kanban: 'Group by',
  gallery: 'Image URL',
  calendar: 'Date',
  chart: 'X axis',
}
const props = defineProps<{ item: Widget; layout: Layout }>()
const emit = defineEmits<{ add: [widget: Widget] }>()
const rt = useRuntime(),
  ws = useWorkspaceStore()
const w = computed(() => props.item)
const source = computed(() => rt.source(w.value))
const options = computed(() =>
  rt.sources.value.filter(
    (s) =>
      w.value.kind !== 'button' ||
      (w.value.action === 'http' ? s.type === 'http' : isSqlDataSource(s.type, ws.serverInfo)),
  ),
)
const http = computed(() =>
  source.value?.type === 'http' ? (source.value.config as HttpConfig) : undefined,
)
const endpoints = computed(
  () =>
    http.value?.endpoints.filter(
      (ep) =>
        isRead(ep.method) ||
        (w.value.kind === 'button' && source.value && canAccess(source.value, true)),
    ) ?? [],
)
const endpoint = computed(() => endpoints.value.find((e) => e.id === w.value.table))
const variables = computed(() =>
  http.value && endpoint.value ? httpInputs(http.value, endpoint.value) : [],
)
function setInput(name: string, event: Event) {
  const values = { ...w.value.httpVariables }
  const value = (event.target as HTMLInputElement).value
  if (value === '') delete values[name]
  else values[name] = value
  w.value.httpVariables = values
}
const tables = ref<string[]>([]),
  saved = ref<Omit<SavedSql, 'query'>[]>([]),
  relations = ref<Relation[]>([])
const dataKinds = [
  'table',
  'gallery',
  'kanban',
  'calendar',
  'details',
  'form',
  'stat',
  'json',
  'image',
  'chart',
]
const targets = computed(() =>
  rt.page.value.widgets.filter(
    (x) =>
      x.id !== w.value.id &&
      (w.value.kind === 'button' && w.value.action === 'http'
        ? ['table', 'gallery'].includes(x.kind)
        : dataKinds.includes(x.kind) || x.kind === 'filter'),
  ),
)
const fields = computed(() => rt.resolve(w.value).columns)
const linked = computed(() => rt.widget(w.value.link))
const upstream = computed(() => (linked.value ? rt.resolve(linked.value).columns : []))
const actionTarget = computed(() => rt.widget(w.value.target))
const targetFields = computed(() =>
  actionTarget.value ? rt.resolve(actionTarget.value).columns : [],
)
const error = ref('')
watch(
  () => [source.value, w.value.mode],
  async (_, __, cleanup) => {
    const s = source.value,
      ctx = s && sourceContext(s)
    const abort = new AbortController()
    cleanup(() => abort.abort())
    tables.value = []
    saved.value = []
    relations.value = []
    error.value = ''
    if (!s || !ctx) return
    try {
      if (w.value.mode === 'table') {
        const { data } = await rt.client.get<{ name: string }[]>(rt.base(w.value) + '/tables', {
          signal: abort.signal,
        })
        tables.value = data.map((x) => x.name)
      } else if (w.value.mode === 'saved') {
        saved.value = await savedSqlApi(ctx).list(abort.signal)
      }
    } catch (e) {
      if (!abort.signal.aborted)
        error.value = e instanceof Error ? e.message : 'Could not load data'
    }
  },
  { immediate: true },
)
function changeAction() {
  w.value.source = ''
  w.value.table = ''
  w.value.httpVariables = undefined
  w.value.target = ''
  w.value.link = ''
  w.value.workflowId = undefined
  w.value.workflowColumns = undefined
  w.value.sql = ''
  w.value.saved = ''
  w.value.mode = w.value.action === 'sql' ? 'sql' : 'table'
}
function changeTable() {
  clearFields()
  relations.value = []
}
function changeEndpoint() {
  changeTable()
  w.value.httpVariables = undefined
  w.value.workflowColumns = undefined
  w.value.to = ''
}
function changeMode() {
  changeTable()
  Object.assign(w.value, { sql: '', saved: '', table: '' })
}
function changeLink() {
  w.value.from = ''
  w.value.to = ''
  w.value.workflowColumns = undefined
}
function reset() {
  const s = source.value
  const mode =
    w.value.kind === 'button' && w.value.action !== 'http'
      ? 'sql'
      : !s || isSqlDataSource(s.type, ws.serverInfo)
        ? 'table'
        : 'resource'
  Object.assign(w.value, {
    mode,
    table: '',
    sql: '',
    saved: '',
    link: '',
    httpVariables: undefined,
    workflowColumns: undefined,
  })
  clearFields()
}
function clearFields() {
  Object.assign(w.value, {
    fields: [],
    formats: {},
    labels: {},
    field: '',
    category: '',
    sort: '',
    filter: '',
    to: '',
    from: '',
  })
}
async function detect() {
  const s = source.value
  if (!s) return
  const result = await loadRelations(rt.client, s, canAccess(s, true))
  if (s !== source.value) return
  relations.value = result.links.filter(
    (l) =>
      l.columns.length === 1 && (l.table === w.value.table || l.referencedTable === w.value.table),
  )
  error.value =
    result.notice || (!relations.value.length ? 'No single-column relationships found.' : '')
}
function addRelation(r: Relation) {
  const reverse = r.referencedTable === w.value.table
  const table = reverse ? r.table : r.referencedTable
  emit(
    'add',
    make('table', {
      source: w.value.source,
      table,
      title: table,
      link: w.value.id,
      from: (reverse ? r.referencedColumns : r.columns)[0],
      to: (reverse ? r.columns : r.referencedColumns)[0],
    }),
  )
}
function toggle(field: string) {
  const list = w.value.fields.length ? w.value.fields : [...fields.value]
  const next = list.includes(field) ? list.filter((x) => x !== field) : [...list, field]
  if (next.length) w.value.fields = next
}
</script>
<template>
  <div class="if-fields">
    <label>Title<input v-model="w.title" /></label>
    <div class="if-pair">
      <label
        >Width<select v-model="w.width">
          <option v-for="n in 12" :key="n" :value="n">{{ n }} / 12</option>
        </select></label
      >
      <label
        >Height<select v-model="w.height">
          <option v-for="n in 24" :key="n" :value="n">{{ n }} units</option>
        </select></label
      >
    </div>
    <label v-if="w.kind !== 'group' && rt.page.value.widgets.some((x) => x.kind === 'group')"
      >Container<select v-model="w.parent">
        <option value="">Page</option>
        <option
          v-for="g in rt.page.value.widgets.filter((x) => x.kind === 'group')"
          :key="g.id"
          :value="g.id"
        >
          {{ g.title }}
        </option>
      </select></label
    >
    <label v-if="w.kind === 'text'"
      >Markdown<textarea v-model="w.content" rows="8" placeholder="## Heading" />
    </label>
    <template v-else-if="w.kind === 'filter'">
      <label
        >Input<select v-model="w.display">
          <option v-for="t in displays.filter" :key="t">{{ t }}</option>
        </select></label
      >
      <label v-if="w.display === 'select'"
        >Options, one per line<textarea v-model="w.content" />
      </label>
      <small>Choose this filter under Connected to on each destination.</small>
    </template>
    <template v-else-if="w.kind === 'button'">
      <label
        >On click<select v-model="w.action" @change="changeAction">
          <option value="refresh">Refresh data</option>
          <option value="navigate">Go to page</option>
          <option value="set">Set column value</option>
          <option value="insert">Create record</option>
          <option value="update">Edit selection</option>
          <option value="delete">Delete selection</option>
          <option value="export">Export CSV</option>
          <option value="sql">Run SQL</option>
          <option value="http">Send HTTP request</option>
          <option value="workflow">Run workflow</option>
          <option value="download">Download object</option>
          <option value="redis">Delete Redis key</option>
        </select></label
      >
      <label v-if="w.action === 'navigate'"
        >Page<select v-model="w.target">
          <option v-for="p in layout.pages" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select></label
      >
      <template v-else-if="w.action === 'workflow'">
        <label
          >Row context<select v-model="w.link" @change="w.workflowColumns = undefined">
            <option value="">Ask for inputs</option>
            <option
              v-for="t in targets.filter((t) => ['table', 'gallery'].includes(t.kind))"
              :key="t.id"
              :value="t.id"
            >
              Selected · {{ t.title }}
            </option>
          </select></label
        >
        <WorkflowPicker
          v-model="w.workflowId"
          v-model:columns="w.workflowColumns"
          :fields="upstream"
          :row="!!w.link"
        />
      </template>
      <label v-else-if="!['refresh', 'sql', 'http'].includes(w.action)"
        >Target table<select v-model="w.target">
          <option v-for="t in targets.filter((t) => t.kind === 'table')" :key="t.id" :value="t.id">
            {{ t.title }}
          </option>
        </select></label
      >
      <template v-if="w.action === 'set'">
        <label
          >Column<select v-model="w.field">
            <option v-for="f in targetFields" :key="f">{{ f }}</option>
          </select></label
        >
        <label>New value<input v-model="w.value" /></label>
        <small
          >Publishing allows operators to apply this value to any row of the target SQL
          table.</small
        >
      </template>
      <label>Confirmation message<input v-model="w.confirm" placeholder="Optional" /></label>
      <template v-if="w.action !== 'navigate'">
        <h4>After success</h4>
        <label>Notification<input v-model="w.success" placeholder="Optional" /></label>
        <label
          >Navigate to<select v-model="w.afterPage">
            <option value="">Stay on page</option>
            <option v-for="p in layout.pages" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select></label
        >
      </template>
    </template>
    <template
      v-if="
        dataKinds.includes(w.kind) || (w.kind === 'button' && ['sql', 'http'].includes(w.action))
      "
    >
      <h4>Data</h4>
      <label
        >Datasource<select v-model="w.source" @change="reset">
          <option value="">Use connected component</option>
          <option v-for="s in options" :key="s.id" :value="s.id">{{ s.name }}</option>
        </select></label
      >
      <template v-if="source">
        <label v-if="isSqlDataSource(source.type, ws.serverInfo)"
          >Mode<select v-model="w.mode" @change="changeMode">
            <option value="table" v-if="w.kind !== 'button'">Table</option>
            <option value="sql">SQL</option>
            <option value="saved">Saved SQL / view</option>
          </select></label
        >
        <label v-if="w.mode === 'table'"
          >Table<select v-model="w.table" @change="changeTable">
            <option value="">Choose table…</option>
            <option v-for="t in tables" :key="t">{{ t }}</option>
          </select></label
        >
        <template v-else-if="http">
          <label
            >HTTP endpoint<EndpointSelect v-model="w.table" :endpoints="endpoints" show-clear @change="changeEndpoint" /></label
          >
          <small v-if="endpoint" class="break-all">{{ endpoint.path }}</small>
          <small v-if="w.kind === 'button'">Review and supply missing inputs before sending.</small>
          <small v-else>Read endpoints load automatically. Use a button for writes.</small>
          <label v-for="v in variables" :key="v.name"
            >{{ v.name }} · {{ v.type }}
            <input
              :value="w.httpVariables?.[v.name] ?? ''"
              :placeholder="
                v.value ||
                (v.optional ? 'Optional' : w.kind === 'button' ? 'Ask when running' : 'Required')
              "
              @change="setInput(v.name, $event)"
            />
          </label>
        </template>
        <label v-else-if="w.mode === 'resource'"
          >{{
            source.type === 'mongodb'
              ? 'Database/collection'
              : source.type === 'elasticsearch'
                ? 'Index'
                : 'Resource path'
          }}<input v-model.lazy="w.table"
        /></label>
        <label v-else-if="w.mode === 'sql'"
          >SQL<textarea
            v-model="w.sql"
            class="mono"
            rows="6"
            placeholder="SELECT * FROM orders WHERE customer_id = :id"
          />
        </label>
        <label v-else
          >Saved entry<select v-model="w.saved">
            <option value="">Choose entry…</option>
            <option v-for="s in saved" :key="s.id" :value="s.id">
              {{ s.name }} · {{ s.kind }}
            </option>
          </select></label
        >
        <small v-if="w.mode === 'saved'">Only accessible with the account that saved it.</small>
        <label v-if="w.kind !== 'button'"
          >Rows per request<input
            type="number"
            :value="w.limit"
            min="1"
            max="1000"
            @change="
              w.limit = Math.max(
                1,
                Math.min(1000, Math.floor(Number(($event.target as HTMLInputElement).value))),
              )
            "
        /></label>
        <div v-if="w.mode === 'table' && fields.length" class="if-pair">
          <label
            >Sort<select v-model="w.sort">
              <option value="">Default</option>
              <option v-for="f in fields" :key="f">{{ f }}</option>
            </select></label
          >
          <label
            >Direction<select v-model="w.desc">
              <option :value="false">Asc</option>
              <option :value="true">Desc</option>
            </select></label
          >
        </div>
      </template>
      <label
        >Connected to<select v-model="w.link" @change="changeLink">
          <option value="">None</option>
          <option v-for="t in targets" :key="t.id" :value="t.id">
            {{ t.title }} · {{ t.kind }}
          </option>
        </select></label
      >
      <InputMapping
        v-if="http && linked && w.kind === 'button'"
        v-model="w.workflowColumns"
        :inputs="variables.map((v) => v.name)"
        :optional="
          variables
            .filter((v) => v.optional || v.value || w.httpVariables?.[v.name] != null)
            .map((v) => v.name)
        "
        :fields="upstream"
      />
      <template v-else-if="linked && source">
        <label v-if="linked.kind !== 'filter'"
          >Selected row field<select v-model="w.from">
            <option v-for="f in upstream" :key="f">{{ f }}</option>
          </select></label
        >
        <label v-if="http"
          >Send as variable<select v-model="w.to">
            <option value="">Choose variable…</option>
            <option v-for="v in variables" :key="v.name" :value="v.name">{{ v.name }}</option>
          </select></label
        >
        <label v-else-if="w.mode === 'sql' || w.mode === 'saved'"
          >Parameter name<input v-model="w.to" placeholder="id"
        /></label>
        <label v-else
          >Match column<select v-model="w.to">
            <option value="">
              {{ linked.kind === 'filter' ? 'All fields' : 'Choose field…' }}
            </option>
            <option v-for="f in fields" :key="f">{{ f }}</option>
          </select></label
        >
      </template>
      <template v-if="w.kind === 'table' && source && w.table && w.mode === 'table'">
        <button class="if-btn" @click="detect">Find relationships</button>
        <button
          v-for="r in relations"
          :key="r.name + r.table"
          class="if-btn"
          @click="addRelation(r)"
        >
          + {{ r.table }}.{{ r.columns[0] }} → {{ r.referencedTable }}
        </button>
      </template>
      <small v-if="linked && w.mode === 'table' && source">{{
        rt.relationship(w)
          ? 'Matching records fetched from the table.'
          : 'Matches loaded rows only.'
      }}</small>
      <small v-if="error">{{ error }}</small>
      <template v-if="w.kind !== 'button'">
        <h4>Display</h4>
        <label v-if="w.kind === 'stat'"
          >Calculation<select v-model="w.display">
            <option v-for="t in displays.stat" :key="t">
              {{ t }}
            </option>
          </select></label
        >
        <label v-if="w.kind === 'chart'"
          >Chart type<select v-model="w.display">
            <option v-for="t in displays.chart" :key="t">{{ t }}</option>
          </select></label
        >
        <label v-if="['kanban', 'gallery', 'calendar', 'chart'].includes(w.kind)"
          >{{ captions[w.kind]
          }}<select v-model="w.category">
            <option value="">Auto</option>
            <option v-for="f in fields" :key="f">{{ f }}</option>
          </select></label
        >
        <label v-if="!['details', 'form', 'table'].includes(w.kind)"
          >{{ w.kind === 'chart' ? 'Y axis' : 'Field'
          }}<select v-model="w.field">
            <option value="">{{ w.kind === 'chart' ? 'Count by X' : 'Auto' }}</option>
            <option v-for="f in fields" :key="f">{{ f }}</option>
          </select></label
        >
        <label v-if="w.kind === 'image' && !w.field"
          >Image URL<input v-model="w.content" placeholder="https://…"
        /></label>
        <template v-if="fields.length">
          <label
            >Filter loaded rows<select v-model="w.filter">
              <option value="">None</option>
              <option v-for="f in fields" :key="f">{{ f }}</option>
            </select></label
          >
          <label v-if="w.filter">Equals<input v-model="w.value" /></label>
          <details v-if="['table', 'details', 'form', 'gallery', 'stat'].includes(w.kind)">
            <summary>Fields & formatting</summary>
            <div v-for="f in fields" :key="f" class="my-2 grid gap-1">
              <label class="if-check"
                ><input
                  type="checkbox"
                  :checked="!w.fields.length || w.fields.includes(f)"
                  @change="toggle(f)"
                />{{ f }}</label
              >
              <input v-model="w.labels[f]" placeholder="Display name" />
              <select v-model="w.formats[f]" aria-label="Format">
                <option value="">Default</option>
                <option
                  v-for="t in [
                    'badge',
                    'date',
                    'boolean',
                    'EUR',
                    'USD',
                    'cents',
                    'progress',
                    'image',
                    'json',
                  ]"
                  :key="t"
                >
                  {{ t }}
                </option>
              </select>
            </div>
          </details>
        </template>
        <template
          v-if="
            ['table', 'form', 'kanban', 'gallery', 'calendar'].includes(w.kind) &&
            source &&
            w.mode === 'table'
          "
        >
          <h4>Record actions</h4>
          <label class="if-check"><input type="checkbox" v-model="w.create" />Create</label>
          <label class="if-check"><input type="checkbox" v-model="w.edit" />Edit</label>
          <label class="if-check"><input type="checkbox" v-model="w.remove" />Delete</label>
          <small
            >Requires datasource write access. Edits and deletions require a primary key.</small
          >
        </template>
      </template>
    </template>
    <RowActionSettings
      v-if="w.kind === 'table' || w.kind === 'gallery'"
      :key="w.id"
      v-model="w.rowActions"
      :item="w"
      :fields="fields"
    />
  </div>
</template>
