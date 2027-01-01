import type { AgentModel, AgentStatus, ProviderUsage } from '../../../types/agent.mts'
import type { McpConnection } from './mcp.mts'

// Providers only translate the chat protocol. Context, tool access and UI
// events are managed by the host and stay the same for every provider.
export interface ProviderSession {
  status: AgentStatus
  // One-shot CLIs rely on StarQuery's transcript for follow-ups.
  replayHistory?: boolean
  modelOptions?(id: string): Promise<AgentModel>
  run(
    message: string,
    model: string | undefined,
    text: (delta: string) => void,
    signal: AbortSignal,
    effort?: string,
    usage?: (update: ProviderUsage) => void,
  ): Promise<void>
  close(): void
}

export interface AgentProvider {
  id: string
  name: string
  executable: string
  connect(mcp: McpConnection, executable?: string): Promise<ProviderSession>
}
