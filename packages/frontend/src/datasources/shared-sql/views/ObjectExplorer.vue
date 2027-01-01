<script setup lang="ts">
import { computed, ref, onMounted, watch } from 'vue'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import { createBackendClient } from '@/services/backend-api'
import { openSql, openTable } from '@/services/workspace-actions'
import { getErrorMessage } from '@/services/error-message'
import type { SQLTableDetails, SQLQueryTabData } from '@/types/sql'
import { browseSchema } from '../lookup-literal'

const props = defineProps<{ data: SQLQueryTabData; tables: string[]; schema?: unknown }>()
const emit = defineEmits<{ close: [] }>()
type Item = { name: string; kind: string; definition?: string }
const available = ref<Item[]>([])
const error = ref(''),
  search = ref(''),
  kind = ref('')
const selected = ref<Item>()
const details = ref<SQLTableDetails>()
watch(selected, async (item, _, cleanup) => {
  details.value = undefined
  if (!item || item.kind !== 'Table') return
  const controller = new AbortController()
  cleanup(() => controller.abort())
  try {
    const path =
      '/api/projects/' +
      props.data.projectId +
      '/sources/' +
      props.data.sourceId +
      '/tables/' +
      encodeURIComponent(item.name)
    const { data } = await client.get<SQLTableDetails>(path, { signal: controller.signal })
    if (!controller.signal.aborted) details.value = data
  } catch (e) {
    if (!controller.signal.aborted) error.value = getErrorMessage(e, 'Could not load table columns')
  }
})
const client = createBackendClient(props.data.serverUrl)
const all = computed<Item[]>(() => [
  ...props.tables.map((name) => ({ name, kind: 'Table' })),
  ...available.value,
])
const kinds = computed(() => [...new Set(all.value.map((i) => i.kind))])
const filtered = computed(() =>
  all.value.filter(
    (i) =>
      (!kind.value || i.kind === kind.value) &&
      i.name.toLowerCase().includes(search.value.toLowerCase()),
  ),
)
const mysql =
  "SELECT 'View' AS kind,TABLE_NAME AS name,VIEW_DEFINITION AS definition FROM information_schema.VIEWS WHERE TABLE_SCHEMA=DATABASE() UNION ALL SELECT ROUTINE_TYPE,ROUTINE_NAME,ROUTINE_DEFINITION FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=DATABASE() UNION ALL SELECT 'Trigger',TRIGGER_NAME,ACTION_STATEMENT FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() UNION ALL SELECT 'Event',EVENT_NAME,EVENT_DEFINITION FROM information_schema.EVENTS WHERE EVENT_SCHEMA=DATABASE()"
