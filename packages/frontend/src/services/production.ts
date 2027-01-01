import { computed, shallowRef } from 'vue'
import { useStorage } from '@vueuse/core'
import type { ServerProfile } from '@/types/workspace'
import {
  environmentKey,
  workspaceDefaults,
  type Environment,
  type EnvironmentScope,
} from './workspace-environment'
import type { SQLQueryTabData } from '@/types/sql'

type Context = Pick<
  SQLQueryTabData,
  'serverUrl' | 'serverId' | 'projectId' | 'sourceId' | 'sourceName'
>
const legacy = useStorage<Record<string, Environment>>('starquery.environments.v1', {}, undefined, {
  writeDefaults: false,
})
const defaults = computed(() => workspaceDefaults(legacy.value))
const settings = useStorage<Record<string, Environment>>('starquery.workspace-environments.v1', {})

export function environment(scope: EnvironmentScope) {
  const key = environmentKey(scope)
  return settings.value[key] ?? defaults.value[key] ?? 'Default'
}

export function setEnvironment(scope: EnvironmentScope, value: Environment) {
  // Explicit Default also clears any inherited production label.
  settings.value[environmentKey(scope)] = value
}

export function workspaceScope(server: ServerProfile, projectId: string): EnvironmentScope {
  return { serverId: server.id, serverUrl: server.url, projectId }
}

export const pendingGuard = shallowRef<{
  source: string
  action: string
  preview?: string
  resolve: (ok: boolean) => void
}>()
export function confirmProduction(data: Context, action: string, preview?: string) {
  if (environment(data) !== 'Production') return Promise.resolve(true)
  if (pendingGuard.value) return Promise.resolve(false)
  return new Promise<boolean>((resolve) => {
    pendingGuard.value = { source: data.sourceName, action, preview, resolve }
  })
}
export function finishGuard(ok: boolean) {
  pendingGuard.value?.resolve(ok)
  pendingGuard.value = undefined
}
