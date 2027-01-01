import { EditorState, StateField, StateEffect, Prec } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, hoverTooltip, keymap } from '@codemirror/view'
import {
  acceptCompletion,
  snippetCompletion,
  nextSnippetField,
  prevSnippetField,
  type CompletionContext,
  type Completion,
} from '@codemirror/autocomplete'
import { setDiagnostics, diagnosticCount } from '@codemirror/lint'
import { parseSql } from '../../../../types/sql.mts'
import { analyze, currentStatement, joinOptions } from '@/datasources/shared-sql/intelligence'
import { quoteSqlIdentifier } from '@/datasources/shared-sql/dialect'
import type { DataSourceType, SQLTableDetails } from '@/types/sql'
import type { Relation } from '@/datasources/shared-sql/relations'
import { preferences } from '@/services/preferences'

export const snippets = [
  { label: 'sel', body: 'SELECT #{columns}\nFROM #{table}\nWHERE #{condition};' },
  { label: 'cnt', body: 'SELECT COUNT(*) FROM #{table};' },
  { label: 'ins', body: 'INSERT INTO #{table} (#{columns}) VALUES (#{values});' },
  { label: 'upd', body: 'UPDATE #{table} SET #{column} = #{value} WHERE #{condition};' },
  { label: 'cte', body: 'WITH #{name} AS (\n  SELECT * FROM #{table}\n)\nSELECT * FROM #{name};' },
  { label: 'grp', body: 'SELECT #{column}, COUNT(*)\nFROM #{table}\nGROUP BY #{column};' },
]
export const timing = StateEffect.define<{ from: number; label: string }>()
export type SqlTools = {
  dialect: DataSourceType
  tables: SQLTableDetails[]
  relations: Relation[]
  explain: boolean
  custom: typeof snippets
  run: (from: number, explain: boolean) => void
  definition: (table: SQLTableDetails, column?: string) => void
}
class Actions extends WidgetType {
  constructor(
    readonly tools: SqlTools,
    readonly from: number,
    readonly label: string,
  ) {
    super()
  }
  eq(w: Actions) {
    return w.from === this.from && w.label === this.label && w.tools === this.tools
  }
  toDOM() {
    const div = document.createElement('span')
    div.className = 'sq-inline'
    for (const text of this.tools.explain ? ['Run', 'Explain'] : ['Run']) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = text
      button.onmousedown = (e) => e.preventDefault()
      button.onclick = () => this.tools.run(this.from, text === 'Explain')
      div.append(button)
    }
    div.append(this.label)
    return div
  }
}

