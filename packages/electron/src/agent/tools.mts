import { z } from 'zod'
import { buildPlot, chartSpec } from '../../../types/chart.mts'
import { workflow, workflowInputs, columnMap } from '../../../types/workflows.mts'
import { interfaceChanges } from '../../../types/interfaces.mts'
import { maxContextBytes, maxPrompt, maxRows } from '../../../types/agent.mts'
import type { AgentOutput, AgentTurn, WorkspaceRequest } from '../../../types/agent.mts'

const string = { type: 'string' }
function tool(
  name: string,
  description: string,
  properties: Record<string, object | boolean> = {},
  optional: string[] = [],
) {
  return {
    name,
    description,
    inputSchema: {
      type: 'object',
      properties,
      required: Object.keys(properties).filter((key) => !optional.includes(key)),
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: ![
        'request_starquery_api',
        'request_redis',
        'set_column_relation',
        'request_sql',
        'request_http',
        'create_interface',
        'update_interface',
        'create_workflow',
        'update_workflow',
        'run_workflow',
        'link_workflow',
      ].includes(name),
      openWorldHint: name === 'request_http' || name === 'run_workflow',
    },
  }
}

const chartInput = chartSpec.extend({
  dataset: z
    .string()
    .describe(
      'Use selection or a result handle returned by a row tool in this turn. Defaults to the latest result or attached selection.',
    )
    .optional(),
})
const chartSchema = z.toJSONSchema(chartInput, { target: 'draft-7', io: 'input' })
const changes = z.toJSONSchema(interfaceChanges, { target: 'draft-7', io: 'input' })
delete changes.$schema
const layoutHelp =
  'Use unique page and widget IDs across the layout. New pages need name, new widgets need kind. Source is a sourceId. Record actions default to off. Use field and category for measures and groupings. Width spans 1–12 columns. Use source and table on a table widget. For HTTP data set mode=resource, table=read endpoint ID, httpVariables=scalar inputs and optionally link a filter or selection with to=variable. HTTP button actions use action=http, mode=resource and table=endpoint ID. For HTTP rowActions use kind=http, source, endpointId and columns mapping variable names to row fields. Link charts (bar/line/pie/doughnut) and stats (count/sum/average/min/max/unique/first) to its ID without source for its filtered, loaded rows (default 100). A table can link to a filter (search/date/number/select) with to=column. For workflows use action="workflow" and workflowId on button widgets, optionally link a table/gallery and set workflowColumns. For tables or galleries use rowActions:[{id,label,style:"default",kind:"workflow",workflowId,columns:{}}]. Preserve existing actions or use link_workflow. In suggest mode StarQuery asks for approval. In full mode the draft is saved directly. Never publishes.'
function schema(value: z.ZodType) {
  const json = z.toJSONSchema(value, { target: 'draft-7', io: 'input' })
  delete json.$schema
  return json
}
const definition = schema(workflow)
const flowHelp =
  'Use 1–20 blocks with unique short IDs other than start. Each requires id, name, kind, source (sourceId), query, bindings (default {}), from:{step:"start" or parent ID, port:"next" or branch "yes"/"no"}. Positions auto-arrange. sql uses :param, by default a workflow input of the same name. To bind a prior column use bindings:{param:{type:"step",step:"upstreamId",field:"column"}}. Use each=that ID for up to 100 rows, otherwise first row. table query is a table name, resource query a path. branch uses empty source and query, predicate:{test:"rows",field:"",value:""} or a comparison on the prior first row. Local blocks use source="". variable: query=variable name, payload=text or "{{param}}" (accepts bindings). Later :name in SQL or {{name}} in text, paths or quoted JSON values automatically references an upstream variable. filter uses predicate, sort uses query=field and op asc/desc, select or distinct uses comma-separated query fields, limit uses a number string, aggregate uses query=field and op count/sum/avg/min/max returning value. mongoFind/mongoInsert query=database/collection, elasticSearch/elasticIndex query=index, convexQuery/convexMutation/convexAction query=function path. For HTTP use httpRead (GET/HEAD/OPTIONS) or httpWrite (POST/PUT/PATCH/DELETE), query=fixed endpoint ID from list_resources. Supply payload as a JSON object encoded as a string for these, mapping HTTP input names to values. redisGet/redisSet query=key, objectList/objectVersions/objectPut query=path, redisSet/objectPut use text payload. redisSet optionally accepts a positive integer ttlSeconds (atomic SET EX). Include description, even if empty. Saving never executes.'
