import { parse } from 'yaml'
import {
  methods,
  newEndpoint,
  newVariable,
  validName,
  type Endpoint,
  type HttpConfig,
  type Param,
} from '../../../../types/http.mts'

type Obj = Record<string, unknown>
const object = (v: unknown): Obj =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {}
const array = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const text = (v: unknown) => (typeof v === 'string' ? v : '')
function identifier(value: string) {
  const name = value
    .replace(/\W+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 90)
  return validName(name) ? name : 'v_' + name
}
function unique(base: string, used: Set<string>) {
  let name = base
  for (let n = 2; used.has(name); n++) name = base + '_' + n
  used.add(name)
  return name
}

// Parse only the document selected by the user. Never fetch external references.
export function importOpenApi(input: string) {
  if (input.length > 8 * 1024 * 1024) throw new Error('Specification exceeds 8 MiB.')
  const doc = object(
    input.trimStart().startsWith('{') ? JSON.parse(input) : parse(input, { maxAliasCount: 0 }),
  )
  const swagger = doc.swagger === '2.0'
  if (!swagger && !/^3\./.test(text(doc.openapi)))
    throw new Error('Expected OpenAPI 3.x or Swagger 2.0.')
  const warnings = new Set<string>()
  let budget = 50000
  function deref(raw: unknown): Obj {
    let v = object(raw)
    const seen = new Set()
    while (v.$ref) {
      const ref = text(v.$ref)
      if (!ref.startsWith('#/') || seen.has(ref) || seen.size > 32)
        throw new Error('Use local, non-circular references in one file: ' + ref)
      seen.add(ref)
      let node = doc
      for (const token of ref.slice(2).split('/')) {
        const name = token.replace(/~1/g, '/g').replace(/~0/g, '~')
        if (!Object.prototype.hasOwnProperty.call(node, name))
          throw new Error('Unknown reference: ' + ref)
        node = object(node[name])
      }
      v = node
    }
    return v
  }
  const server = object(array(doc.servers)[0])
  const baseUrl =
    swagger && doc.host
      ? (text(array(doc.schemes)[0]) || 'https') + '://' + text(doc.host) + text(doc.basePath)
      : text(server.url).replace(/\{([^}]+)\}/g, (_, name) =>
          text(object(object(server.variables)[name]).default),
        )
  if (!/^https?:\/\//i.test(baseUrl)) warnings.add('Enter an absolute base URL for this API.')
  if (array(doc.servers).length > 1)
    warnings.add('The first server is selected. Check the base URL.')
  const schemes = object(swagger ? doc.securityDefinitions : object(doc.components).securitySchemes)
  let authType: HttpConfig['authType'] = 'none',
    authName = ''
  const security = Object.keys(object(array(doc.security)[0]))[0] ?? Object.keys(schemes)[0]
  if (security) {
    const scheme = deref(schemes[security])
    if (scheme.type === 'apiKey' && (scheme.in === 'header' || scheme.in === 'query')) {
      authType = scheme.in
      authName = text(scheme.name)
    } else if (scheme.type === 'basic' || scheme.scheme === 'basic') authType = 'basic'
    else if (scheme.scheme === 'bearer' || scheme.type === 'oauth2') authType = 'bearer'
    warnings.add('Check authentication and enter your credentials under Globals.')
  }
  const endpoints: Endpoint[] = []
  const ids = new Set<string>()
  for (const [path, raw] of Object.entries(object(doc.paths))) {
    if (!path.startsWith('/')) continue
    const item = deref(raw)
    for (const method of methods) {
      const op = object(item[method.toLowerCase()])
      if (!Object.keys(op).length) continue
      if (endpoints.length >= 2000) throw new Error('Import at most 2,000 endpoints at a time.')
      const id = unique(identifier(text(op.operationId) || method.toLowerCase() + path), ids)
      const ep = newEndpoint(
        id,
        (text(op.summary) || text(op.operationId) || path).slice(0, 160),
        path,
        method,
      )
      ep.group =
        array(op.tags)
          .map(text)
          .find((tag) => tag.trim())
          ?.trim()
          .slice(0, 100) ?? ''
      ep.description = text(op.description).slice(0, 2000)
      const requirements = op.security ?? doc.security
      if (Array.isArray(requirements)) {
        const names = requirements.flatMap((r) => Object.keys(object(r)))
        ep.auth = names.includes(security)
        if (names.some((name) => name !== security))
          warnings.add('Multiple authentication schemes found. Review each endpoint before use.')
      }
      if (op.servers || item.servers) warnings.add('Operation-specific server URLs are ignored.')
      const names = new Set<string>()
      function variable(name: string, schema: Obj, required: boolean) {
        if (--budget < 0 || ep.variables.length >= 256)
          throw new Error('Too many input fields in the specification.')
        const key = unique(identifier(name), names)
        const v = newVariable(key)
        const type = schema.type
        v.type =
          type === 'number' || type === 'integer'
            ? 'number'
            : type === 'boolean'
              ? 'boolean'
              : type === 'object' || type === 'array'
                ? 'json'
                : 'string'
        v.optional = !required
        if (schema.default !== undefined && !/password|token|secret|api.?key/i.test(name))
          v.value =
            typeof schema.default === 'object'
              ? JSON.stringify(schema.default)
              : String(schema.default)
        ep.variables.push(v)
        return '{{' + key + '}}'
      }
      const parameters = new Map<string, Obj>()
      for (const p of [...array(item.parameters), ...array(op.parameters)]) {
        const param = deref(p)
        parameters.set(text(param.in) + ':' + text(param.name), param)
      }
      const consumes = array(op.consumes ?? doc.consumes).map(text)
      let bodySchema: Obj | undefined,
        required = false
      let format = consumes[0] || 'application/json'
      for (const p of parameters.values()) {
        const name = text(p.name)
        if (p.in === 'body') {
          bodySchema = deref(p.schema)
          required = !!p.required
          continue
        }
        if (!name || !['path', 'query', 'header', 'cookie', 'formData'].includes(text(p.in)))
          continue
        if (p.in === 'header' && /^(authorization|content-type)$/i.test(name)) {
          warnings.add('Check the authorization and content type settings.')
          continue
        }
        const value = variable(name, deref(p.schema ?? p), p.in === 'path' || !!p.required)
        if (p.in === 'path') ep.path = ep.path.split('{' + name + '}').join(value)
        else {
          if (p.in === 'formData')
            ep.bodyType = consumes.includes('multipart/form-data') ? 'multipart' : 'form'
          ep.params.push({ in: p.in === 'formData' ? 'form' : (p.in as Param['in']), name, value })
        }
      }
      if (op.requestBody) {
        const body = deref(op.requestBody)
        const content = object(body.content)
        const formats = Object.keys(content)
        format = formats.find((k) => k.includes('json')) ?? formats[0] ?? 'application/json'
        if (formats.length > 1) warnings.add('Only one request format per operation is imported.')
        bodySchema = deref(object(content[format]).schema)
        required = !!body.required
      }
      if (bodySchema && !['GET', 'HEAD'].includes(method)) {
        const props = object(bodySchema.properties)
        const needs = array(bodySchema.required)
        if (format === 'application/x-www-form-urlencoded' || format === 'multipart/form-data') {
          ep.bodyType = format.startsWith('multipart') ? 'multipart' : 'form'
          for (const [name, prop] of Object.entries(props)) {
            const field = deref(prop)
            if (field.readOnly) continue
            if (field.format === 'binary')
              warnings.add('Multipart uploads support text fields only.')
            ep.params.push({ in: 'form', name, value: variable(name, field, needs.includes(name)) })
          }
        } else if (format.includes('json')) {
          ep.bodyType = 'json'
          // Keep nested structures as single typed values, including recursive schemas.
          const fields = Object.entries(props).filter(([, p]) => !deref(p).readOnly)
          const body = fields.length
            ? Object.fromEntries(
                fields.map(([name, p]) => [name, variable(name, deref(p), needs.includes(name))]),
              )
            : variable('body', { type: 'object', ...bodySchema }, required)
          ep.body = JSON.stringify(body, null, 2)
          if (format !== 'application/json')
            ep.params.push({ in: 'header', name: 'Content-Type', value: format })
        } else {
          ep.bodyType = 'text'
          ep.body = variable('body', bodySchema, required)
          ep.params.push({ in: 'header', name: 'Content-Type', value: format })
          if (!format.startsWith('text/'))
            warnings.add('Review non-JSON request bodies before use.')
        }
      }
      endpoints.push(ep)
    }
  }
  if (!endpoints.length) throw new Error('No supported HTTP operations found under paths.')
  return { endpoints, baseUrl, authType, authName, warnings: [...warnings] }
}
