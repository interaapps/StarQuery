import { z } from 'zod'

export const httpDefinition = {
  type: 'http',
  label: 'HTTP / REST',
  kind: 'resource',
  icon: '',
  capabilities: {
    sqlQuery: false,
    tableBrowser: false,
    dataEditor: false,
    schemaEditor: false,
    resourceBrowser: true,
  },
} as const

export const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const
export const bodyTypes = ['none', 'json', 'form', 'multipart', 'text'] as const
export const variableTypes = ['auto', 'string', 'number', 'boolean', 'json'] as const
export const isRead = (method: string) => ['GET', 'HEAD', 'OPTIONS'].includes(method)
export const token = /\{\{([A-Za-z_]\w{0,99})\}\}/g
export const pathTemplate = (path: string) =>
  path.replace(/(?<!\{)\{([A-Za-z_]\w*)\}(?!\})/g, '{{$1}}')
export const validName = (s: string) =>
  /^[A-Za-z_]\w{0,99}$/.test(s) && !['__proto__', 'constructor', 'prototype'].includes(s)
const variable = z.object({
  name: z.string().refine(validName, 'Use a variable name such as order_id.'),
  value: z.string().max(65536).default(''),
  type: z.enum(variableTypes).default('auto'),
  optional: z.boolean().default(false),
  secret: z.boolean().default(false),
})
const param = z.object({
  in: z.enum(['query', 'header', 'cookie', 'form']),
  name: z.string().trim().min(1).max(256),
  value: z.string().max(65536),
})
const endpoint = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/, 'Use letters, digits, underscores or dashes.'),
  name: z.string().trim().min(1).max(160),
  group: z.string().trim().max(100).default(''),
  method: z.enum(methods),
  path: z.string().trim().min(1).max(4096),
  description: z.string().max(2000).default(''),
  params: z.array(param).max(256).default([]),
  variables: z.array(variable).max(256).default([]),
  bodyType: z.enum(bodyTypes).default('none'),
  body: z.string().max(262144).default(''),
  responsePath: z.string().trim().max(512).default(''),
  auth: z.boolean().default(true),
})
export const httpSchema = z.object({
  baseUrl: z.string().trim().max(2048),
  timeoutMs: z.number().int().min(100).max(60000).default(15000),
  authType: z.enum(['none', 'bearer', 'basic', 'header', 'query']).default('none'),
  authName: z.string().trim().max(256).default(''),
  credential: z.string().max(16384).default(''),
  variables: z.array(variable).max(256).default([]),
  params: z.array(param).max(256).default([]),
  endpoints: z.array(endpoint).min(1, 'Add or import an endpoint.').max(2000),
})
export type HttpConfig = z.infer<typeof httpSchema>
export type Endpoint = z.infer<typeof endpoint>
export type Variable = z.infer<typeof variable>
export type Param = z.infer<typeof param>
export type HttpResponse = {
  status: number
  durationMs: number
  headers: Record<string, string>
  body: unknown
  rows: Record<string, unknown>[]
  total: number
  error?: string
}

