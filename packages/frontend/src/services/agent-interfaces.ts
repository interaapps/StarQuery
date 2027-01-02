import type { HttpConfig } from '../../../types/http.mts'
import { reactive } from 'vue'
import { isAxiosError, type AxiosInstance } from 'axios'
import type { InterfaceProposal, WorkspaceRequest } from '../../../types/agent.mts'
import { useTabsStore } from '@/stores/tabs-store'
import {
  interfaceEditors,
  canCreateInterface,
  useInterfaceChanges,
} from '@/components/interfaces/navigation'
import {
  prepareLayout,
  checkHttpWidget,
  describeLayout,
  workflowButton,
  workflowLinks,
} from '@/components/interfaces/agent-layout'
import type { Layout, Entry, Summary } from '@/components/interfaces/model'
import { agentPrefs } from './agent-settings'

type Snapshot = {
  layout: Layout
  revision?: string
  dirty: boolean
  editing: boolean
  tabId?: string
  text?: string
}

export function bindInterfaces(scope: {
  serverId: string
  serverUrl: string
  project: string
  path: string
  client: AxiosInstance
  signal: AbortSignal
  valid: () => void
  hasSource: (id: string) => boolean
  httpSource: (id: string) => { config: HttpConfig; writable: boolean } | undefined
  workflow: (
    id: string,
    columns?: Record<string, string>,
  ) => Promise<{ id: string; name: string; revision: string }>
  approve: (proposal: InterfaceProposal) => Promise<boolean>
}) {
  const { client, path, signal } = scope
  const opts = { signal, timeout: 25000 }
  const tabs = useTabsStore()
  const changed = useInterfaceChanges()
  const enabled = agentPrefs.value.interfaces
  const snapshots = new Map<string, Snapshot>()
  const allowed = () => enabled && agentPrefs.value.interfaces
  function check() {
    scope.valid()
    if (!allowed()) throw new Error('Interface drafts are disabled in Workspace access.')
  }
  function open() {
    return tabs.tabs.flatMap((t, i) => {
      if (
        t.type !== 'interface' ||
        !t.id ||
        t.data.projectId !== scope.project ||
        t.data.serverId !== scope.serverId ||
        t.data.serverUrl !== scope.serverUrl
      )
        return []
      const entryId = 'entryId' in t.data ? t.data.entryId : undefined
      return [
        {
          id: entryId ?? t.id,
          local: !entryId,
          tabId: t.id,
          name: t.name,
          active: i === tabs.currentTab,
          editor: interfaceEditors.get(t.id),
        },
      ]
    })
  }
  async function list() {
    if (!allowed()) return { interfaces: [], interfaceDrafts: false }
    const result = await client.get<Summary[]>(path, opts).catch(() => null)
    check()
    const active = open()
    const interfaces = (result?.data ?? []).map(({ id, name, editing }) => {
      const tab = active.find((t) => t.id === id)
      return {
        id,
        name: tab?.name ?? name,
        editing,
        active: tab?.active,
        unsaved: tab?.editor?.snapshot()?.dirty,
      }
    })
    for (const t of active)
      if (t.local && t.editor?.snapshot())
        interfaces.push({
          id: t.id,
          name: t.name,
          editing: canCreateInterface(),
          active: t.active,
          unsaved: true,
        })
    return { interfaces, interfaceDrafts: true, canCreateInterface: canCreateInterface() }
  }
  async function read(id: string, pageId?: string) {
    snapshots.delete(id)
    const tab = open().find((t) => t.id === id)
    let data: Entry | undefined
    if (!tab?.local) {
      if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id))
        throw new Error('Use an interface ID from list_workspace.')
      data = (await client.get<Entry>(path + '/' + id, opts)).data
      check()
    }
    const local = tab?.editor?.snapshot()
    if (tab && (!local || local.revision !== data?.revision || !interfaceEditors.has(tab.tabId)))
      throw new Error('Open editor is busy or out of date. Wait or reopen the interface.')
    const layout: Layout = local ? JSON.parse(local.text) : data!.layout
    const editing = (data?.editing ?? canCreateInterface()) && (local?.edit ?? true)
    const dirty = local?.dirty ?? false
    const detail = describeLayout(layout, pageId)
    snapshots.set(id, {
      layout,
      editing,
      dirty,
      revision: data?.revision,
      tabId: tab?.tabId,
      text: local?.text,
    })
    return {
      id,
      name: layout.name,
      editing,
      unsaved: dirty,
      selectedPage: local?.pageId,
      selectedWidget: local?.widgetId,
      ...detail,
    }
  }

  async function call({ name, callId, args, changes, workflow }: WorkspaceRequest) {
    check()
    if (name === 'read_interface') return read(args.interfaceId, args.pageId)
    const id = name === 'create_interface' ? undefined : args.interfaceId
    const original = id ? snapshots.get(id) : undefined
    if (name !== 'create_interface' && !original)
      throw new Error('Call read_interface first in this turn.')
    if (name === 'link_workflow' && original) {
      const target = await scope.workflow(args.workflowId, workflow?.columns)
      changes = workflowButton(original.layout, args, target.name, workflow?.columns)
    }
    if (!changes || (original && !original.editing)) throw new Error('Interface is read-only.')
    const existing = original?.revision ? id : undefined
    const { layout, preview, removed } = prepareLayout(changes, original?.layout)
    const widgets = new Map(layout.pages.flatMap((p) => p.widgets).map((w) => [w.id, w]))
    function verify() {
      check()
      if (!existing && !canCreateInterface()) throw new Error('No permission to create interfaces.')
      for (const page of changes?.pages ?? [])
        for (const w of page.widgets ?? []) {
          if (w.source && !scope.hasSource(w.source))
            throw new Error('Use a readable source ID from list_workspace for ' + w.id)
          checkHttpWidget(widgets.get(w.id)!, scope.httpSource)
        }
      if (!original) return
      const tab = open().find((t) => t.id === id)
      const now = tab?.editor?.snapshot()
      if (
        tab?.tabId !== original.tabId ||
        (tab && (!now?.edit || now.revision !== original.revision || now.text !== original.text))
      )
        throw new Error(
          'The editor changed. Read the current interface before proposing new changes.',
        )
      return tab?.editor
    }
    verify()
    const links = workflowLinks(layout, changes)
    const verifyLinks = async () => {
      const revisions = new Map<string, string>()
      const names = new Set<string>()
      for (const { id, columns } of links) {
        const target = await scope.workflow(id, columns)
        revisions.set(id, target.revision)
        names.add(target.name)
      }
      return { names: [...names], revisions: JSON.stringify([...revisions]) }
    }
    const linked = await verifyLinks()
    verify()
    const approval = reactive<InterfaceProposal>({
      linkedWorkflows: linked.names,
      type: 'interface',
      callId,
      state: 'pending',
      interfaceId: existing,
      name: layout.name,
      previousName: original?.layout.name,
      unsaved: original?.dirty ?? false,
      pages: preview,
      removed,
      changes,
    })
    if (!(await scope.approve(approval))) throw new Error('User declined the draft. Do not retry.')
    let editor
    try {
      if ((await verifyLinks()).revisions !== linked.revisions)
        throw new Error('A linked workflow changed. Review the interface again.')
      editor = verify()
    } catch (e) {
      approval.state = 'expired'
      approval.error = 'Draft or access changed. Nothing saved.'
      throw e
    }
    editor?.saving(true)
    const body = { layout, revision: original?.revision, publish: false }
    try {
      const { data } = existing
        ? await client.put<Entry>(path + '/' + existing, body, opts)
        : await client.post<Entry>(path, body, opts)
      approval.interfaceId = data.id
      approval.state = 'executed'
      if (id) snapshots.delete(id)
      if (original?.tabId && interfaceEditors.get(original.tabId) === editor) editor?.apply(data)
      changed.emit()
      return { saved: true, interfaceId: data.id, name: data.name, draft: true }
    } catch (e) {
      const status = isAxiosError(e) ? e.response?.status : undefined
      approval.state = status && status >= 400 && status < 500 ? 'expired' : 'unknown'
      approval.error =
        status === 409
          ? 'A newer revision exists. Reopen this interface.'
          : approval.state === 'expired'
            ? 'Save rejected. Check permissions and layout.'
            : 'Save outcome unknown. Check the interface before retrying.'
      throw new Error(approval.error + ' Do not retry.')
    } finally {
      editor?.saving(false)
    }
  }
  return { list, call }
}