const workspaceTools = [
  tool(
    'read_workflow',
    'Read a saved workflow graph by workflowId from list_workspace. Read before editing or running in this turn.',
    { workflowId: string },
  ),
  tool('create_workflow', 'Save a reusable workflow in this project. ' + flowHelp, { definition }),
  tool(
    'update_workflow',
    'Replace the complete definition of a previously read workflow. Preserve unrelated blocks, IDs and connections. Linked buttons use the latest version. ' +
      flowHelp,
    { workflowId: string, definition },
  ),
  tool(
    'run_workflow',
    'Execute a workflow read or saved this turn once. Supply all named scalar inputs. Can write across sources. Never retry a declined, failed or uncertain run.',
    { workflowId: string, inputs: schema(workflowInputs) },
    ['inputs'],
  ),
  tool(
    'link_workflow',
    'Read the interface first. Link a saved workflow to a button in its draft. Omit widgetId to add a standalone button. Use an existing button ID to change it, or a table/gallery ID to append a row/card button. Supply an existing actionId only to replace that row action. For standalone buttons link optionally names a same-page table/gallery for the selection. columns maps workflow inputs to row column names (empty string prompts). Matching names map automatically. Does not publish or execute.',
    {
      interfaceId: string,
      pageId: string,
      workflowId: string,
      widgetId: string,
      label: string,
      actionId: string,
      link: string,
      columns: schema(columnMap),
    },
    ['widgetId', 'label', 'actionId', 'link', 'columns'],
  ),
  tool(
    'read_interface',
    'Read a native dashboard layout including open edits, selected page and widget. Defaults are omitted. Use interfaceId from list_workspace. Optionally select one page by pageId.',
    { interfaceId: string, pageId: string },
    ['pageId'],
  ),
  tool(
    'create_interface',
    'Create a new StarQuery interface draft with changes.name and changes.pages. ' + layoutHelp,
    { changes },
  ),
  tool(
    'update_interface',
    'Read this interface first in the current turn. Apply a single draft update. Match pages and widgets by id, include only changed properties. Omitted items stay unchanged. Delete only via removePages or removeWidgets. ' +
      layoutHelp,
    { interfaceId: string, changes },
  ),
  tool(
    'read_result',
    'Inspect a bounded sample of an already loaded SQL result page. Use tabId and the result number string from list_workspace. Does not execute SQL.',
    { tabId: string, result: string },
  ),
  tool(
    'list_workspace',
    'Discover all readable datasources, capabilities, open tabs, workflows and interfaces in the active project.',
  ),
  tool('list_tables', 'Search tables by name in a SQL source. Use an empty search for all.', {
    sourceId: string,
    search: string,
  }),
  tool('get_table_schema', 'Read live column names, data types and primary keys.', {
    sourceId: string,
    table: string,
  }),
  tool('sample_rows', 'Inspect a limited sample of rows. Use its dataset handle in render_chart.', {
    sourceId: string,
    table: string,
  }),
  tool('list_saved_sql', 'List saved scripts and virtual views.', { sourceId: string }),
  tool('read_saved_sql', 'Read the SQL of a saved script or virtual view.', {
    sourceId: string,
    entryId: string,
  }),
  tool('read_editor', 'Read an open SQL editor including unsaved edits by tab ID.', {
    tabId: string,
  }),
  tool(
    'list_resources',
    'Browse non-SQL resources by path. Pass an empty path for the root. For HTTP use path to search endpoints by name or ID, then supply the exact ID for details.',
    {
      sourceId: string,
      path: string,
    },
  ),
  tool(
    'list_api',
    'Discover StarQuery API methods, relative path templates and payload formats allowed for this datasource. Use before request_starquery_api.',
    { sourceId: string },
  ),
  tool(
    'request_starquery_api',
    'Call one StarQuery datasource API operation from list_api. Copy method and path template exactly. Pass the table name or saved SQL ID as id for :table or :entry. body is a JSON object encoded as a string, GET uses it as query params. No URLs, headers, credentials, admin or auth. Use request_sql for raw SQL and request_http for configured external HTTP endpoints. Suggest requires one approval per call. Never retry failed, declined or uncertain writes.',
    {
      sourceId: string,
      method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE'] },
      path: string,
      id: string,
      body: string,
    },
    ['id', 'body'],
  ),
  tool(
    'request_redis',
    'Execute one Redis data command. For a key with TTL use SET key "value" EX seconds (or PX milliseconds). EXPIRE updates an existing key. Read TTL with TTL key. Suggest requests approval. Never retry a declined or uncertain change.',
    { sourceId: string, command: string },
  ),
  tool(
    'read_column_relations',
    'List this device’s local Manage columns links for a table. Resource grids use their browser table name, e.g. keys for Redis.',
    { sourceId: string, table: string },
  ),
  tool(
    'set_column_relation',
    'Configure a local link used by Manage columns, Entity Explorer and Follow ID. Read links first. Provide sourceId, table, column, action and body as a JSON string with target sourceId, target (table, database/collection, index, endpoint ID, Redis key or bucket/key template using {{value}}), field (SQL column, lookup field or HTTP variable), optional objectId boolean and valuePath. Example body {"sourceId":"redisId","target":"user:{{value}}"}. Use index (zero-based string) to replace or remove one existing link. Omit body for remove. No database changes.',
    {
      sourceId: string,
      table: string,
      column: string,
      action: { type: 'string', enum: ['add', 'replace', 'remove'] },
      index: string,
      body: string,
    },
    ['index', 'body'],
  ),
  tool(
    'request_http',
    'Send a single request to a configured HTTP endpoint from list_resources. Supply named scalar inputs only, JSON fields as encoded strings. Never supply credentials or URLs. In suggest mode use only when explicitly asked. Never retry a declined, failed or uncertain request.',
    { sourceId: string, endpointId: string, inputs: schema(workflowInputs) },
    ['inputs'],
  ),
  tool(
    'request_sql',
    'Execute SQL on a writable source. In suggest mode use only for explicit execution requests and wait for approval. In full mode execution is automatic. Never retry a declined, failed or uncertain change.',
    { sourceId: string, sql: string },
  ),
]