const catalogs: Record<string, string> = {
  postgres:
    "SELECT CASE c.relkind WHEN 'v' THEN 'View' WHEN 'm' THEN 'Materialized view' ELSE 'Sequence' END AS kind,c.relname AS name, CASE WHEN c.relkind IN ('v','m') THEN pg_get_viewdef(c.oid,true) END AS definition FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('m','v','S') AND n.nspname=:schema UNION ALL SELECT CASE WHEN p.prokind='p' THEN 'Procedure' ELSE 'Function' END,p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',pg_get_functiondef(p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=:schema AND p.prokind IN ('p','f') UNION ALL SELECT 'Trigger',t.tgname,pg_get_triggerdef(t.oid) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE NOT t.tgisinternal AND n.nspname=:schema",
  sqlite:
    "SELECT upper(substr(type,1,1))||substr(type,2) AS kind,name,sql AS definition FROM sqlite_master WHERE type IN ('view','trigger','index') AND sql IS NOT NULL",
  mysql,
  mariadb: mysql,
  duckdb:
    "SELECT 'View' AS kind, view_name AS name,sql AS definition FROM duckdb_views() WHERE NOT internal UNION ALL SELECT 'Sequence',sequence_name,sql FROM duckdb_sequences()",
  mssql:
    "SELECT type_desc AS kind,name,OBJECT_DEFINITION(object_id) AS definition FROM sys.objects WHERE schema_id=SCHEMA_ID(:schema) AND type IN ('V','P','FN','IF','TF','TR','SO')",
  oracle:
    "SELECT object_type AS \"kind\",object_name AS \"name\" FROM user_objects WHERE object_type IN ('VIEW','MATERIALIZED VIEW','SEQUENCE','FUNCTION','PROCEDURE','TRIGGER')",
  cockroachdb:
    "SELECT 'View' AS kind,table_name AS name,view_definition AS definition FROM information_schema.views WHERE table_schema=:schema UNION ALL SELECT 'Sequence',sequence_name,NULL FROM information_schema.sequences WHERE sequence_schema=:schema",
  clickhouse:
    "SELECT engine AS kind,name,create_table_query AS definition FROM system.tables WHERE database=currentDatabase() AND engine LIKE '%View%'",
}
onMounted(async () => {
  const type = props.data.sourceType ?? 'mysql'
  const query = catalogs[type]
  if (!query) return
  try {
    const result = await client.post(
      '/api/projects/' + props.data.projectId + '/sources/' + props.data.sourceId + '/query',
      { query, parameters: { schema: browseSchema(type, props.schema) ?? 'public' } },
    )
    available.value = result.data.results[0].rows ?? []
  } catch (e) {
    error.value = getErrorMessage(e, 'Could not load catalog')
  }
})
function open(o: Item) {
  if (o.kind === 'Table') openTable(props.data, o.name)
  else if (o.definition) openSql(props.data, o.definition, o.name)
  else return
  emit('close')
}
</script>
<template>
  <p v-if="error" class="text-red-500 text-xs mb-3">{{ error }}</p>
  <div class="flex gap-2">
    <InputText
      v-model="search"
      class="flex-1"
      size="small"
      placeholder="Find database object"
      autofocus
    />
    <select v-model="kind" class="text-sm border app-border rounded px-2 bg-transparent">
      <option value="">All objects</option>
      <option v-for="k in kinds" :key="k">{{ k }}</option>
    </select>
  </div>
  <div class="sql-details grid grid-cols-[2fr_3fr] mt-4 h-[48vh] text-xs">
    <div class="overflow-auto border-r app-border pr-3">
      <button
        v-for="(o, i) of filtered"
        :key="i"
        :class="[
          'flex gap-3 justify-between py-2 px-2 w-full text-left hover:bg-neutral-500/10 rounded',
          selected?.kind === o.kind && selected?.name === o.name ? 'bg-neutral-500/10' : '',
        ]"
        @click="selected = o"
        @dblclick="open(o)"
      >
        <span class="truncate mono">{{ o.name }}</span
        ><span class="opacity-60 shrink-0">{{ o.kind }}</span>
      </button>
    </div>
    <div class="overflow-auto pl-4">
      <template v-if="selected"
        ><h3 class="font-semibold mb-3">{{ selected.name }}</h3>
        <Button
          v-if="selected.kind === 'Table' || selected.definition"
          size="small"
          severity="secondary"
          :label="selected.kind === 'Table' ? 'Open table' : 'Open definition in editor'"
          @click="open(selected)"
        />
        <div v-if="details" class="mt-4">
          <div
            v-for="field in details.columns"
            :key="field.name"
            class="flex items-center justify-between gap-2 mono py-2 border-b app-border"
          >
            <span>{{ field.name }} {{ field.primaryKey ? '· PK' : '' }}</span
            ><span class="opacity-60">{{ field.type }} {{ field.nullable ? '' : 'NOT NULL' }}</span>
          </div>
        </div>
        <pre v-else-if="selected.definition" class="mono whitespace-pre-wrap break-words mt-4">{{
          selected.definition
        }}</pre>
      </template>
      <p v-else class="opacity-60">Select an object to inspect it.</p>
    </div>
  </div>
</template>
