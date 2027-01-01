<script lang="ts" setup>
import { sqlActions, timing, type SqlTools } from './sql-actions'
import { useMobileLayout } from '@/composables/useMobileLayout'
import { currentStatement } from '@/datasources/shared-sql/intelligence'
import { setDiagnostics } from '@codemirror/lint'
import { snippet } from '@codemirror/autocomplete'
import { preferences } from '@/services/preferences'
import { computed, shallowRef } from 'vue'
import { Codemirror } from 'vue-codemirror'
import { EditorState, Prec } from '@codemirror/state'
import { autocompletion } from '@codemirror/autocomplete'
import type { SQLNamespace } from '@codemirror/lang-sql'
import { sql } from '@codemirror/lang-sql'
import { bracketMatching, foldGutter } from '@codemirror/language'
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
} from '@codemirror/view'
import {
  commonEditorExtensions,
  createEditorSubmitExtension,
  createSingleLineEnterExtension,
} from './editor-extensions.ts'
import { starQueryTheme } from './theme-starquery.ts'
import type { DataSourceType } from '@/types/sql'
import { getSqlEditorDialect } from '@/datasources/shared-sql/dialect'

const { mobile } = useMobileLayout()
const singleLineExtension = EditorView.domEventHandlers({
  beforeinput(event) {
    if (event.inputType === 'insertLineBreak') {
      event.preventDefault()
      return true
    }
    return false
  },
})

const preventNewline = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged) return tr

  const newText = tr.newDoc.toString()
  if (newText.includes('\n')) {
    return [
      tr.startState.update({
        changes: { from: 0, to: tr.newDoc.length, insert: newText.replace(/\n/g, ' ') },
      }),
    ]
  }

  return tr
})

const code = defineModel<string>({
  default: '',
})
const props = defineProps<{
  ariaLabel?: string
  tools?: SqlTools
  placeholder?: string
  multiline?: boolean
  height?: string
  sourceType?: DataSourceType
  schema?: SQLNamespace
  defaultTable?: string
  defaultSchema?: string
}>()

const dialect = computed(() => {
  return getSqlEditorDialect(props.sourceType)
})

const view = shallowRef<EditorView>()
const handleReady = (payload: {
  view: EditorView
  container: HTMLDivElement
  state: EditorState
}) => {
  view.value = payload.view
}

const emit = defineEmits<{
  enter: []
  submit: []
  submitAll: []
  format: []
  cursor: [status: { line: number; column: number; selected: number }]
}>()

const singleLineExtensions = computed(() => [
  singleLineExtension,
  preventNewline,
  createSingleLineEnterExtension(() => emit('enter')),
])

const extensions = computed(() => [
  sql({
    dialect: dialect.value,
    schema: props.schema,
    defaultTable: props.defaultTable,
    defaultSchema: props.defaultSchema,
  }),
  ...(props.tools ? sqlActions(props.tools, preferences.value.inline) : []),
  ...(props.ariaLabel ? [EditorView.contentAttributes.of({ 'aria-label': props.ariaLabel })] : []),
  ...commonEditorExtensions,
  autocompletion(),
  createEditorSubmitExtension(() => emit('submit')),
  ...(props.multiline
    ? [
        lineNumbers(),
        ...(mobile.value ? [EditorView.lineWrapping] : []),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        bracketMatching(),
        foldGutter(),
        EditorView.theme({
          '.cm-scroller': {
            fontFamily: '"JetBrains Mono Variable",monospace',
            fontSize: '13px',
            lineHeight: '1.65',
          },
          '.cm-gutters': { paddingRight: '4px', borderRight: '1px solid var(--app-border-color)' },
          '.cm-line': { paddingLeft: '12px' },
        }),
        EditorView.updateListener.of((update) => {
          if (!update.selectionSet && !update.docChanged) return
          const range = update.state.selection.main
          const line = update.state.doc.lineAt(range.head)
          emit('cursor', {
            line: line.number,
            column: range.head - line.from + 1,
            selected: range.to - range.from,
          })
        }),
        Prec.highest(
          keymap.of([
            {
              key: 'Mod-Shift-Enter',
              run: () => {
                emit('submitAll')
                return true
              },
            },
            {
              key: 'Alt-Shift-f',
              run: () => {
                emit('format')
                return true
              },
            },
          ]),
        ),
      ]
    : singleLineExtensions.value),
  starQueryTheme,
])

const focusEditor = () => {
  view.value?.focus()
}

function selection() {
  const state = view.value?.state
  if (!state) return ''
  return state.sliceDoc(state.selection.main.from, state.selection.main.to)
}
function replaceSelectionOrAll(insert: string) {
  const editor = view.value
  if (!editor) return
  const range = editor.state.selection.main
  const from = range.empty ? 0 : range.from
  editor.dispatch({
    changes: { from, to: range.empty ? editor.state.doc.length : range.to, insert },
    selection: { anchor: from, head: range.empty ? from : from + insert.length },
  })
  editor.focus()
}
function target(at?: number) {
  const state = view.value?.state
  if (!state) return
  const { from, to, empty } = state.selection.main
  if (at == null && !empty) return { from, original: state.sliceDoc(from, to) }
  return currentStatement(state.doc.toString(), at ?? from, props.sourceType ?? '')
}
function markError(error?: { from: number; to: number; message: string }) {
  if (view.value)
    view.value.dispatch(
      setDiagnostics(view.value.state, error ? [{ ...error, severity: 'error' }] : []),
    )
}
function showStats(stats: { from: number; label: string }[]) {
  view.value?.dispatch({ effects: stats.map((s) => timing.of(s)) })
}
function insertSnippet(body: string) {
  const editor = view.value
  if (!editor) return
  const { from, to } = editor.state.selection.main
  if (editor.state.doc.toString() === 'SELECT * FROM ')
    snippet(body)(editor, null, 0, editor.state.doc.length)
  else snippet(body)(editor, null, from, to)
  editor.focus()
}
defineExpose({
  target,
  markError,
  showStats,
  insertSnippet,
  focusEditor,
  selection,
  replaceSelectionOrAll,
})
</script>
<template>
  <codemirror
    v-model="code"
    :placeholder="placeholder"
    :style="{ height: props.height || (props.multiline ? '14rem' : '24px'), width: '100%' }"
    :autofocus="false"
    :indent-with-tab="true"
    :tab-size="2"
    :extensions="extensions"
    @ready="handleReady"
  />
</template>
