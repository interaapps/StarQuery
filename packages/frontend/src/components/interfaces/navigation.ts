import { useEventBus } from '@vueuse/core'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useTabsStore } from '@/stores/tabs-store'
import { useAuthStore } from '@/stores/auth-store'
import { projectPermissionTargets } from '@/services/permissions'
import type { InterfaceTab } from '@/types/tabs'
import type { Entry, Summary } from './model'

export const useInterfaceChanges = () => useEventBus<void>('interfaces-changed')
export function canCreateInterface() {
  const id = useWorkspaceStore().currentProjectId
  return !!id && useAuthStore().hasPermission(projectPermissionTargets(id, 'manage', 'write'))
}

// Mounted tabs own unsaved edits and their undo stacks. Only lock the editor
// during the actual request, never while a proposal awaits review.
type InterfaceEditor = {
  snapshot: () =>
    | {
        text: string
        revision?: string
        edit: boolean
        dirty: boolean
        pageId: string
        widgetId: string
      }
    | undefined
  saving: (active: boolean) => void
  apply: (entry: Entry) => void
}
export const interfaceEditors = new Map<string, InterfaceEditor>()

export function openInterface(entry?: Pick<Summary, 'id' | 'name'>, seed?: InterfaceTab['seed']) {
  const { currentServer: server, currentProjectId: projectId } = useWorkspaceStore()
  if (!server || !projectId) return
  const tabs = useTabsStore()
  const index = tabs.tabs.findIndex(
    (t) =>
      t.type === 'interface' &&
      'entryId' in t.data &&
      entry &&
      t.data.entryId === entry.id &&
      t.data.serverUrl === server.url &&
      t.data.projectId === projectId,
  )
  if (index >= 0) return tabs.focusPane(index)
  tabs.openNewTab({
    id: tabs.createTransientTabId('interface'),
    name: entry?.name || 'New interface',
    type: 'interface',
    data: {
      serverId: server.id,
      serverUrl: server.url,
      projectId,
      sourceId: '',
      sourceName: 'Interfaces',
      entryId: entry?.id,
      seed,
    },
  })
}
