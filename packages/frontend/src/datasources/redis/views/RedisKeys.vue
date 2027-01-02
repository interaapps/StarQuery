<script setup lang="ts">
import { computed, ref } from 'vue'
import { remaining } from '../ttl'
import Tree from 'primevue/tree'
import type { TreeNode } from 'primevue/treenode'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import type { DataSourceResourceItem } from '@/types/datasources'
const props = defineProps<{ items: DataSourceResourceItem[]; elapsed: number; more?: boolean }>()
const emit = defineEmits<{ open: [key: string] }>()
const visible = ref(false)
const memory = ref(false)
const tree = computed(() => {
  const nodes: TreeNode[] = []
  const lookup = new Map<string, TreeNode>()
  for (const item of props.items) {
    const parts = item.name.split(':')
    let parent = nodes,
      path = ''
    const bytes = typeof item.metadata?.bytes === 'number' ? item.metadata.bytes : null
    for (const segment of parts.slice(0, 32).slice(0, Math.min(32, parts.length - 1))) {
      path += segment + ':'
      let folder = lookup.get(path)
      if (!folder) {
        folder = {
          key: 'prefix:' + path,
          label: segment + ':',
          children: [],
          data: { bytes: 0, count: 0, measured: 0 },
        }
        lookup.set(path, folder)
        parent.push(folder)
      }
      folder.data.count++
      if (bytes !== null) {
        folder.data.measured++
        folder.data.bytes += bytes
      }
      parent = folder.children!
    }
    parent.push({
      key: 'key:' + item.path,
      leaf: true,
      label: item.name.slice(path.length),
      data: { item, bytes },
    })
  }
  return nodes
})
const prefixes = computed(() =>
  [...tree.value].sort((a, b) => (b.data.bytes ?? 0) - (a.data.bytes ?? 0)),
)
function open(path: string) {
  visible.value = false
  emit('open', path)
}
</script>
<template>
  <Button
    label="Keyspace"
    icon="ti ti-binary-tree"
    size="small"
    text
    severity="secondary"
    @click="visible = true"
  />
  <Dialog v-model:visible="visible" header="Redis keyspace" modal class="w-[40rem] max-w-[94vw]">
    <div class="flex items-center justify-between mb-2">
      <span class="text-xs opacity-70"
        >{{ items.length }} loaded keys{{ more ? ' · partial scan' : '' }}</span
      >
      <Button
        text
        size="small"
        :label="memory ? 'Prefix tree' : 'Memory by prefix'"
        :icon="memory ? 'ti ti-binary-tree' : 'ti ti-chart-bar'"
        @click="memory = !memory"
      />
    </div>
    <Tree
      v-if="!memory"
      :value="tree"
      class="max-h-[55vh] overflow-auto text-sm p-0"
      filter
      filter-placeholder="Filter keys"
    >
      <template #default="{ node }"
        ><button
          v-if="node.leaf"
          class="mono text-xs hover:underline break-all text-left"
          @click="open(node.data.item.path)"
        >
          {{ node.label }}
          <span class="ml-2 opacity-60 tabular-nums">{{
            remaining(node.data.item.metadata?.ttlMs, elapsed)
          }}</span></button
        ><span v-else class="mono text-xs"
          >{{ node.label }} <span class="opacity-60">{{ node.data.count }}</span></span
        ></template
      >
    </Tree>
    <div v-else class="max-h-[55vh] overflow-auto">
      <div v-for="node in prefixes" :key="node.key" class="border-b app-border py-2 text-xs">
        <div class="flex items-center gap-3">
          <span class="mono truncate grow">{{ node.label }}</span
          ><span class="opacity-60">{{ node.leaf ? 1 : node.data.count }} keys</span>
          <span class="mono">{{
            node.data.bytes == null || node.data.measured === 0
              ? 'Unavailable'
              : node.data.bytes.toLocaleString() + ' B'
          }}</span>
        </div>
        <div
          class="mt-1 h-1 rounded bg-primary-500/60"
          :style="{ width: (100 * node.data.bytes) / (prefixes[0]?.data.bytes || 1) + '%' }"
        />
      </div>
      <p class="text-xs opacity-60 mt-3">
        Estimated MEMORY USAGE of loaded keys. Unavailable measurements are excluded.
      </p>
    </div>
  </Dialog>
</template>