export const tools = [
  ...workspaceTools,
  tool('list_context', 'List the SQL dialect and attachments explicitly shared for this turn.'),
  tool('describe_table', 'Read an attached schema by its exact table name.', { table: string }),
  tool('inspect_selection', 'Read only the attached cells, in their original order.'),
  tool('read_sql', 'Read the SQL snippet attached by the user.'),
  tool(
    'propose_query',
    'Display an editable SQL draft in chat. Never executes it.',
    {
      sql: string,
      sourceId: string,
    },
    ['sourceId'],
  ),
  tool(
    'render_chart',
    'Create an editable chart from exact columns of a dataset in this turn. For counts set aggregate=count. Use aggregate=sum or avg with optional splitBy, date bucket or extra series. For histogram use numeric x alone. Scatter uses numeric x and y. Sort value_desc and set limit for top N. Aggregates cover only the returned rows. Never supply invented rows.',
    chartSchema.properties!,
    Object.keys(chartSchema.properties!).filter((key) => !chartSchema.required?.includes(key)),
  ),
]

function validText(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= limit
}

const reference = z.strictObject({
  mention: z.string().min(2).max(2048).startsWith('@'),
  kind: z.enum([
    'database',
    'table',
    'interface',
    'workflow',
    'editor',
    'result',
    'script',
    'view',
  ]),
  sourceId: z.string().optional(),
  table: z.string().optional(),
  interfaceId: z.string().optional(),
  workflowId: z.string().optional(),
  tabId: z.string().optional(),
  result: z.string().optional(),
  entryId: z.string().optional(),
})
export function validateTurn(turn: AgentTurn) {
  if (
    !validText(turn?.id, 100) ||
    !validText(turn.prompt, maxPrompt) ||
    (turn.history !== undefined && !validText(turn.history, 32000)) ||
    (turn.instructions !== undefined && !validText(turn.instructions, 4000)) ||
    (turn.effort !== undefined && !validText(turn.effort, 80)) ||
    (turn.model !== undefined && !validText(turn.model, 128))
  )
    throw new Error('Invalid message or model.')
  const context = turn.context
  if (
    !Array.isArray(context?.attachments) ||
    (context.mode !== undefined &&
      context.mode !== 'suggest' &&
      !(context.mode === 'full' && context.workspace === true)) ||
    (context.workspace !== undefined && typeof context.workspace !== 'boolean') ||
    (context.focus !== undefined && !validText(context.focus, 256)) ||
    context.attachments.length > 10 ||
    (context.dialect !== undefined &&
      (typeof context.dialect !== 'string' || !/^[a-z0-9_-]{1,48}$/i.test(context.dialect))) ||
    Buffer.byteLength(JSON.stringify(context)) > maxContextBytes
  )
    throw new Error('Use a smaller attachment (64 KiB maximum).')
  if (
    context.references !== undefined &&
    (!context.workspace ||
      !z.array(reference).safeParse(context.references).success ||
      context.references.some((ref) => !turn.prompt.includes(ref.mention)))
  )
    throw new Error('Invalid workspace reference.')
  const seen = new Set<string>()
  for (const a of context.attachments) {
    const key = a.kind === 'schema' ? 'schema:' + a.table : a.kind
    if (seen.has(key)) throw new Error('Duplicate attachment.')
    seen.add(key)
    if (a.kind === 'sql' && validText(a.text, maxContextBytes)) continue
    if (
      a.kind === 'schema' &&
      validText(a.table, 512) &&
      Array.isArray(a.columns) &&
      a.columns.every(
        (c) =>
          validText(c.name, 512) && typeof c.type === 'string' && typeof c.primaryKey === 'boolean',
      )
    )
      continue
    if (
      a.kind === 'selection' &&
      Array.isArray(a.columns) &&
      a.columns.length &&
      a.columns.length <= 100 &&
      new Set(a.columns).size === a.columns.length &&
      a.columns.every((c) => validText(c, 512)) &&
      Array.isArray(a.rows) &&
      a.rows.length &&
      a.rows.length <= maxRows &&
      a.rows.every(
        (row) =>
          row &&
          typeof row === 'object' &&
          !Array.isArray(row) &&
          Object.keys(row).every((k) => a.columns.includes(k)),
      )
    )
      continue
    throw new Error('Invalid attachment.')
  }
}

