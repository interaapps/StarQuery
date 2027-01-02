import {
  kinds,
  isLocal,
  sourceMatches,
  jsonBody,
  textBody,
  canRepeat,
  operators,
  blocks,
} from './flow-blocks.mts'
import { checkEndpoint, type HttpConfig } from './http.mts'
import { z } from 'zod'
import { parseSql, type Bindings, type BindValue } from './sql.mts'

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
const input = z
  .string()
  .regex(/^[A-Za-z_]\w{0,99}$/)
  .refine((n) => !['__proto__', 'constructor', 'prototype'].includes(n))
const name = z.string().trim().min(1).max(120)
const binding = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('input'), name: input }),
  z.strictObject({ type: z.literal('constant'), value: z.string().max(4096) }),
  z.strictObject({ type: z.literal('step'), step: id, field: z.string().min(1).max(512) }),
])
const position = z.object({ x: z.number(), y: z.number() })
export const tests = {
  rows: 'Has rows',
  empty: 'Has no rows',
  equals: 'Equals',
  not: 'Does not equal',
  contains: 'Contains',
  greater: 'Greater than',
  less: 'Less than',
} as const
const step = z.strictObject({
  id,
  name,
  source: id.or(z.literal('')),
  kind: z.enum(kinds),
  ttlSeconds: z.number().int().positive().max(2147483647).optional(),
  payload: z.string().max(65536).optional(),
  op: z.enum(operators).optional(),
  query: z.string().max(65536),
  bindings: z.record(input, binding),
  position: position.optional(),
  from: z.strictObject({ step: id, port: z.enum(['next', 'yes', 'no']) }).optional(),
  predicate: z
    .strictObject({
      test: z.enum(['rows', 'empty', 'equals', 'not', 'contains', 'greater', 'less']),
      field: z.string().max(512),
      value: z.string().max(4096),
    })
    .optional(),
  each: id.optional(),
})
export const maxSteps = 20
export const batchLimit = 100
export const workflow = z.strictObject({
  name,
  description: z.string().max(2000),
  trigger: position.optional(),
  steps: z.array(step).min(1).max(maxSteps),
})
export type Workflow = z.infer<typeof workflow>
export type Step = Workflow['steps'][number]
export type Binding = z.infer<typeof binding>
export type Entry = { id: string; revision: string; definition: Workflow }
export type Summary = {
  id: string
  revision: string
  name: string
  description: string
  count: number
  inputs: string[]
}

// Column overrides on interface buttons. An empty field prompts at run time.
export const workflowInputs = z.record(
  input,
  z.union([z.string().max(4096), z.number(), z.boolean(), z.null()]),
)
export const columnMap = z.record(input, z.string().max(512))
export const rowAction = z.strictObject({
  id,
  label: name,
  style: z.enum(['default', 'primary', 'danger']),
  kind: z.enum(['sql', 'workflow', 'http']),
  endpointId: id.optional(),
  source: z.string().optional(),
  sql: z.string().max(65536).optional(),
  workflowId: z.string().optional(),
  columns: columnMap.optional(),
  confirm: z.string().max(1024).optional(),
})
export type RowAction = z.infer<typeof rowAction>
export type Output = { rows: Record<string, unknown>[]; truncated?: boolean; affected?: number }
export type Plan = { workflow: Workflow; inputs: string[]; parameters: Map<string, string[]> }
export function parameterNames(query: string, dialect: string) {
  return [...new Set(parseSql(query, dialect).flatMap((s) => s.names))]
}
export function bindingFor(step: Step, name: string, previous: Step[] = []): Binding {
  const variable = previous.find((s) => s.kind === 'variable' && s.query === name)
  return Object.prototype.hasOwnProperty.call(step.bindings, name)
    ? step.bindings[name]
    : variable
      ? { type: 'step', step: variable.id, field: name }
      : { type: 'input', name }
}

