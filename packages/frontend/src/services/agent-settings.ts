import { useStorage } from '@vueuse/core'
import { ref } from 'vue'
import type { AgentModel } from '../../../types/agent.mts'

export type SettingsSection = 'general' | 'privacy' | 'updates' | 'providers' | 'agent' | 'access'
export const settingsSection = ref<SettingsSection>()
export const agentPrefs = useStorage(
  'starquery.agent.preferences.v1',
  {
    provider: '',
    defaults: {} as Record<string, { model: string; effort: string }>,
    model: '',
    effort: '',
    instructions: '',
    workspace: true,
    save: true,
    sampleRows: 25,
    readRows: true,
    readEditors: true,
    interfaces: true,
    workflows: true,
    allowSql: true,
    allowHttp: true,
    allowApi: true,
    allowRelations: true,
  },
  undefined,
  { mergeDefaults: true },
)

export function pickModel(models: AgentModel[], id: string) {
  return models.find((m) => m.id === id) ?? models.find((m) => m.isDefault) ?? models[0]
}
export function pickEffort(model: AgentModel | undefined, id: string) {
  if (!model) return ''
  return (
    model.efforts.find((e) => e.id === id)?.id ??
    model.efforts.find((e) => e.id === model.defaultEffort)?.id ??
    model.efforts[0]?.id ??
    ''
  )
}
export function effortName(id: string) {
  return id === 'xhigh' ? 'Extra high' : id.charAt(0).toUpperCase() + id.slice(1).replace(/_/g, ' ')
}
