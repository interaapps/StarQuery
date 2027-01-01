<script setup lang="ts">
import { computed, ref } from 'vue'
const props = defineProps<{ rows: Record<string, unknown>[] }>()
type Node = {
  label: string
  depth: number
  details: string
  cost: number
  rows?: number
  parent?: Node
}
const nodes = computed(() => {
  const out: Node[] = []
  const ids = new Map<number, Node>()
  function visit(value: unknown, label: string, parent?: Node) {
    if (typeof value === 'string' && /^\s*[\[{]/.test(value)) {
      try {
        visit(JSON.parse(value), label, parent)
        return
      } catch {
        /* text plan */
      }
    }
    if (Array.isArray(value)) {
      for (const child of value) visit(child, label, parent)
      return
    }
    if (!value || typeof value !== 'object') {
      out.push({
        label: String(value),
        parent,
        depth: parent ? parent.depth + 1 : 0,
        cost: 0,
        details: '',
      })
      return
    }
    const data = value as Record<string, unknown>
    if (data.Plan && Object.keys(data).length === 1) {
      visit(data.Plan, 'Plan', parent)
      return
    }
    if (data.query_block && Object.keys(data).length === 1) {
      visit(data.query_block, 'Query', parent)
      return
    }
    if (data.parent != null) parent = ids.get(Number(data.parent))
    const children = Object.entries(data).filter(
      ([k, v]) =>
        v &&
        typeof v === 'object' &&
        k !== 'cost_info' &&
        (!Array.isArray(v) || v.some((child) => typeof child === 'object')),
    )
    const costs = data.cost_info as Record<string, string> | undefined
    const node: Node = {
      parent,
      depth: parent ? parent.depth + 1 : 0,
      label: [
        data.detail ?? data['Node Type'] ?? data.access_type ?? label,
        data['Relation Name'] ?? data.table_name,
      ]
        .filter(Boolean)
        .join(' · '),
      cost: Number(data['Total Cost'] ?? costs?.query_cost ?? costs?.prefix_cost ?? 0),
      rows: Number(data['Plan Rows'] ?? data.rows_examined_per_scan ?? data.rows ?? NaN),
      details: JSON.stringify(
        Object.fromEntries(
          Object.entries(data).filter(([key]) => !children.some(([k]) => k === key)),
        ),
        null,
        2,
      ),
    }
    if (data.id != null) ids.set(Number(data.id), node)
    out.push(node)
    for (const [key, v] of children) visit(v, key, node)
  }
  for (const row of props.rows) {
    const first = Object.values(row)[0]
    if (Object.keys(row).length === 1) visit(first, 'Plan')
    else visit(row, 'Plan')
  }
  return out
})
const max = computed(() => Math.max(1, ...nodes.value.map((n) => n.cost)))
const selected = ref(0)
const collapsed = ref(new Set<number>())
const visible = computed(() => {
  const hidden = new Set<Node>()
  return nodes.value.map((node, i) => {
    const hide = node.parent && hidden.has(node.parent)
    if (hide || collapsed.value.has(i)) hidden.add(node)
    return !hide
  })
})
function toggle(i: number) {
  selected.value = i
  if (collapsed.value.has(i)) collapsed.value.delete(i)
  else collapsed.value.add(i)
}
</script>
<template>
  <div class="sql-details grid grid-cols-[3fr_2fr] h-[52vh] text-xs gap-4">
    <div class="overflow-auto">
      <button
        v-for="(n, i) in nodes"
        :key="i"
        v-show="visible[i]"
        :style="{ paddingLeft: n.depth * 16 + 8 + 'px' }"
        :class="[
          'flex flex-col w-full items-start border-b app-border py-2 gap-1 hover:bg-neutral-500/10 text-left',
          selected === i ? 'bg-neutral-500/10' : '',
        ]"
        @click="toggle(i)"
      >
        <span
          :class="[
            /seq scan|^scan |^all /i.test(n.label) ? 'text-amber-500' : '',
            'mono whitespace-pre-wrap',
          ]"
          ><i
            v-if="nodes[i + 1]?.parent === n"
            :class="['ti mr-1', collapsed.has(i) ? 'ti-chevron-right' : 'ti-chevron-down']"
          />{{ n.label }}</span
        >
        <span class="opacity-60" v-if="Number.isFinite(n.rows)"
          >{{ n.rows }} estimated {{ n.rows === 1 ? 'row' : 'rows' }}</span
        >
        <span v-if="n.cost" class="w-full flex items-center gap-2"
          ><span
            class="h-1 rounded"
            :class="n.cost === max ? 'bg-amber-500' : 'bg-primary'"
            :style="{ width: (70 * n.cost) / max + '%' }"
          />{{ n.cost }} cost</span
        >
      </button>
    </div>
    <pre class="border-l app-border pl-4 mono whitespace-pre-wrap overflow-auto">{{
      nodes[selected]?.details
    }}</pre>
  </div>
</template>