export function sqlActions(tools: SqlTools, inline: boolean) {
  const { dialect, tables } = tools
  const quote = (s: string) => {
    const q = ['mysql', 'mariadb', 'clickhouse'].includes(dialect) ? String.fromCharCode(96) : '"'
    return /^[a-z_]\w*$/i.test(s) ? quoteSqlIdentifier(s, dialect) : q + s.split(q).join(q + q) + q
  }
  function decorations(doc: string, stats = new Map<number, string>()) {
    if (doc.length > 250000) return { stats, marks: Decoration.none }
    const list = parseSql(doc, dialect)
    return {
      stats,
      marks: Decoration.set(
        list.slice(0, 200).map((s) =>
          Decoration.widget({
            widget: new Actions(tools, s.from, stats.get(s.from) ?? ''),
            side: -1,
            block: true,
          }).range(s.from),
        ),
      ),
    }
  }
  const field = StateField.define<ReturnType<typeof decorations>>({
    create: (state) => decorations(state.doc.toString()),
    update(value, tr) {
      if (tr.docChanged) return decorations(tr.newDoc.toString())
      const times = tr.effects.filter((e) => e.is(timing))
      if (!times.length) return value
      const stats = new Map(value.stats)
      for (const effect of times) stats.set(effect.value.from, effect.value.label)
      return decorations(tr.newDoc.toString(), stats)
    },
    provide: (f) => EditorView.decorations.from(f, (value) => value.marks),
  })
  function completion(ctx: CompletionContext) {
    if (ctx.state.doc.length > 250000 && !ctx.explicit) return null
    const word = ctx.matchBefore(/[\w$]*/)!
    const statement = currentStatement(ctx.state.doc.toString(), ctx.pos, dialect)
    const before = ctx.state.sliceDoc(Math.min(statement?.from ?? 0, ctx.pos), ctx.pos)
    const { columns, aliases, local } = analyze(statement?.original ?? before, tables)
    const ref = before.match(/(\w+)\.\w*$/)?.[1]
    const joins = joinOptions(before, tools.relations, quote)
    if (!ctx.explicit && !word.text && !ref && !joins.length) return null
    const options: Completion[] = joins.map((label) => ({
      label,
      detail: 'Foreign key',
      boost: 90,
      type: 'property',
    }))
    for (const key of ref ? [ref] : aliases.keys()) {
      for (const label of columns(key))
        options.push({
          label,
          detail: key,
          type: 'property',
          boost: ref ? 95 : 20,
          apply: /^[a-z_]\w*$/i.test(label) ? label : quote(label),
        })
    }
    if (!ref) {
      for (const label of local.keys())
        options.push({ label, detail: 'Query', boost: 65, type: 'class' })
      for (const label of [
        'COUNT',
        'AVG',
        'MIN',
        'MAX',
        'SUM',
        'COALESCE',
        'LOWER',
        'UPPER',
        'ROUND',
        'NULLIF',
      ])
        options.push(
          snippetCompletion(label + '(#{value})', { label, type: 'function', boost: 20 }),
        )
      for (const item of [...tools.custom, ...snippets])
        options.push(
          snippetCompletion(item.body, {
            label: item.label,
            detail: 'Snippet',
            info: item.body,
            type: 'text',
            boost: 40,
          }),
        )
    }
    return { from: word.from, options }
  }
  function resolve(view: EditorView, pos: number) {
    const { state } = view
    const word = state.wordAt(pos)
    if (!word) return
    const name = state.sliceDoc(word.from, word.to)
    const { lookup, aliases } = analyze(
      currentStatement(state.doc.toString(), pos, dialect)?.original ?? '',
      tables,
    )
    const ref = state
      .sliceDoc(Math.max(0, word.from - 130), word.from)
      .match(/(\w+)\.["\x60]?$/)?.[1]
    const direct = lookup(ref ?? name)
    const matches = [...aliases.keys()]
      .map(lookup)
      .filter((t) => t?.columns.some((c) => c.name.toLowerCase() === name.toLowerCase()))
    const table = direct ?? (matches.length === 1 ? matches[0] : undefined)
    if (table)
      return {
        word,
        table,
        column: table.columns.find((c) => c.name.toLowerCase() === name.toLowerCase()),
      }
  }
  function go(view: EditorView, pos: number) {
    const target = resolve(view, pos)
    if (!target) return false
    tools.definition(target.table, target.column?.name)
    return true
  }
  return [
    inline ? field : [],
    EditorView.theme({
      '.sq-inline': {
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        font: '11px/21px system-ui',
        paddingLeft: '12px',
        opacity: '.66',
      },
      '.sq-inline button:hover': {
        color: 'var(--p-primary-color)',
        cursor: 'pointer',
        textDecoration: 'underline',
      },
      '.cm-tooltip.sq-def': { padding: '6px 10px', whiteSpace: 'pre-line', fontSize: '12px' },
    }),
    EditorState.languageData.of(() => [{ autocomplete: completion }]),
    Prec.highest(
      keymap.of([
        { key: 'Tab', run: (view) => acceptCompletion(view) || nextSnippetField(view) },
        { key: 'Shift-Tab', run: prevSnippetField },
        { key: 'F12', run: (view) => go(view, view.state.selection.main.head) },
      ]),
    ),
    EditorView.domEventHandlers({
      mousedown: (event, view) => {
        if (!event.metaKey && !event.ctrlKey) return false
        const pos = view.posAtCoords(event)
        return pos != null && go(view, pos)
      },
    }),
    hoverTooltip((view, pos) => {
      const target = resolve(view, pos)
      if (!target) return null
      const { word, table, column } = target
      return {
        pos: word.from,
        end: word.to,
        above: true,
        create() {
          const dom = document.createElement('div')
          dom.className = 'sq-def'
          dom.textContent =
            table.name +
            '  ·  F12 to open definition\n' +
            (column ? [column] : table.columns.slice(0, 8))
              .map((c) => c.name + '  ' + (c.type ?? '') + (c.primaryKey ? '  PK' : ''))
              .join('\n')
          return { dom }
        },
      }
    }),
    EditorState.transactionExtender.of((tr) =>
      tr.docChanged && diagnosticCount(tr.startState) ? setDiagnostics(tr.startState, []) : null,
    ),
    EditorView.theme({ '.cm-content': { fontSize: preferences.value.fontSize + 'px' } }),
  ]
}