export function arrangeFlow(doc: Workflow) {
  let row = 0
  function layout(id: string, depth: number): number {
    const children = doc.steps.filter((s) => s.from?.step === id)
    const ys = children.map((c) => layout(c.id, depth + 1))
    const y = ys.length ? (ys[0] + ys[ys.length - 1]) / 2 : row++ * 150
    const p = { x: depth * 290, y }
    if (id === 'start') doc.trigger = p
    else doc.steps.find((s) => s.id === id)!.position = p
    return y
  }
  layout('start', 0)
  for (const s of doc.steps.filter((s) => !s.from)) layout(s.id, 0)
}
export function upstream(steps: Step[], s: Step) {
  const ancestors: Step[] = []
  let id = s.from?.step
  while (id && id !== 'start') {
    const parent = steps.find((x) => x.id === id)
    if (!parent) break
    if (ancestors.includes(parent) || s.id === parent.id)
      throw new Error('Circular connections are not supported.')
    ancestors.unshift(parent)
    id = parent.from?.step
  }
  return ancestors
}
// Each block has one incoming wire. Fan out in document order and exhaust
// each path before moving to its sibling. Canvas coordinates do not affect runs.
export function executionOrder(steps: Step[]) {
  const ids = new Set(['start'])
  for (const s of steps) {
    if (ids.has(s.id)) throw new Error('Each block needs a unique identifier.')
    ids.add(s.id)
    const parent = steps.find((t) => t.id === s.from?.step)
    if (!s.from || (!parent && s.from.step !== 'start'))
      throw new Error('Connect “' + s.name + '” to the flow.')
    if ((parent?.kind === 'branch') !== (s.from.port !== 'next'))
      throw new Error('Invalid output for ' + s.name + '.')
    upstream(steps, s)
  }
  function visit(id: string): Step[] {
    return steps.filter((s) => s.from?.step === id).flatMap((s) => [s, ...visit(s.id)])
  }
  return visit('start')
}

export function matches(s: Step, result: Output, params: Bindings = {}) {
  const p = { ...s.predicate!, value: String(renderValue(s.predicate!.value, params)) }
  if (p.test === 'rows') return result.rows.length > 0
  if (p.test === 'empty') return !result.rows.length
  const value = scalar(result.rows[0], p.field)
  if (p.test === 'equals') return String(value) === p.value
  if (p.test === 'not') return String(value) !== p.value
  if (p.test === 'contains') return String(value).includes(p.value)
  if (
    value === null ||
    !String(value).trim() ||
    !p.value.trim() ||
    !Number.isFinite(Number(value)) ||
    !Number.isFinite(Number(p.value))
  )
    throw new Error('Expected numbers for ' + s.name + '.')
  return p.test === 'greater' ? Number(value) > Number(p.value) : Number(value) < Number(p.value)
}

