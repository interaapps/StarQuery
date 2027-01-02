/// <reference types="vite/client" />

declare global {
  interface Window {
    starqueryDesktop?: {
      isElectron: boolean
      onLink?: (listener:(uri:string)=>void)=>()=>void
      updates?: import('../types/updates.mts').UpdateBridge
      agent?: import('../types/agent.mts').AgentBridge
      getConfig: () => Promise<Record<string, unknown>>
      setConfig: (config: Record<string, unknown>) => Promise<{ ok: boolean }>
      getLocalServerUrl: () => Promise<string | null>
      pickSqliteFile: () => Promise<string | null>
    }
  }
}

export {}
