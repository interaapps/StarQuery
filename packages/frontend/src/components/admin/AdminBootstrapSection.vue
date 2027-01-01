<script setup lang="ts">
import { generate, starter } from '../../../../types/initial-config.mts'
import type { AdminSummary } from '@/types/admin'
defineProps<{ summary: AdminSummary['bootstrap'] }>()
const labels = {
  users: 'Users',
  roles: 'Roles',
  apiKeys: 'API keys',
  projects: 'Workspaces',
  dataSources: 'Datasources',
} as const
const example = generate(starter()).json
const download = 'data:application/json;charset=utf-8,' + encodeURIComponent(example)
</script>
<template>
  <section class="text-sm space-y-6 overflow-auto min-h-0 pb-4">
    <div class="rounded-xl border app-border p-5 space-y-4">
      <div class="flex flex-wrap gap-3 justify-between items-center">
        <h2 class="font-semibold text-base">Startup configuration</h2>
        <span class="status" :class="{ inactive: !summary }">{{
          summary ? 'Applied' : 'No file configured'
        }}</span>
      </div>
      <template v-if="summary">
        <p class="muted">Entries declared at the last start, including existing records.</p>
        <dl class="flex flex-wrap gap-x-10 gap-y-3">
          <div v-for="(label, key) in labels" :key="key">
            <dt class="text-xs muted">{{ label }}</dt>
            <dd class="text-xl mt-1 font-semibold">{{ summary[key] }}</dd>
          </div>
        </dl>
      </template>
      <p v-else class="muted">
        The server started without a bootstrap file. You can still manage access here.
      </p>
    </div>
    <div class="grid lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] items-start gap-6">
      <div class="space-y-4 leading-relaxed">
        <h2 class="font-semibold text-base">Set up an instance</h2>
        <ol class="list-decimal pl-5 space-y-3">
          <li>
            Download the example or use the initial config generator in the deployment docs. Set
            your administrator email and workspace roles.
          </li>
          <li>
            Set <code class="mono">ADMIN_PASSWORD</code> and any other referenced variables on the
            server. Keep passwords outside the JSON file.
          </li>
          <li>
            Mount the file read-only, set
            <code class="block text-xs mono break-all my-1">STARQUERY_BOOTSTRAP_CONFIG_PATH</code>
            to its path and restart StarQuery.
          </li>
        </ol>
        <p class="muted">
          Each restart reapplies declared settings, including role assignments and API keys.
          Removing an entry from the file keeps the existing record. Use
          <code class="mono">initialPassword</code> to preserve later password changes.
        </p>
      </div>
      <div class="border app-border rounded-xl min-w-0 overflow-hidden">
        <div
          class="flex items-center justify-between gap-2 px-4 py-3 bg-neutral-500/5 border-b app-border"
        >
          <span class="mono text-xs">bootstrap.json</span>
          <a
            :href="download"
            download="bootstrap.json"
            class="inline-flex items-center gap-1 font-semibold text-primary-600 dark:text-primary-300 hover:underline"
          >
            <i class="ti ti-download" />Example
          </a>
        </div>
        <pre class="mono text-xs overflow-auto p-4 leading-5 max-h-[45vh]">{{ example }}</pre>
      </div>
    </div>
  </section>
</template>
