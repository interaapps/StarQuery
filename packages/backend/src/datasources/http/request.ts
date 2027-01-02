import { lookup } from 'node:dns/promises'
import { request as http, type IncomingMessage } from 'node:http'
import { request as https } from 'node:https'
import { isIP } from 'node:net'
import ipaddr from 'ipaddr.js'
import {
  httpInputs,
  requestParams,
  pathTemplate,
  token,
  type Endpoint,
  type HttpConfig,
  type HttpResponse,
  type Variable,
} from '../../../../types/http.mts'

const limit = 5 * 1024 * 1024

function convert(v: Variable, value: unknown) {
  switch (v.type) {
    case 'string':
      return String(value)
    case 'boolean':
      if (value === true || value === 'true') return true
      if (value === false || value === 'false') return false
      break
    case 'number':
      if (
        ['string', 'number'].includes(typeof value) &&
        String(value).trim() &&
        Number.isFinite(Number(value))
      )
        return Number(value)
      break
    case 'json':
      if (typeof value !== 'string') return value
      try {
        return JSON.parse(value)
      } catch {
        break
      }
    default:
      return value
  }
  throw new Error('Expected ' + v.type + ' for ' + v.name + '.')
}
const stringify = (v: unknown) => (typeof v === 'object' ? JSON.stringify(v) : String(v))

export async function buildRequest(
  config: HttpConfig,
  ep: Endpoint,
  inputs: Record<string, unknown>,
) {
  const values = new Map<string, unknown>()
  for (const v of config.variables) if (v.secret) values.set(v.name, v.value)
  for (const v of httpInputs(config, ep)) {
    const value = Object.hasOwn(inputs, v.name) ? inputs[v.name] : v.value
    if (value === '' || value === undefined) {
      if (!v.optional) throw new Error('Missing HTTP variable: ' + v.name)
    } else values.set(v.name, convert(v, value))
  }
  const used = new Set<string>()
  let remaining = limit
  function render(text: string, path = false): unknown {
    if (!path && /^\{\{[a-zA-Z_]\w*\}\}$/.test(text)) {
      const name = text.slice(2, -2)
      used.add(name)
      const value = values.get(name)
      if (value !== undefined) remaining -= Buffer.byteLength(stringify(value))
      if (remaining < 0) throw new Error('Request is too large.')
      return value
    }
    let missing = false
    const result = text.replace(token, (_, name) => {
      if (!values.has(name)) {
        if (path) throw new Error('Missing path parameter: ' + name)
        missing = true
        return ''
      }
      used.add(name)
      const value = stringify(values.get(name))
      if (path && (!value || value === '.' || value === '..'))
        throw new Error('Invalid path parameter: ' + name)
      remaining -= Buffer.byteLength(value)
      if (remaining < 0) throw new Error('Request is too large.')
      return path ? encodeURIComponent(value) : value
    })
    return missing ? undefined : result
  }
  function json(value: unknown, depth = 0): unknown {
    if (depth > 48) throw new Error('JSON nesting is too deep.')
    if (typeof value === 'string') return render(value)
    if (Array.isArray(value))
      return value.map((v) => json(v, depth + 1)).filter((v) => v !== undefined)
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, json(v, depth + 1)]))
    return value
  }

  const path = String(render(pathTemplate(ep.path), true))
  if (/(?:^|\/)\.{1,2}(?:\/|$)/.test(path)) throw new Error('Invalid path parameter.')
  const url = new URL(config.baseUrl + path)
  if (url.origin !== new URL(config.baseUrl).origin) throw new Error('Invalid HTTP origin.')
  const headers = new Headers()
  const cookies: string[] = []
  const fields: [string, string][] = []
  for (const p of requestParams(config, ep)) {
    const value = render(p.value)
    if (value === undefined) continue
    const items = Array.isArray(value) ? value : [value]
    if (items.length > 1000) throw new Error('Too many values for ' + p.name + '.')
    if (p.in === 'header') {
      try {
        headers.set(p.name, items.map(stringify).join(', '))
      } catch {
        throw new Error('Invalid header: ' + p.name)
      }
      continue
    }
    for (const item of items) {
      const text = stringify(item)
      if (p.in === 'query') url.searchParams.append(p.name, text)
      if (p.in === 'form') fields.push([p.name, text])
      if (p.in === 'cookie') cookies.push(p.name + '=' + encodeURIComponent(text))
    }
  }
  if (cookies.length) headers.set('cookie', cookies.join('; '))
  const secrets: string[] = []
  if (ep.auth && config.authType !== 'none') {
    const { authType, authName, credential } = config
    secrets.push(credential)
    try {
      if (authType === 'query') url.searchParams.set(authName, credential)
      if (authType === 'header') headers.set(authName, credential)
      if (authType === 'bearer') headers.set('Authorization', 'Bearer ' + credential)
      if (authType === 'basic') {
        const encoded = Buffer.from(authName + ':' + credential).toString('base64')
        secrets.push(encoded)
        headers.set('Authorization', 'Basic ' + encoded)
      }
    } catch {
      throw new Error('Invalid HTTP authentication settings.')
    }
  }

  let body: Buffer | undefined
  let contentType: string | undefined
  if (ep.bodyType === 'json') {
    const data = json(JSON.parse(ep.body))
    if (data !== undefined) body = Buffer.from(JSON.stringify(data))
    contentType = 'application/json'
  } else if (ep.bodyType === 'form') {
    body = Buffer.from(new URLSearchParams(fields).toString())
    contentType = 'application/x-www-form-urlencoded'
  } else if (ep.bodyType === 'multipart') {
    const form = new FormData()
    for (const [k, v] of fields) form.append(k, v)
    const data = new Response(form)
    body = Buffer.from(await data.arrayBuffer())
    headers.set('content-type', data.headers.get('content-type')!)
  } else if (ep.bodyType === 'text') {
    body = Buffer.from(stringify(render(ep.body) ?? ''))
    contentType = 'text/plain; charset=utf-8'
  }
  if (contentType && !headers.has('content-type')) headers.set('content-type', contentType)
  if (body && body.length > limit) throw new Error('Request exceeds 5 MiB.')
  if (body) headers.set('content-length', String(body.length))
  for (const v of config.variables) if (v.secret && used.has(v.name)) secrets.push(v.value)
  return { url, headers: Object.fromEntries(headers.entries()), body, secrets }
}

