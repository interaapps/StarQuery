import type { Workflow, Progress } from './workflows.mts'
import type { Bindings } from './sql.mts'
import type { ChartSpec } from './chart.mts'
import type { InterfaceChanges, Widget } from './interfaces.mts'

export type AgentAttachment =
  | { kind: 'sql'; text: string }
  | {
      kind: 'schema'
      table: string
      columns: { name: string; type: string; primaryKey: boolean }[]
    }
  | { kind: 'selection'; columns: string[]; rows: Record<string, unknown>[] }

export type Selection = Extract<AgentAttachment, { kind: 'selection' }>
export type AgentModel = {
  id: string
  name: string
  description: string
  isDefault: boolean
  loadEfforts?: boolean
  defaultEffort?: string
  efforts: { id: string; description: string }[]
}

export type WorkspaceRequest = {
  type: 'workspace'
  callId: string
  name: string
  args: Record<string, string>
  changes?: InterfaceChanges
  workflow?: { definition?: Workflow; inputs?: Bindings; columns?: Record<string, string> }
}
export type WorkspaceAnswer = { data: unknown; error?: never } | { error: string; data?: never }

export type AgentMode = 'suggest' | 'full'

export type AgentReference = {
  mention: string
  kind: 'database' | 'table' | 'interface' | 'workflow' | 'editor' | 'result' | 'script' | 'view'
  sourceId?: string
  table?: string
  interfaceId?: string
  workflowId?: string
  tabId?: string
  result?: string
  entryId?: string
}

export type AgentContext = {
  mode?: AgentMode
  workspace?: boolean
  focus?: string
  references?: AgentReference[]
  dialect?: string
  attachments: AgentAttachment[]
}

export type AgentTurn = {
  id: string
  chatId?: string
  history?: string
  instructions?: string
  effort?: string
  prompt: string
  model?: string
  context: AgentContext
}

type ApprovalState = 'pending' | 'running' | 'declined' | 'executed' | 'expired' | 'unknown'
export type InterfaceProposal = {
  type: 'interface'
  callId: string
  state: ApprovalState
  name: string
  previousName?: string
  interfaceId?: string
  unsaved: boolean
  pages: {
    id: string
    name: string
    widgets: (Pick<Widget, 'id' | 'kind' | 'title' | 'width' | 'height' | 'parent'> & {
      changed: boolean
    })[]
  }[]
  removed: string[]
  changes: InterfaceChanges
  linkedWorkflows?: string[]
  error?: string
}

export type WorkflowProposal = {
  type: 'workflow'
  callId: string
  action: 'create' | 'update' | 'run'
  workflowId?: string
  state: ApprovalState
  definition: Workflow
  sources: Record<string, string>
  inputs: string[]
  values?: Bindings
  progress: Record<
    string,
    Omit<Progress, 'step' | 'output'> & { rows?: number; truncated?: boolean; affected?: number }
  >
  removed?: string[]
  error?: string
}

export type AgentOutput =
  | WorkflowProposal
  | InterfaceProposal
  | { type: 'text'; text: string }
  | { type: 'activity'; name: string }
  | { type: 'query'; sql: string; sourceId?: string }
  | { type: 'result'; title: string; cells: Selection; total?: number }
  | ({
      type: 'approval'
      callId: string
      sourceId: string
      sourceName: string
      outcome?: string
      operation?: string
      state: ApprovalState
    } & ({ sql: string; http?: never } | { http: string; sql?: never }))
  | (ChartSpec & { type: 'chart'; cells?: Selection; source?: string; total?: number })

export type UsageLimit = { id: string; usedPercent: number; minutes?: number; reset?: number }
export type TokenUsage = {
  total: number
  input: number
  output: number
  last: number
  context?: number
}
export type ProviderUsage = { limits?: UsageLimit[]; tokens?: TokenUsage }

export type AgentEvent = {
  id: string
  output:
    | AgentOutput
    | WorkspaceRequest
    | ({ type: 'usage' } & ProviderUsage)
    | { type: 'end'; status: 'completed' | 'failed' | 'interrupted'; error?: string }
}

export type AgentStatus = {
  path: string
  version: string
  signedIn: boolean
  loginHint?: string
  models: AgentModel[]
  limits?: UsageLimit[]
}

export type SetupAction = 'install' | 'login'
export type ProviderInfo = {
  id: string
  name: string
  executable: string
  detected: boolean
  setup?: { install?: string; login: string; installPreview?: boolean }
}
export type AgentBridge = {
  providers(): Promise<ProviderInfo[]>
  setup(
    provider: string,
    action: SetupAction,
    preview?: (text: string) => void,
  ): Promise<boolean | AgentStatus>
  cancelSetup(): Promise<void>
  modelOptions(id: string): Promise<AgentModel | undefined>
  connect(provider: string, choosePath?: boolean | 'auto'): Promise<AgentStatus | null>
  send(turn: AgentTurn): Promise<void>
  stop(id: string): Promise<void>
  answer(id: string, callId: string, result: WorkspaceAnswer): Promise<void>
  forget(chatId: string): Promise<void>
  reset(): Promise<void>
  subscribe(handler: (event: AgentEvent) => void): () => void
}

export const maxContextBytes = 64 * 1024
export const maxRows = 100
export const maxPrompt = 16000
