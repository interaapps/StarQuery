<script setup lang="ts" generic="S extends keyof AdminRecords">
import { computed, ref, shallowRef, watch } from 'vue'
import { useDebounce } from '@vueuse/core'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Select from 'primevue/select'
import { fetchAdminPage } from '@/services/admin-api'
import { getErrorMessage } from '@/services/error-message'
import { useWorkspaceStore } from '@/stores/workspace-store'
import type { AdminRecords } from '@/types/admin'

const props = defineProps<{
  section: S
  revision: number
  search: string
  filters: Record<string, string>
  empty: string
  icon: string
}>()
defineSlots<{ default(props: { records: AdminRecords[S][] }): unknown }>()
const route = useRoute()
const router = useRouter()
const workspace = useWorkspaceStore()
const term = ref('')
const query = useDebounce(term, 220)
const filter = ref('')
const page = ref(1)
const size = ref(20)
const total = ref(0)
const records = shallowRef<AdminRecords[S][]>([])
const loading = ref(false)
const error = ref('')
const roleId = computed(() =>
  props.section === 'users' && typeof route.query.role === 'string' ? route.query.role : undefined,
)
const filtered = computed(() => Boolean(query.value.trim() || filter.value || roleId.value))
const pages = computed(() => Math.max(1, Math.ceil(total.value / size.value)))
const retry = ref(0)
const list = ref<HTMLElement>()

function resetFilters() {
  term.value = ''
  filter.value = ''
  if (roleId.value) void router.replace({ query: {} })
}

watch([query, filter, size, roleId], () => {
  page.value = 1
})
watch(
  [query, filter, size, page, roleId, () => props.revision, retry],
  async (_, __, onCleanup) => {
    const request = new AbortController()
    onCleanup(() => request.abort())
    loading.value = true
    error.value = ''
    try {
      const result = await fetchAdminPage(
        await workspace.getClient(),
        props.section,
        {
          page: page.value,
          size: size.value,
          q: query.value.trim(),
          filter: filter.value,
          roleId: roleId.value,
        },
        request.signal,
      )
      if (request.signal.aborted) return
      total.value = result.total
      if (page.value > pages.value) {
        page.value = pages.value
        return
      }
      records.value = result.records
      if (list.value) list.value.scrollTop = 0
    } catch (e) {
      if (!request.signal.aborted) error.value = getErrorMessage(e, 'Could not load this list.')
    } finally {
      if (!request.signal.aborted) loading.value = false
    }
  },
  { immediate: true },
)
</script>

<template>
  <div class="admin-list">
    <div class="flex flex-wrap gap-2 items-center mb-4">
      <label
        class="flex items-center gap-2.5 px-3 h-9 rounded-lg border app-border min-w-0 flex-1 max-w-[25rem] focus-within:border-primary-500"
      >
        <i class="ti ti-search text-base muted" aria-hidden="true" />
        <input
          v-model="term"
          :placeholder="search"
          :aria-label="search"
          maxlength="255"
          class="outline-none text-sm min-w-0 w-full"
          type="search"
        />
      </label>
      <select
        v-model="filter"
        class="h-9 text-sm border app-border rounded-lg px-2 app-bg cursor-pointer"
        :aria-label="filters['']"
      >
        <option v-for="(label, value) in filters" :key="value" :value="value">{{ label }}</option>
      </select>
      <RouterLink
        v-if="roleId"
        class="chip max-w-48"
        to="/admin/users"
        aria-label="Clear role filter"
      >
        <span class="truncate">{{ route.query.label || 'Role filter' }}</span
        ><i class="ti ti-x" />
      </RouterLink>
      <Button
        v-if="filtered"
        size="small"
        text
        severity="secondary"
        label="Reset"
        @click="resetFilters"
      />
    </div>

    <div ref="list" class="directory" :aria-busy="loading">
      <div v-if="error" role="alert" class="placeholder">
        <i class="ti ti-alert-circle" />{{ error }}
        <Button size="small" outlined label="Try again" @click="retry++" />
      </div>
      <div v-else-if="loading && !records.length" class="placeholder" role="status">
        <i class="ti ti-loader-2 animate-spin" />Loading…
      </div>
      <div v-else-if="!records.length" class="placeholder" role="status">
        <i :class="filtered ? 'ti ti-search-off' : icon" />
        <strong>{{ filtered ? 'No matching results' : empty }}</strong>
        <span class="muted" v-if="filtered">Try a different search or clear the filters.</span>
      </div>
      <div v-else :class="{ 'opacity-60 pointer-events-none': loading }">
        <slot :records="records" />
      </div>
    </div>
    <div
      v-if="!error && total"
      class="flex flex-wrap items-center justify-between gap-2 pt-3 text-xs muted tabular-nums"
    >
      <span aria-live="polite"
        >{{ (page - 1) * size + 1 }}–{{ Math.min(page * size, total) }} of {{ total }}</span
      >
      <div class="flex items-center gap-2">
        <Select
          v-model="size"
          size="small"
          aria-label="Rows per page"
          class="border-0 shadow-none text-xs"
          :options="[10, 20, 50, 100]"
        >
          <template #value>{{ size }} per page</template>
        </Select>
        <Button
          size="small"
          text
          severity="secondary"
          icon="ti ti-chevron-left"
          aria-label="Previous page"
          :disabled="loading || page === 1"
          @click="page--"
        />
        <span>{{ page }} / {{ pages }}</span>
        <Button
          size="small"
          text
          severity="secondary"
          icon="ti ti-chevron-right"
          aria-label="Next page"
          :disabled="loading || page >= pages"
          @click="page++"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.admin-list {
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.directory {
  overflow: auto;
  min-height: 0;
  border: 1px solid var(--app-border-color);
  border-radius: 12px;
}
.placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.65rem;
  padding: 4rem 1rem;
  text-align: center;
  font-size: 0.875rem;
}
.placeholder > i {
  font-size: 1.75rem;
  color: var(--p-text-muted-color);
}
</style>
