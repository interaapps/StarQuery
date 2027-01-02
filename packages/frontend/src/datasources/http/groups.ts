import { endpointGroup } from '../../../../types/http.mts'
import type { DataSourceResourceItem } from '@/types/datasources'

export function resourceEndpoint(item: DataSourceResourceItem) {
  const { method, group, pathTemplate, endpointName } = item.metadata ?? {}
  return {
    id: item.id,
    method: String(method ?? ''),
    name: String(endpointName ?? item.name.replace(/^[A-Z]+ · /, '')),
    path: String(pathTemplate ?? ''),
    group: String(group ?? ''),
    item,
  }
}

export type Operation = { id: string; method: string; name: string; path: string; group?: string }

export function groupEndpoints<T extends Operation>(endpoints: T[], search = '') {
  const groups = new Map<string, T[]>()
  const query = search.trim().toLowerCase()
  for (const ep of endpoints) {
    const label = endpointGroup(ep)
    if (
      query &&
      ![label, ep.method, ep.name, ep.path, ep.id].join(' ').toLowerCase().includes(query)
    )
      continue
    const items = groups.get(label)
    if (items) items.push(ep)
    else groups.set(label, [ep])
  }
  return Array.from(groups, ([label, items]) => ({ label, items }))
}
