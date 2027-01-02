<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useStorage } from '@vueuse/core'
import Button from 'primevue/button'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useAuthStore } from '@/stores/auth-store'
import { isVersion, repository, type ServerUpdate } from '../../../../types/updates.mts'

const workspace = useWorkspaceStore()
const auth = useAuthStore()
const result = ref<ServerUpdate>()
const loading = ref(false)
const dismissed = useStorage<Record<string, string>>('starquery.dismissed-server-updates.v1', {})
const scope = computed(() =>
  JSON.stringify([workspace.currentServer?.url, workspace.currentServerId, auth.currentUser?.id]),
)
const target = computed(() =>
  result.value?.status === 'available' && isVersion(result.value.version)
    ? result.value.version
    : undefined,
)
const show = computed(() => target.value && dismissed.value[scope.value] !== target.value)
const releaseFiles = computed(() => 'https://github.com/' + repository + '/blob/v' + target.value)
async function check(manual: boolean) {
  const key = scope.value
  loading.value = true
  try {
    const client = await workspace.getClient()
    const { data } = await client.get<ServerUpdate>('/api/admin/updates', {
      params: manual ? { refresh: true } : {},
      timeout: 10000,
    })
    if (key !== scope.value || (!isVersion(data?.current) && data?.current !== 'dev')) return
    result.value = data
    if (manual) delete dismissed.value[key]
  } catch {
    // Older servers have no update route. Keep administration usable.
    if (key === scope.value && manual && result.value) result.value.status = 'error'
  } finally {
    if (key === scope.value) loading.value = false
  }
}
watch(
  scope,
  () => {
    result.value = undefined
    void check(false)
  },
  { immediate: true },
)
</script>
<template>
  <section
    v-if="result"
    class="flex flex-wrap items-center gap-3 text-sm mb-5 shrink-0"
    :class="show ? 'upgrade p-4 rounded-lg' : 'muted'"
    aria-label="Server updates"
  >
    <i class="ti" :class="show ? 'ti-cloud-download text-xl' : 'ti-server-2'" />
    <div class="flex-1 min-w-48" aria-live="polite">
      <template v-if="show">
        <h2 class="font-semibold">StarQuery Server {{ target }} is available</h2>
        <p class="muted text-xs mt-1">
          Running {{ result.current }} · Back up the metastore before upgrading.
        </p>
        <code class="block text-xs mt-1 select-all break-all"
          >{{
            result.dockerHub ? 'interaapps/starquery' : 'ghcr.io/interaapps/starquery-backend'
          }}:{{ target }}</code
        >
      </template>
      <template v-else>
        Server {{ result.current }}
        <span v-if="result.status === 'error'"> · Could not check for updates</span>
        <span v-else-if="result.status === 'disabled'"> · Update checks disabled</span>
        <span v-else-if="result.status === 'current'"> · Up to date</span>
      </template>
      <span v-if="result.checkedAt" class="text-xs muted" :class="show ? 'block mt-1' : 'ml-2'"
        >Last checked {{ new Date(result.checkedAt).toLocaleString() }}</span
      >
    </div>
    <template v-if="show">
      <a
        :href="releaseFiles + '/docs/deploy/upgrading.md'"
        target="_blank"
        rel="noreferrer"
        class="font-semibold hover:underline"
        >Upgrade guide <i class="ti ti-arrow-up-right"
      /></a>
      <a
        :href="releaseFiles + '/CHANGELOG.md'"
        target="_blank"
        rel="noreferrer"
        class="hover:underline"
        >Release notes</a
      >
      <Button
        size="small"
        text
        severity="secondary"
        aria-label="Dismiss this server update"
        icon="ti ti-x"
        @click="dismissed[scope] = target!"
      />
    </template>
    <Button
      v-else-if="result.status !== 'disabled'"
      size="small"
      text
      severity="secondary"
      label="Check for updates"
      icon="ti ti-refresh"
      :loading="loading"
      @click="check(true)"
    />
  </section>
</template>
<style scoped>
.upgrade {
  border: 1px solid var(--rule);
  background: var(--tint);
}
.upgrade > i,
.upgrade > a:first-of-type {
  color: var(--accent);
}
</style>
