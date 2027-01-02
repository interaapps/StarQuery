import { isResourceBrowserTab, isSqlTableTab, type WorkspaceTab } from '@/types/tabs'
import { useToast } from 'primevue/usetoast'
import { createLink, type LinkTarget } from './links'
import { ref } from 'vue'
import { isElectronDesktop } from './desktop-config'
export const pendingLink = ref('')
export function receiveLink(text: string) {
  if (text.startsWith('starquery://open/') && text.length <= 8192) pendingLink.value = text
}
export function useCopyLink() {
  const toast = useToast()
  return async (data: LinkTarget, web = false) => {
    try {
      const uri = createLink(data)
      const text =
        web && !isElectronDesktop()
          ? location.origin + location.pathname + '#sq=' + encodeURIComponent(uri)
          : uri
      await navigator.clipboard.writeText(text)
      toast.add({ severity: 'success', summary: 'StarQuery link copied', life: 1800 })
    } catch {
      toast.add({ severity: 'warn', summary: 'Could not copy this link.', life: 2400 })
    }
  }
}

export function linkForTab(tab: WorkspaceTab | undefined): LinkTarget | undefined {
  if (!tab) return
  const project = tab.data.projectId,
    source = tab.data.sourceId
  if (isSqlTableTab(tab)) return { project, source, kind: 'table', name: tab.data.tableName }
  if (isResourceBrowserTab(tab))
    return { project, source, kind: 'resource', name: tab.data.path ?? '' }
  if (tab.type === 'interface' && 'entryId' in tab.data && tab.data.entryId)
    return { project, kind: 'interface', name: tab.data.entryId }
}
