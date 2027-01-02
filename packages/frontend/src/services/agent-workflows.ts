import { isLocal, writes } from '../../../types/flow-blocks.mts'
import { reactive } from 'vue'
import { isAxiosError } from 'axios'
import type { AgentMode, WorkflowProposal, WorkspaceRequest } from '../../../types/agent.mts'
import {
  arrangeFlow,
  compileFlow,
  type Entry,
  type Step,
  type Plan,
  type Progress,
  type Output,
} from '../../../types/workflows.mts'
import { useWorkflows } from '@/components/workflows/workspace'
import { runSteps } from '@/components/workflows/execute'
import { agentPrefs } from './agent-settings'
import { sensitive } from './preferences'

export function bindWorkflows(scope: {
  signal: AbortSignal
  valid: () => void
  hasSource: (id: string) => boolean
  mode: AgentMode
  approve: (proposal: WorkflowProposal) => Promise<boolean>
  sample: (title: string, rows: Output['rows'], total?: number) => object
}) {
  const flows = useWorkflows()
  const session = flows.scope
  const prefs = { ...agentPrefs.value }
  const { signal } = scope
  const seen = new Map<string, Entry>()
  function enabled() {
    return prefs.workflows && agentPrefs.value.workflows
  }
  function check() {
    scope.valid()
    if (!enabled() || session !== flows.scope || !flows.api)
      throw new Error('Workflows are unavailable. Check Workspace access.')
    return flows.api
  }
  function source(s: Step) {
    check()
    if (!scope.hasSource(s.source)) throw new Error('Choose a datasource from list_workspace.')
    return flows.source(s)
  }
  function resolve(s: Step) {
    if (
      (s.kind === 'httpRead' || s.kind === 'httpWrite') &&
      (!prefs.allowHttp || !agentPrefs.value.allowHttp)
    )
      throw new Error('Agent HTTP requests are disabled.')
    if (writes(s.kind) && (!prefs.allowSql || !agentPrefs.value.allowSql))
      throw new Error('Agent SQL and workflow writes are disabled.')
    return source(s)
  }
  async function list() {
    if (!enabled()) return { workflows: [], workflowAccess: false }
    const items = await check()
      .list(signal)
      .catch(() => undefined)
    check()
    return {
      workflowAccess: !!items,
      canEditWorkflows: !!items && flows.canEdit,
      workflows: (items ?? []).map(({ id, name, inputs, count }) => ({
        workflowId: id,
        name,
        inputs,
        count,
      })),
    }
  }
  async function load(id: string) {
    const item = await check().get(id, signal)
    check()
    return item
  }
  async function link(id: string, columns?: Record<string, string>) {
    const item = await load(id)
    const { inputs } = compileFlow(item.definition, (s) => source(s).type)
    for (const name of Object.keys(columns ?? {}))
      if (!inputs.includes(name))
        throw new Error('Unknown workflow input ' + name + ' for ' + item.definition.name + '.')
    return { id, name: item.definition.name, revision: item.revision }
  }
  function checkEditor(id?: string) {
    check()
    if (id && flows.edit?.id === id)
      throw new Error('Close the open workflow editor first to avoid overwriting unsaved changes.')
  }
  function proposal(
    callId: string,
    action: WorkflowProposal['action'],
    plan: Plan,
    original?: Entry,
  ) {
    const { workflow: definition, inputs } = plan
    return reactive<WorkflowProposal>({
      type: 'workflow',
      callId,
      action,
      state: 'pending',
      workflowId: original?.id,
      definition,
      inputs,
      sources: Object.fromEntries(
        definition.steps.filter((s) => !isLocal(s.kind)).map((s) => [s.source, source(s).name]),
      ),
      progress: Object.create(null),
      removed: original?.definition.steps
        .filter((s) => !definition.steps.some((n) => n.id === s.id))
        .map((s) => s.name),
    })
  }
  async function run(req: WorkspaceRequest, item: Entry) {
    const plan = compileFlow(item.definition, (s) => resolve(s).type)
    const values = req.workflow?.inputs ?? {}
    if (
      plan.inputs.some((n) => !Object.prototype.hasOwnProperty.call(values, n)) ||
      Object.keys(values).some((n) => !plan.inputs.includes(n))
    )
      throw new Error('Supply exactly these workflow inputs: ' + JSON.stringify(plan.inputs))
    const card = proposal(req.callId, 'run', plan, item)
    card.values = Object.fromEntries(
      Object.entries(values).map(([k, v]) => [k, sensitive(k) ? '••••••' : v]),
    )
    if (!(await scope.approve(card))) throw new Error('Workflow run declined. Do not retry.')
    let latest: Output | undefined
    function progress(p: Progress) {
      const { step, output, ...state } = p
      card.progress[step.id] = {
        ...state,
        rows: output?.rows.length,
        truncated: output?.truncated,
        affected: output?.affected,
      }
      if (output) latest = output
    }
    try {
      if ((await load(item.id)).revision !== item.revision)
        throw new Error('Workflow changed. Read the new revision first.')
      await runSteps(
        plan,
        values,
        resolve,
        progress,
        signal,
        scope.mode === 'full' ? 'full' : 'review',
      )
      check()
      card.state = 'executed'
      const output = latest
      return {
        executed: true,
        workflowId: item.id,
        steps: card.progress,
        ...(prefs.readRows && agentPrefs.value.readRows && output?.rows.length
          ? scope.sample(
              item.definition.name,
              output.rows,
              output.truncated ? undefined : output.rows.length,
            )
          : {}),
      }
    } catch (e) {
      const started = Object.keys(card.progress).length > 0
      card.state = started ? 'unknown' : 'expired'
      card.error = started
        ? 'Run stopped. Check for changes before retrying.'
        : e instanceof Error && e.name === 'Error'
          ? e.message
          : 'Could not verify this workflow.'
      throw new Error(card.error + ' Do not retry.')
    }
  }
  async function call(req: WorkspaceRequest) {
    check()
    const {
      name,
      args: { workflowId: id },
    } = req
    if (name === 'read_workflow') {
      seen.delete(id)
      const item = await load(id)
      const plan = compileFlow(item.definition, (s) => source(s).type)
      const result = { workflowId: id, definition: item.definition, inputs: plan.inputs }
      if (new TextEncoder().encode(JSON.stringify(result)).length > 65536)
        throw new Error('Workflow is too large to review in chat. Open it in the editor.')
      seen.set(id, item)
      return result
    }
    const original = name === 'create_workflow' ? undefined : seen.get(id)
    if (name !== 'create_workflow' && !original)
      throw new Error('Read this workflow first in the current turn.')
    if (name === 'run_workflow' && original) return run(req, original)
    checkEditor(original?.id)
    const definition = req.workflow?.definition
    if (!definition || !flows.canEdit)
      throw new Error('Project management access is required to save workflows.')
    const plan = compileFlow(definition, (s) => source(s).type)
    const next = plan.workflow
    const before = original?.definition
    if (!next.trigger && before?.trigger) next.trigger = before.trigger
    for (const step of next.steps)
      step.position ??= before?.steps.find((s) => s.id === step.id)?.position
    if (next.steps.some((s) => !s.position)) arrangeFlow(next)
    const card = proposal(req.callId, original ? 'update' : 'create', plan, original)
    if (!(await scope.approve(card))) throw new Error('User declined the workflow. Do not retry.')
    let saving = false
    try {
      checkEditor(original?.id)
      if (!flows.canEdit) throw new Error('Permission changed.')
      for (const step of next.steps) if (!isLocal(step.kind)) source(step)
      saving = true
      const item = await check().save(plan, original, signal)
      card.workflowId = item.id
      card.state = 'executed'
      seen.set(item.id, item)
      return { saved: true, workflowId: item.id, name: item.definition.name, inputs: plan.inputs }
    } catch (e) {
      const status = isAxiosError(e) ? e.response?.status : undefined
      card.state = !saving || (status && status >= 400 && status < 500) ? 'expired' : 'unknown'
      card.error =
        status === 409
          ? 'A newer workflow revision exists.'
          : card.state === 'expired'
            ? 'Save rejected. Check permissions, editor and workflow.'
            : 'Save outcome unknown. Verify the workflow.'
      throw new Error(card.error + ' Do not retry.')
    }
  }
  return { list, call, link }
}
