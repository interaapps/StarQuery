<script setup lang="ts">
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import Password from 'primevue/password'
import { REDACTED_SECRET_VALUE } from '@/datasources/registry'
import TransportConfigSections from '@/datasources/shared/TransportConfigSections.vue'
import type { SshTunnelConfig, TlsConfig } from '@/datasources/shared/transport'

defineProps<{
  redactedSecretFields?: string[]
}>()

const config = defineModel<{
  uri?: string
  host?: string
  port?: number | null
  username?: string
  password?: string
  database?: string
  authSource?: string
  tls?: TlsConfig
  ssh?: SshTunnelConfig
}>('config', { required: true })
</script>

<template>
  <div class="flex flex-col gap-2">
    <label class="text-sm opacity-70">MongoDB URI</label>
    <div v-if="config.uri === REDACTED_SECRET_VALUE" class="flex items-center justify-between gap-2 text-sm">
      <span>Using saved URI</span>
      <button type="button" class="underline" @click="config.uri = ''">Replace or use host and port</button>
    </div>
    <Password
      v-else
      size="small"
      v-model="config.uri"
      fluid
      toggle-mask
      :feedback="false"
      placeholder="mongodb://localhost:27017/admin"
    />
  </div>

  <div class="grid grid-cols-2 gap-3">
    <div class="flex flex-col gap-2">
      <label class="text-sm opacity-70">Host</label>
      <InputText size="small" v-model="config.host" fluid />
    </div>
    <div class="flex flex-col gap-2">
      <label class="text-sm opacity-70">Port</label>
      <InputNumber size="small" v-model="config.port" fluid :use-grouping="false" />
    </div>
  </div>

  <div class="grid grid-cols-2 gap-3">
    <div class="flex flex-col gap-2">
      <label class="text-sm opacity-70">Username</label>
      <InputText size="small" v-model="config.username" fluid />
    </div>
    <div class="flex flex-col gap-2">
      <label class="text-sm opacity-70">Password</label>
      <Password
        size="small"
        v-model="config.password"
        fluid
        toggle-mask
        :feedback="false"
        :placeholder="redactedSecretFields?.includes('password') ? 'Saved secret' : 'Optional'"
      />
    </div>
  </div>

  <div class="grid grid-cols-2 gap-3">
    <div class="flex flex-col gap-2">
      <label class="text-sm opacity-70">Default database</label>
      <InputText size="small" v-model="config.database" fluid placeholder="admin" />
    </div>
    <div class="flex flex-col gap-2">
      <label class="text-sm opacity-70">Auth source</label>
      <InputText size="small" v-model="config.authSource" fluid placeholder="Optional" />
    </div>
  </div>

  <TransportConfigSections
    v-model:config="config"
    show-tls
    show-ssh
    ssh-hint="SSH tunneling is available in host/port mode."
    :redacted-secret-fields="redactedSecretFields"
  />
</template>