// A turn-local hint keeps older dashboard requests from steering a new chart.
export function artifactHint(prompt: string) {
  const wantsChart =
    /\b(?:graphs?|graphen|plots?|chart|charts|grafik|schaubild|\w*diagramm)\b/i.test(prompt)
  const dashboard = /\b(?:dashboard|interface)s?\b/i.test(prompt)
  const noDashboard = /\b(?:kein(?:e|en)?|ohne|no|without|not a) (?:dashboard|interface)\b/i.test(
    prompt,
  )
  if (dashboard && !noDashboard)
    return 'Native Interface draft: create_interface or read_interface + update_interface. A chart or Mermaid alone does not create it.'
  if (/\bmermaid\b/i.test(prompt)) return 'Mermaid for a structural diagram in chat.'
  if (wantsChart)
    return 'Standalone data plot: use render_chart with an actual dataset in chat. Do not save an Interface.'
}

export function createTools(
  turn: AgentTurn,
  emit: (output: AgentOutput) => void,
  workspace?: (
    name: string,
    args: Record<string, string>,
    changes?: WorkspaceRequest['changes'],
    workflow?: WorkspaceRequest['workflow'],
  ) => Promise<unknown>,
) {
  validateTurn(turn)
  const { dialect, attachments } = turn.context
  const cells = attachments.find((a) => a.kind === 'selection')
  const sql = attachments.find((a) => a.kind === 'sql')
  const schemas = attachments.filter((a) => a.kind === 'schema')
  type Dataset = { cells: NonNullable<typeof cells>; title: string; total?: number }
  const datasets = new Map<string, Dataset>()
  let latest: string | undefined
  const summary = {
    artifactHint: artifactHint(turn.prompt),
    dialect,
    workspace: !!turn.context.workspace,
    mode: turn.context.mode ?? 'suggest',
    focus: turn.context.focus,
    references: turn.context.workspace ? turn.context.references : undefined,
    tables: schemas.map((a) => a.table),
    hasSql: !!sql,
    selection: cells && { columns: cells.columns, count: cells.rows.length, dataset: 'selection' },
  }
  let remaining = 48
  function call(name: string, args: Record<string, unknown>) {
    if (--remaining < 0) throw new Error('Tool call limit reached.')
    const entry = tools.find((t) => t.name === name)
    if (
      !entry ||
      !args ||
      typeof args !== 'object' ||
      Array.isArray(args) ||
      !entry.inputSchema.required.every((k) => Object.hasOwn(args, k)) ||
      !Object.keys(args).every(
        (k) =>
          Object.hasOwn(entry.inputSchema.properties, k) &&
          (name === 'render_chart' ||
            ['changes', 'definition', 'inputs', 'columns'].includes(k) ||
            validText(args[k], ['sql', 'command', 'body'].includes(k) ? 32768 : 1024) ||
            (args[k] === '' && (k === 'search' || k === 'path'))),
      )
    )
      throw new Error('Unknown or invalid tool call.')
    emit({ type: 'activity', name })
    if (workspaceTools.includes(entry)) {
      if (!turn.context.workspace || !workspace)
        throw new Error('Workspace access is off for this chat.')
      const { changes, definition, inputs, columns, ...params } = args
      const extra: NonNullable<WorkspaceRequest['workflow']> = {}
      if (name === 'create_workflow' || name === 'update_workflow') {
        const parsed = workflow.safeParse(definition)
        if (!parsed.success)
          throw new Error(
            'Invalid workflow at ' +
              parsed.error.issues[0].path.join('.') +
              ' — ' +
              parsed.error.issues[0].message,
          )
        extra.definition = parsed.data
      }
      if (name === 'run_workflow' || name === 'request_http')
        extra.inputs = workflowInputs.parse(inputs === undefined ? {} : inputs)
      if (name === 'link_workflow' && columns !== undefined)
        extra.columns = columnMap.parse(columns)
      const input = Object.hasOwn(entry.inputSchema.properties, 'changes')
        ? interfaceChanges.safeParse(changes)
        : undefined
      if (input && !input.success) {
        const issue = input.error.issues[0]
        throw new Error('Invalid changes at ' + issue.path.join('.') + ' — ' + issue.message)
      }
      return workspace(
        name,
        params as Record<string, string>,
        input?.data,
        Object.keys(extra).length ? extra : undefined,
      ).then((data) => {
        if (
          name === 'sample_rows' ||
          name === 'request_starquery_api' ||
          name === 'request_redis' ||
          name === 'request_sql' ||
          name === 'request_http' ||
          name === 'read_result' ||
          name === 'run_workflow'
        ) {
          const result = data as { cells?: typeof cells; title: string; total?: number }
          if (result.cells) {
            latest = 'result-' + (datasets.size + 1)
            const item = { cells: result.cells, title: result.title, total: result.total }
            datasets.set(latest, item)
            emit({ type: 'result', ...item })
            return { ...result, dataset: latest }
          }
          latest = undefined
        }
        return data
      })
    }
    switch (name) {
      case 'list_context':
        return {
          ...summary,
          results: Array.from(datasets, ([dataset, d]) => ({
            dataset,
            title: d.title,
            columns: d.cells.columns,
            rows: d.cells.rows.length,
            total: d.total,
          })),
        }
      case 'describe_table': {
        const schema = schemas.find((a) => a.table === args.table)
        if (schema)
          return {
            kind: schema.kind,
            table: schema.table,
            columns: schema.columns.map(({ name, type, primaryKey }) => ({
              name,
              type,
              primaryKey,
            })),
          }
        break
      }
      case 'inspect_selection':
        if (cells) return { kind: cells.kind, columns: cells.columns, rows: cells.rows }
        break
      case 'read_sql':
        if (sql) return { kind: sql.kind, text: sql.text }
        break
      case 'propose_query':
        emit({
          type: 'query',
          sql: String(args.sql),
          ...(args.sourceId ? { sourceId: String(args.sourceId) } : {}),
        })
        return 'Draft displayed. Nothing executed.'
      case 'render_chart': {
        const input = chartInput.safeParse(args)
        if (!input.success) {
          const issue = input.error.issues[0]
          throw new Error('Invalid chart ' + issue.path.join('.') + ' — ' + issue.message)
        }
        const { dataset = latest ?? 'selection', ...spec } = input.data
        const result = dataset === 'selection' ? undefined : datasets.get(dataset)
        const data = dataset === 'selection' ? cells : result?.cells
        if (!data) throw new Error('Choose an available dataset from list_context for this turn.')
        const plot = buildPlot(data, spec)
        emit({
          type: 'chart',
          ...spec,
          ...(result ? { cells: data, source: result.title, total: result.total } : {}),
        })
        return {
          displayed: true,
          dataset,
          rows: data.rows.length,
          total: result?.total,
          points: plot.points.length,
          series: plot.labels,
          preview: plot.points.slice(0, 10).map((p) => ({ x: p.label, values: p.values })),
          skipped: plot.skipped,
          omitted: plot.omitted,
        }
      }
    }
    throw new Error('Not attached. Ask the user to attach it.')
  }
  return { summary, call }
}
