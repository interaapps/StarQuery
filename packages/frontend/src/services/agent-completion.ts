import type { AgentReference } from '../../../types/agent.mts'

export type Completion = {
  label: string
  hint: string
  icon: string
  insert: string
  ref?: AgentReference
}
export type Token = { start: number; end: number; prefix: '@' | '/'; query: string }
export function completionAt(text: string, caret: number): Token | undefined {
  const match = /(?:^|[\s(,])([@/])([^\s@/]*$)/u.exec(text.slice(0, caret))
  if (!match || (match[1] === '/' && !/^[a-z]*$/i.test(match[2]))) return
  const rest = text.slice(caret).match(/^[\p{L}\p{N}_.:-]+/u)?.[0] ?? ''
  return {
    start: caret - match[2].length - 1,
    end: caret + rest.length,
    prefix: match[1] as '@' | '/',
    query: match[2],
  }
}
export function insertAt(text: string, token: Token, insert: string) {
  const rest = text.slice(token.end)
  const gap = /^\s/.test(rest) ? '' : ' '
  const head = text.slice(0, token.start) + insert + gap
  return { draft: head + rest, caret: head.length + (gap ? 0 : 1) }
}
export function reference(
  label: string,
  hint: string,
  icon: string,
  meta: Omit<AgentReference, 'mention'>,
  source?: string,
): Completion {
  const quote = (name: string) => (/^[\p{L}\p{N}_-]+$/u.test(name) ? name : JSON.stringify(name))
  const prefix = meta.kind === 'database' || meta.kind === 'table' ? '' : meta.kind + ':'
  const insert = '@' + prefix + (source ? quote(source) + '.' : '') + quote(label)
  return { label, hint, icon, insert, ref: { ...meta, mention: insert } }
}
export function activeReferences(text: string, refs: AgentReference[] = []) {
  return refs.filter((r) => {
    let at = text.indexOf(r.mention)
    while (at !== -1) {
      const end = at + r.mention.length
      if (
        (!at || /[\s(,]/.test(text[at - 1])) &&
        (!text[end] ||
          !/[\p{L}\p{N}_.:-]/u.test(text[end]) ||
          (text[end] === '.' && !/\S/.test(text[end + 1] ?? '')))
      )
        return true
      at = text.indexOf(r.mention, at + 1)
    }
    return false
  })
}
const presets = [
  [
    'chart',
    'Visualize data',
    'chart-bar',
    'Use render_chart to show a standalone interactive chart in chat for',
  ],
  ['sql', 'Draft SQL', 'file-type-sql', 'Draft SQL without executing it for'],
  [
    'schema',
    'Explain tables and relationships',
    'schema',
    'Explain columns, keys and relationships for',
  ],
  [
    'compare',
    'Compare two datasets',
    'arrows-diff',
    'Compare these datasets and summarize the most important differences:',
  ],
  [
    'review',
    'Review SQL and indexing',
    'zoom-code',
    'Review this SQL for correctness and performance and suggest improvements:',
  ],
  [
    'mermaid',
    'Draw a Mermaid diagram',
    'sitemap',
    'Draw a Mermaid diagram in a fenced mermaid block showing',
  ],
  [
    'csv',
    'Preview as a table',
    'table',
    'Return a small CSV with headers in a fenced csv block for',
  ],
  ['workflow', 'Build a workflow', 'automation', 'Create a reusable StarQuery workflow for'],
  [
    'dashboard',
    'Create an interface',
    'layout-dashboard',
    'Use create_interface to save a native StarQuery dashboard draft with linked filters, KPIs and charts for',
  ],
  ['explain', 'Explain a result', 'bulb', 'Explain this result and any limitations of the sample:'],
]
export const commands: Completion[] = presets.map(([name, hint, icon, insert]) => ({
  label: '/' + name,
  hint,
  icon,
  insert,
}))
export function suggestions(options: Completion[], query: string) {
  const search = query.toLowerCase()
  const rank = (v: Completion) => {
    const label = v.label.toLowerCase().replace(/^\//, '')
    if (label === search) return 0
    if (label.startsWith(search)) return 1
    if (label.includes(search)) return 2
    return (v.insert.slice(1) + ' ' + v.hint + ' ' + (v.ref?.kind ?? ''))
      .toLowerCase()
      .includes(search)
      ? 3
      : 4
  }
  return options
    .filter((v) => rank(v) < 4)
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 60)
}
