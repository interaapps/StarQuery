import { HttpValidationError, parseHttpConfig, type HttpConfig } from '../../../../types/http.mts'

export function httpIssue(config: Record<string, unknown>, redacted: string[]) {
  try {
    parseHttpConfig({
      ...config,
      credential: config.credential || (redacted.includes('credential') ? 'saved' : ''),
    })
  } catch (e) {
    if (!(e instanceof HttpValidationError)) throw e
    const path = e.path
    const endpoint =
      path[0] === 'endpoints' && typeof path[1] === 'number'
        ? (config as HttpConfig).endpoints[path[1]]
        : undefined
    const field = String(endpoint ? path[2] : path[0])
    const row = endpoint ? path[3] : path[1]
    const section = endpoint
      ? endpoint.name.trim() || 'Endpoint ' + (Number(path[1]) + 1)
      : ['baseUrl', 'endpoints'].includes(field)
        ? ''
        : 'Globals'
    const label =
      typeof row === 'number' && ['params', 'variables'].includes(field)
        ? (field === 'params' ? 'Parameter ' : 'Variable ') + (row + 1)
        : ''
    return { path, message: [section, label, e.message].filter(Boolean).join(' · ') }
  }
}