// Compile before running anything. References are stable across renames and reordering.
export function compileFlow(definition: Workflow, dialect: (step: Step) => string): Plan {
  const result = workflow.safeParse(definition)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new Error('Check ' + issue.path.join('.') + ' — ' + issue.message)
  }
  const flow = result.data
  const inputs = new Set<string>()
  const parameters = new Map<string, string[]>()
  flow.steps = executionOrder(flow.steps)
  for (const s of flow.steps) {
    const path = upstream(flow.steps, s)
    if (
      (isLocal(s.kind) ? !!s.source : !s.source) ||
      (!['branch', 'filter'].includes(s.kind) && s.predicate)
    )
      throw new Error('Check the datasource and settings for ' + s.name + '.')
    const type = isLocal(s.kind) ? '' : dialect(s)
    if (!isLocal(s.kind) && !sourceMatches(s.kind, type))
      throw new Error('Wrong datasource for ' + s.name + '.')
    checkBlock(s, path)
    const requirePrevious = (ref: string) => {
      if (!path.some((s) => s.id === ref))
        throw new Error(s.name + ' can only bind values from connected upstream blocks.')
    }
    if (s.kind === 'branch') {
      const p = s.predicate
      if (!p || s.source || s.query) throw new Error('Check the condition on ' + s.name + '.')
      if (p.test !== 'empty' && p.test !== 'rows') {
        if (!p.field.trim()) throw new Error('Choose a field on ' + s.name + '.')
        if (!path.length) {
          if (!input.safeParse(p.field).success) throw new Error('Choose a valid input name.')
          inputs.add(p.field)
        }
      } else if (!path.length) throw new Error('Connect a data block before checking for rows.')
    }
    if (s.each) requirePrevious(s.each)
    if (s.each && !canRepeat(s.kind)) throw new Error('This block cannot repeat.')
    if (s.kind === 'table' && (!s.query.trim() || ['.', '..'].includes(s.query)))
      throw new Error('Choose a table for ' + s.name + '.')
    if (s.kind === 'sql' && !parseSql(s.query, type).length)
      throw new Error('Enter SQL for ' + s.name + '.')
    const names = blockParameters(s, type)
    if (Object.keys(s.bindings).some((n) => !names.includes(n)))
      throw new Error(s.name + ' has a binding for a missing parameter.')
    let usesEach = false
    for (const name of names) {
      if (!input.safeParse(name).success) throw new Error('Rename parameter :' + name + '.')
      const b = bindingFor(s, name, path)
      if (b.type === 'input') inputs.add(b.name)
      if (b.type === 'step') {
        requirePrevious(b.step)
        if (b.step === s.each) usesEach = true
      }
    }
    if (s.each && !usesEach)
      throw new Error('Bind at least one parameter in ' + s.name + ' to the repeated rows.')
    parameters.set(s.id, names)
  }
  return { workflow: flow, inputs: [...inputs], parameters }
}
function scalar(row: Record<string, unknown> | undefined, field: string): BindValue {
  if (!row || !Object.prototype.hasOwnProperty.call(row, field))
    throw new Error('Missing value for “' + field + '”.')
  const value = row[field]
  if (value === null) return null
  if (
    typeof value === 'boolean' ||
    typeof value === 'string' ||
    (typeof value === 'number' && Number.isFinite(value))
  )
    return value
  throw new Error('“' + field + '” must be text, a number, a boolean or null.')
}
export function rowBindings(
  inputs: string[],
  row?: Record<string, unknown>,
  columns: Record<string, string> = {},
): Bindings {
  const values: Bindings = Object.create(null)
  for (const name of inputs) {
    const field = Object.prototype.hasOwnProperty.call(columns, name)
      ? columns[name]
      : row && Object.prototype.hasOwnProperty.call(row, name)
        ? name
        : ''
    if (field) values[name] = scalar(row, field)
  }
  return values
}
export type Progress = {
  step: Step
  state: 'running' | 'done' | 'skipped'
  done: number
  count: number
  output?: Output
  port?: 'yes' | 'no'
}
export async function executeFlow(
  plan: Plan,
  inputs: Bindings,
  run: (step: Step, params: Bindings) => Promise<Output>,
  progress: (p: Progress) => void,
  signal: AbortSignal,
) {
  for (const name of plan.inputs) scalar(inputs, name)
  const outputs = new Map<string, Output>()
  const routes = new Map<string, string>([['start', 'next']])
  for (const s of plan.workflow.steps) {
    signal.throwIfAborted()
    const link = s.from!
    if (routes.get(link.step) !== link.port) {
      progress({ step: s, state: 'skipped', done: 0, count: 0 })
      continue
    }
    progress({ step: s, state: 'running', done: 0, count: 1 })
    const path = upstream(plan.workflow.steps, s)
    const batch = s.each ? outputs.get(s.each) : undefined
    if (s.each && !batch) throw new Error('The previous step was skipped.')
    if (batch?.truncated || (batch && batch.rows.length > batchLimit))
      throw new Error(
        'Limit the source to ' + batchLimit + ' rows before repeating. No partial batches are run.',
      )
    const count = batch ? batch.rows.length : 1
    if (!count) {
      progress({ step: s, state: 'skipped', done: 0, count })
      continue
    }
    routes.set(s.id, 'next')
    // Resolve all parameters for this batch before its first write.
    const calls = Array.from({ length: count }, (_, i) =>
      Object.fromEntries(
        plan.parameters.get(s.id)!.map((n) => {
          const b = bindingFor(s, n, path)
          const value =
            b.type === 'constant'
              ? b.value
              : b.type === 'input'
                ? scalar(inputs, b.name)
                : scalar(outputs.get(b.step)?.rows[b.step === s.each ? i : 0], b.field)
          return [n, value]
        }),
      ),
    )
    if (isLocal(s.kind)) {
      const incoming = link.step === 'start' ? { rows: [inputs] } : outputs.get(link.step)!
      const port = s.kind === 'branch' ? (matches(s, incoming, calls[0]) ? 'yes' : 'no') : undefined
      const output = port ? incoming : transform(s, incoming, calls[0])
      outputs.set(s.id, output)
      routes.set(s.id, port ?? 'next')
      progress({
        step: s,
        state: 'done',
        done: 1,
        count: 1,
        port,
        output: port ? undefined : output,
      })
      continue
    }
    const output: Output = { rows: [] }
    for (const [i, params] of calls.entries()) {
      signal.throwIfAborted()
      progress({ step: s, state: 'running', done: i, count })
      const result = await run(s, params)
      if (result.truncated || output.rows.length + result.rows.length > batchLimit)
        output.truncated = true
      output.rows.push(...result.rows.slice(0, batchLimit - output.rows.length))
      if (result.affected != null) output.affected = (output.affected ?? 0) + result.affected
    }
    outputs.set(s.id, output)
    progress({ step: s, state: 'done', done: count, count, output })
  }
  return outputs
}

