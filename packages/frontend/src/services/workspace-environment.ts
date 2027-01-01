export const environments = ['Default', 'Development', 'Staging', 'Production'] as const
export type Environment = (typeof environments)[number]
export type EnvironmentScope = { serverId: string; serverUrl: string; projectId: string }

export function environmentKey(scope: EnvironmentScope) {
  // Electron assigns the local server a new port at launch.
  const server = scope.serverId === 'local-computer' ? scope.serverId : scope.serverUrl
  return JSON.stringify([server, scope.projectId])
}

// Previously each datasource had its own label. Preserve the strongest guard when
// merging them, including for projects that haven't been opened in this session.
export function workspaceDefaults(legacy: Record<string, Environment>) {
  const result: Record<string, Environment> = {}
  for (const [key, value] of Object.entries(legacy)) {
    let parts: unknown
    try {
      parts = JSON.parse(key)
    } catch {
      continue
    }
    if (!Array.isArray(parts) || parts.length !== 3) continue
    const workspace = JSON.stringify(parts.slice(0, 2))
    if (environments.indexOf(value) > environments.indexOf(result[workspace] ?? 'Default')) {
      result[workspace] = value
    }
  }
  return result
}