export function publicAddress(address: string) {
  const ip = ipaddr.process(address)
  return ip.range() === 'unicast' && (ip.kind() === 'ipv4' || ip.match(ipaddr.parse('2000::'), 3))
}

// Resolve once, connect to the approved address and keep the original Host and TLS name.
// Node's request API does not follow redirects or forward credentials to a second host.
async function send(
  req: Awaited<ReturnType<typeof buildRequest>>,
  method: string,
  publicOnly: boolean,
  signal: AbortSignal,
) {
  const { url, headers, body } = req
  const host = url.hostname.replace(/^\[|\]$/g, '')
  signal.throwIfAborted()
  const addresses = await Promise.race([
    lookup(host, { all: true, order: 'ipv4first' }),
    new Promise<never>((_, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
    ),
  ])
  if (publicOnly && !addresses.every((a) => publicAddress(a.address)))
    throw new Error('Hosted HTTP sources require a public destination.')
  signal.throwIfAborted()
  const request = url.protocol === 'https:' ? https : http
  return new Promise<IncomingMessage>((resolve, reject) => {
    const call = request(
      {
        hostname: addresses[0].address,
        port: url.port || undefined,
        agent: false,
        servername: isIP(host) ? undefined : host,
        headers: { ...headers, host: url.host, 'accept-encoding': 'identity' },
        method,
        path: url.pathname + url.search,
        signal,
      },
      resolve,
    )
    call.on('error', reject)
    call.on('upgrade', (_, socket) => {
      socket.destroy()
      reject(new Error('Upgrade unsupported.'))
    })
    call.end(body)
  })
}

export async function executeHttp(
  config: HttpConfig,
  ep: Endpoint,
  inputs: Record<string, unknown>,
  publicOnly: boolean,
  abort: AbortSignal,
  rowLimit: number,
): Promise<HttpResponse> {
  const start = Date.now()
  const signal = AbortSignal.any([abort, AbortSignal.timeout(config.timeoutMs)])
  const req = await buildRequest(config, ep, inputs)
  let response: IncomingMessage
  const chunks: Buffer[] = []
  let size = 0
  try {
    response = await send(req, ep.method, publicOnly, signal)
    for await (const chunk of response) {
      size += chunk.length
      if (size > limit) throw new Error('Response exceeds 5 MiB.')
      chunks.push(chunk)
    }
  } catch (e) {
    if (size > limit) throw new Error('Response exceeds 5 MiB.')
    if (signal.aborted)
      throw new Error(abort.aborted ? 'HTTP request cancelled.' : 'HTTP request timed out.')
    if (e instanceof Error && e.message.startsWith('Hosted HTTP')) throw e
    throw new Error('HTTP connection failed. Check the URL, DNS and TLS settings.')
  }
  const status = response.statusCode!
  const secrets = [
    ...new Set(
      req.secrets.flatMap((v) => [
        v,
        encodeURIComponent(v),
        new URLSearchParams({ v }).toString().slice(2),
      ]),
    ),
  ]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
  const mask = (s: string) => secrets.reduce((str, key) => str.replaceAll(key, '•'), s)
  const headers = Object.fromEntries(
    Object.entries(response.headers)
      .filter(([k]) => !['set-cookie', 'authorization', 'proxy-authorization'].includes(k))
      .map(([k, v]) => [k, mask(String(v))]),
  )
  const text = Buffer.concat(chunks).toString('utf8')
  let body: unknown = text ? mask(text) : null
  let error = status < 200 || status >= 300 ? 'HTTP ' + status : undefined
  if (text && (/json/i.test(headers['content-type']) || /^\s*[[{]/.test(text))) {
    try {
      body = JSON.parse(text, (_, v) => {
        if (!secrets.length) return v
        if (typeof v === 'string') return mask(v)
        if (!v || typeof v !== 'object' || Array.isArray(v)) return v
        return Object.fromEntries(Object.entries(v).map(([k, value]) => [mask(k), value]))
      })
    } catch {
      if (/json/i.test(headers['content-type'])) error ??= 'Invalid JSON response.'
    }
  }
  let value = body
  if (!error && ep.responsePath) {
    for (const part of ep.responsePath.split('.')) {
      if (!value || typeof value !== 'object' || !Object.hasOwn(value, part)) {
        error = 'Response path not found: ' + ep.responsePath
        break
      }
      value = (value as Record<string, unknown>)[part]
    }
  }
  const items = error || value === null ? [] : Array.isArray(value) ? value : [value]
  const rows = items
    .slice(0, rowLimit)
    .map((v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : { value: v }))
  return { status, headers, body, rows, total: items.length, durationMs: Date.now() - start, error }
}