const token = /\{\{([A-Za-z_]\w*)\}\}/g
export function blockParameters(s: Step, dialect: string) {
  if (s.kind === 'sql') return parameterNames(s.query, dialect)
  const templates = [
    s.predicate?.value,
    s.payload,
    isLocal(s.kind) || s.kind === 'table' ? undefined : s.query,
  ]
  return [...new Set(templates.flatMap((t) => Array.from((t ?? '').matchAll(token), (m) => m[1])))]
}
export function renderValue(template: string, params: Bindings): BindValue {
  const match = template.match(/^\{\{([A-Za-z_]\w*)\}\}$/)
  if (match) return scalar(params, match[1])
  return template.replace(token, (_, key) => String(scalar(params, key)))
}
export function renderBody(s: Step, params?: Bindings): Record<string, unknown> {
  // Parse structure before substituting scalar tokens. Parameters cannot introduce keys or operators.
  function visit(value: unknown, depth: number): unknown {
    if (depth > 32) throw new Error('JSON nesting is too deep.')
    if (typeof value === 'string') return params ? renderValue(value, params) : value
    if (Array.isArray(value)) return value.map((v) => visit(v, depth + 1))
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => {
          if (k.includes('{{') || ['__proto__', 'prototype', 'constructor'].includes(k))
            throw new Error('Use fixed JSON field names.')
          return [k, visit(v, depth + 1)]
        }),
      )
    return value
  }
  let body
  try {
    body = JSON.parse(s.payload ?? '{}')
  } catch {
    throw new Error('Enter a JSON object in ' + s.name + '. Put {{parameters}} inside strings.')
  }
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new Error('Expected a JSON object in ' + s.name + '.')
  return visit(body, 0) as Record<string, unknown>
}
export function checkHttpStep(s: Step, config: Record<string, unknown>) {
  if (s.kind !== 'httpRead' && s.kind !== 'httpWrite') return
  checkEndpoint(config as HttpConfig, s.query, s.kind === 'httpWrite', renderBody(s))
}