export function endpointGroup(ep: { group?: string; path: string }) {
  if (ep.group?.trim()) return ep.group.trim()
  const segment = ep.path
    .split(/[?#]/, 1)[0]
    .split('/')
    .find((part) => part && !part.includes('{') && !/^(?:api|v\d+(?:\.\d+)*)$/i.test(part))
  if (!segment) return 'General'
  return segment[0].toUpperCase() + segment.slice(1)
}

export function newEndpoint(
  id: string,
  name: string,
  path = '/',
  method: Endpoint['method'] = 'GET',
) {
  return endpoint.parse({ id, name, path, method })
}
export function newVariable(name = '', value = ''): Variable {
  return { name, value, type: 'auto', secret: false, optional: false }
}
export function newHttpConfig(): HttpConfig {
  return {
    baseUrl: '',
    timeoutMs: 15000,
    authType: 'none',
    authName: '',
    credential: '',
    variables: [],
    params: [],
    endpoints: [],
  }
}

export function requestParams(config: HttpConfig, ep: Endpoint) {
  const local = new Set(ep.params.map(paramKey))
  return [...config.params.filter((p) => !local.has(paramKey(p))), ...ep.params].filter(
    (p) => p.in !== 'form' || ['form', 'multipart'].includes(ep.bodyType),
  )
}
const paramKey = (p: Param) => p.in + ':' + (p.in === 'header' ? p.name.toLowerCase() : p.name)

// Surface only variables used by this operation. Secret values never become caller inputs.
export function httpInputs(config: HttpConfig, ep: Endpoint) {
  const vars = new Map(config.variables.map((v) => [v.name, v]))
  for (const local of ep.variables) {
    const global = vars.get(local.name)
    if (!global?.secret)
      vars.set(local.name, { ...local, value: local.value || global?.value || '' })
  }
  const texts = [
    pathTemplate(ep.path),
    ...requestParams(config, ep).map((p) => p.value),
    ...(['text', 'json'].includes(ep.bodyType) ? [ep.body] : []),
  ]
  const names = new Set(texts.flatMap((t) => Array.from(t.matchAll(token), (m) => m[1])))
  return [...names].map((name) => vars.get(name) ?? newVariable(name)).filter((v) => !v.secret)
}
export function requiredInputs(config: HttpConfig, ep: Endpoint) {
  return httpInputs(config, ep)
    .filter((v) => !v.optional && !v.value)
    .map((v) => v.name)
}

export function checkEndpoint(
  config: HttpConfig,
  id: string,
  write: boolean,
  values?: Record<string, unknown>,
) {
  const ep = config.endpoints.find((e) => e.id === id)
  if (!ep || isRead(ep.method) === write) throw new Error('Choose a matching HTTP endpoint.')
  if (values) {
    const inputs = httpInputs(config, ep)
    for (const name of Object.keys(values))
      if (!inputs.some((v) => v.name === name))
        throw new Error('Unknown or protected HTTP variable: ' + name)
    for (const v of inputs)
      if (!v.optional && !v.value && !Object.prototype.hasOwnProperty.call(values, v.name))
        throw new Error('Missing HTTP variable: ' + v.name)
  }
  return ep
}

export class HttpValidationError extends Error {
  readonly path: PropertyKey[]
  constructor(message: string, path: PropertyKey[]) {
    super(message)
    this.path = path
  }
}

function duplicate(list: string[]) {
  const seen = new Set<string>()
  return list.findIndex((value) => {
    if (seen.has(value)) return true
    seen.add(value)
    return false
  })
}
const header = /^[!#$%&'*+.^_|~0-9A-Za-z-]+$/
function checkHeader(name: string) {
  if (
    !header.test(name) ||
    /^(host|connection|content-length|transfer-encoding|upgrade|expect|proxy-.*|te|trailer|x-http-method(-override)?|x-method-override|accept-encoding)$/i.test(
      name,
    )
  )
    throw new Error('Invalid or reserved header: ' + name)
}
function checkParams(list: Param[]) {
  for (const [i, p] of list.entries()) {
    try {
      if (p.in === 'header') {
        checkHeader(p.name)
        if (
          /^(authorization|cookie|x-api-key|api-key|x-auth-token)$/i.test(p.name) &&
          !p.value.includes('{{')
        )
          throw new Error('Use authentication settings or a secret variable for ' + p.name + '.')
      }
      if (p.in === 'cookie' && !header.test(p.name)) throw new Error('Invalid cookie name.')
      checkTemplate(p.value)
    } catch (e) {
      throw new HttpValidationError((e as Error).message, ['params', i])
    }
  }
}

function checkVariables(list: Variable[], global: boolean) {
  const i = duplicate(list.map((v) => v.name))
  if (i >= 0)
    throw new HttpValidationError('Variable “' + list[i].name + '” is defined twice.', [
      'variables',
      i,
      'name',
    ])
  for (const [index, v] of list.entries()) {
    if (!v.secret) continue
    if (!global)
      throw new HttpValidationError('Define secrets only in global variables.', [
        'variables',
        index,
        'secret',
      ])
    if (!v.value)
      throw new HttpValidationError('Enter a value for secret “' + v.name + '”.', [
        'variables',
        index,
        'value',
      ])
  }
}
function checkTemplate(text: string) {
  if (
    text.replace(token, '').includes('{{') ||
    Array.from(text.matchAll(token)).some((m) => !validName(m[1]))
  )
    throw new Error('Use variable names such as {{order_id}}.')
}

export function parseHttpConfig(raw: unknown) {
  const result = httpSchema.safeParse(raw)
  if (!result.success) {
    const issue = result.error.issues[0]
    const field = issue.path.at(-1)
    const messages: Record<string, string> = {
      timeoutMs: 'Enter a whole timeout between 100 and 60,000 ms.',
      endpoints: 'Add or import between 1 and 2,000 endpoints.',
      id: 'Use 1–100 letters, digits, underscores or dashes for the endpoint ID.',
      path: 'Enter a path starting with / (up to 4,096 characters).',
      baseUrl: 'Enter a base URL up to 2,048 characters long.',
      name: issue.path.includes('variables')
        ? 'Enter a variable name such as order_id.'
        : issue.path.includes('params')
          ? 'Enter a parameter name (up to 256 characters).'
          : 'Enter an endpoint name (up to 160 characters).',
    }
    const message =
      field === 'endpoints' && issue.code === 'too_small'
        ? 'Add an endpoint or import an OpenAPI specification.'
        : (messages[String(field)] ?? issue.message)
    throw new HttpValidationError(message, issue.path)
  }
  const config = result.data
  let base
  try {
    base = new URL(config.baseUrl)
  } catch {
    throw new HttpValidationError('Enter a full HTTP or HTTPS base URL.', ['baseUrl'])
  }
  if (
    !['http:', 'https:'].includes(base.protocol) ||
    base.username ||
    base.password ||
    /[?#{}\\]/.test(config.baseUrl)
  )
    throw new HttpValidationError(
      'Use a fixed HTTP(S) base URL without credentials, query or fragment.',
      ['baseUrl'],
    )
  config.baseUrl = base.href.replace(/\/+$/, '')
  if (['header', 'query', 'basic'].includes(config.authType) && !config.authName)
    throw new HttpValidationError(
      config.authType === 'basic' ? 'Enter the Basic auth username.' : 'Enter the API key name.',
      ['authName'],
    )
  if (config.authType === 'header') {
    try {
      checkHeader(config.authName)
    } catch (e) {
      throw new HttpValidationError((e as Error).message, ['authName'])
    }
  }
  if (config.authType !== 'none' && !config.credential)
    throw new HttpValidationError(
      config.authType === 'basic'
        ? 'Enter the password.'
        : config.authType === 'bearer'
          ? 'Enter the bearer token.'
          : 'Enter the API key.',
      ['credential'],
    )
  if (config.authType === 'none') config.credential = ''
  if (config.authType === 'basic' && config.authName.includes(':'))
    throw new HttpValidationError('Basic auth usernames cannot contain a colon.', ['authName'])
  checkVariables(config.variables, true)
  checkParams(config.params)
  const repeated = duplicate(config.endpoints.map((e) => e.id))
  if (repeated >= 0)
    throw new HttpValidationError('Choose a unique endpoint ID.', ['endpoints', repeated, 'id'])
  for (const [index, ep] of config.endpoints.entries()) {
    let field = 'path'
    try {
      checkVariables(ep.variables, false)
      checkParams(ep.params)
      const path = pathTemplate(ep.path)
      checkTemplate(path)
      if (
        !/^\/(?!\/)/.test(path) ||
        /[?#\\{}]|%(2e|2f|5c)|(?:^|\/)\.{1,2}(?:\/|$)/i.test(path.replace(token, 'v'))
      )
        throw new Error(
          'Use a relative path such as /orders/{id}. Add query parameters separately.',
        )
      field = 'body'
      if (['GET', 'HEAD'].includes(ep.method) && ep.bodyType !== 'none')
        throw new Error('GET and HEAD cannot have a body.')
      if (ep.bodyType === 'json') {
        let dynamicKey = false
        try {
          JSON.parse(ep.body, (key, value) => {
            if (key.includes('{{')) dynamicKey = true
            return value
          })
        } catch {
          throw new Error('Enter valid JSON with placeholders inside quotes.')
        }
        if (dynamicKey) throw new Error('Use fixed JSON field names.')
      }
      if (['json', 'text'].includes(ep.bodyType)) checkTemplate(ep.body)
    } catch (e) {
      throw new HttpValidationError((e as Error).message, [
        'endpoints',
        index,
        ...(e instanceof HttpValidationError ? e.path : [field]),
      ])
    }
  }
  return config
}