function checkBlock(s: Step, path: Step[]) {
  const k = s.kind
  const fail = () => {
    throw new Error('Check the settings for ' + s.name + '.')
  }
  if (blocks[k][2] === 'HTTP' && !id.safeParse(s.query).success)
    throw new Error('Choose a fixed HTTP endpoint for ' + s.name + '.')
  if (jsonBody(k)) renderBody(s)
  else if (!textBody(k) && s.payload !== undefined) fail()
  if (s.op !== undefined && k !== 'sort' && k !== 'aggregate') fail()
  if (k === 'variable') {
    if (
      !input.safeParse(s.query).success ||
      path.some((t) => t.kind === 'variable' && t.query === s.query)
    )
      throw new Error('Choose a unique variable name such as order_id.')
    if (s.payload === undefined) fail()
  }
  if (blocks[k][2] === 'Transform') {
    if (!path.length) throw new Error('Connect a data block before ' + s.name + '.')
    if (
      k === 'filter' &&
      (!s.predicate || ['rows', 'empty'].includes(s.predicate.test) || !s.predicate.field.trim())
    )
      fail()
    if (
      k === 'limit' &&
      (!Number.isInteger(Number(s.query)) || Number(s.query) < 1 || Number(s.query) > batchLimit)
    )
      fail()
    if (k === 'sort' && !['asc', 'desc'].includes(s.op ?? '')) fail()
    if (k === 'aggregate' && !['count', 'sum', 'avg', 'min', 'max'].includes(s.op ?? '')) fail()
    if (!s.query.trim() && k !== 'filter' && !(k === 'aggregate' && s.op === 'count')) fail()
  }
  if (!isLocal(k) && !s.query.trim() && !['resource', 'objectList'].includes(k)) fail()
  if (['redisSet', 'objectPut'].includes(k) && !s.payload) fail()
  if (blocks[k][2] === 'MongoDB' && !/^[^/]+\/[^/]+$/.test(s.query))
    throw new Error('Use database/collection for ' + s.name + '.')
}
function transform(s: Step, incoming: Output, values: Bindings): Output {
  const { rows, truncated } = incoming
  const field = s.query.trim()
  if (s.kind === 'variable') return { rows: [{ [field]: renderValue(s.payload ?? '', values) }] }
  if (truncated) throw new Error('Narrow the source to 100 rows before transforming it.')
  const fields = field.split(',').map((f) => f.trim())
  switch (s.kind) {
    case 'filter':
      return { rows: rows.filter((row) => matches(s, { rows: [row] }, values)) }
    case 'limit':
      return { rows: rows.slice(0, Number(field)) }
    case 'sort':
      return {
        rows: [...rows].sort((a, b) => {
          const left = scalar(a, field),
            right = scalar(b, field)
          const order =
            typeof left === 'number' && typeof right === 'number'
              ? left - right
              : String(left).localeCompare(String(right), undefined, { numeric: true })
          return order * (s.op === 'desc' ? -1 : 1)
        }),
      }
    case 'select':
      return { rows: rows.map((row) => Object.fromEntries(fields.map((f) => [f, scalar(row, f)]))) }
    case 'distinct': {
      const seen = new Set<string>()
      return {
        rows: rows.filter((row) => {
          const key = JSON.stringify(fields.map((f) => scalar(row, f)))
          if (seen.has(key)) return false
          seen.add(key)
          return true
        }),
      }
    }
    case 'aggregate': {
      if (s.op === 'count') return { rows: [{ value: rows.length }] }
      const numbers = rows
        .map((row) => scalar(row, field))
        .filter((n) => n !== null)
        .map((n) => {
          if (!String(n).trim() || !Number.isFinite(Number(n)))
            throw new Error('Expected numbers in ' + field + '.')
          return Number(n)
        })
      const sum = numbers.reduce((a, b) => a + b, 0)
      return {
        rows: [
          {
            value: !numbers.length
              ? null
              : s.op === 'sum'
                ? sum
                : s.op === 'avg'
                  ? sum / numbers.length
                  : s.op === 'min'
                    ? Math.min(...numbers)
                    : Math.max(...numbers),
          },
        ],
      }
    }
    default:
      throw new Error('Unsupported transform.')
  }
}
