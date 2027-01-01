#!/usr/bin/env node
// Test-only CLI. It talks to the actual ephemeral MCP endpoint, never a model.
import { createInterface } from 'node:readline'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const config = readFileSync(join(process.env.CODEX_HOME, 'config.toml'), 'utf8')
const url = /^url="(http:\/\/127\.0\.0\.1:\d+\/mcp)"/m.exec(config)[1]
let id = 0
async function mcp(method, params) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + process.env.STARQUERY_MCP_TOKEN,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
  })
  return (await response.json()).result
}
let turns = 0
const threadId = 'demo'
for await (const line of createInterface({ input: process.stdin })) {
  const packet = JSON.parse(line)
  const respond = (result) => console.log(JSON.stringify({ id: packet.id, result }))
  const event = (method, params) =>
    console.log(JSON.stringify({ method, params: { threadId, ...params } }))
  switch (packet.method) {
    case 'initialize':
      respond({ userAgent: 'starquery/test' })
      break
    case 'account/read':
      respond({ account: { type: 'chatgpt' } })
      break
    case 'account/rateLimits/read':
      respond({
        rateLimits: {
          primary: { usedPercent: 32, windowDurationMins: 300, resetsAt: 1900000000 },
          secondary: { usedPercent: 16, windowDurationMins: 10080 },
        },
      })
      break
    case 'model/list':
      respond({
        data: [
          {
            id: 'offline',
            model: 'offline',
            displayName: 'Test model',
            isDefault: true,
            defaultReasoningEffort: 'medium',
            supportedReasoningEfforts: [
              { reasoningEffort: 'medium', description: 'Balanced' },
              { reasoningEffort: 'high', description: 'Deep' },
            ],
          },
          {
            id: 'fast',
            displayName: 'Fast',
            defaultReasoningEffort: 'low',
            supportedReasoningEfforts: [{ reasoningEffort: 'low', description: 'Fast' }],
          },
        ],
      })
      break
    case 'thread/start':
      respond({ thread: { id: threadId } })
      break
    case 'mcpServerStatus/list': {
      const { tools } = await mcp('tools/list', {})
      respond({
        data: [{ name: 'starquery', tools: Object.fromEntries(tools.map((t) => [t.name, t])) }],
      })
      break
    }
    case 'turn/start': {
      const turnId = String(++turns)
      respond({ turn: { id: turnId } })
      event('turn/started', { turn: { id: turnId } })
      event('account/rateLimits/updated', {
        rateLimits: { primary: { usedPercent: 35, windowDurationMins: 300, resetsAt: 1900000000 } },
      })
      event('thread/tokenUsage/updated', {
        turnId,
        tokenUsage: {
          total: { totalTokens: 512, inputTokens: 400, outputTokens: 112 },
          last: { totalTokens: 350 },
          modelContextWindow: 2048,
        },
      })
      if (packet.params.input[0].text.endsWith('wait')) {
        event('item/agentMessage/delta', { turnId, itemId: 'a', delta: 'Waiting' })
        break
      }
      const call = async (name, args = {}) => mcp('tools/call', { name, arguments: args })
      const prompt = packet.params.input[0].text
      const result = async (name, args) => JSON.parse((await call(name, args)).content[0].text)
      if (prompt.endsWith('workflow demo')) {
        const { sources, interfaces } = await result('list_workspace')
        const source = sources[0].sourceId
        const definition = {
          name: 'Sales automation',
          description: 'Read regional sales',
          steps: [
            {
              id: 'country',
              name: 'Region',
              kind: 'variable',
              source: '',
              query: 'country',
              payload: '{{region}}',
              bindings: {},
              from: { step: 'start', port: 'next' },
            },
            {
              id: 'read',
              name: 'Lookup',
              kind: 'sql',
              source,
              query: 'SELECT * FROM sales WHERE country = :country',
              bindings: {},
              from: { step: 'country', port: 'next' },
            },
          ],
        }
        const created = await call('create_workflow', { definition })
        if (!created.isError) {
          const { workflowId } = JSON.parse(created.content[0].text)
          const current = await result('read_workflow', { workflowId })
          current.definition.name = 'Regional sales'
          await result('update_workflow', { workflowId, definition: current.definition })
          const interfaceId = interfaces[0].id
          await result('read_interface', { interfaceId })
          await result('link_workflow', {
            workflowId,
            interfaceId,
            pageId: 'home',
            widgetId: 'sales',
            columns: { region: 'country' },
            label: 'Show sales',
          })
          await call('run_workflow', { workflowId, inputs: { region: 'DE' } })
        }
      }
      if (prompt.endsWith('workflow run')) {
        const { workflows } = await result('list_workspace')
        const { workflowId } = workflows[0]
        await result('read_workflow', { workflowId })
        await call('run_workflow', { workflowId, inputs: { region: 'CH' } })
      }
      if (prompt.endsWith('create dashboard')) {
        const { sources } = await result('list_workspace')
        const source = sources[0].sourceId
        await result('get_table_schema', { sourceId: source, table: 'sales' })
        await call('create_interface', {
          changes: {
            name: 'Sales overview',
            pages: [
              {
                id: 'home',
                name: 'Overview',
                widgets: [
                  { id: 'search', kind: 'filter', title: 'Country' },
                  {
                    id: 'total',
                    kind: 'stat',
                    link: 'sales',
                    title: 'Total revenue',
                    display: 'sum',
                    field: 'amount',
                  },
                  { id: 'orders', kind: 'stat', link: 'sales', title: 'Orders' },
                  {
                    id: 'figure',
                    kind: 'chart',
                    link: 'sales',
                    title: 'Revenue by country',
                    width: 12,
                    category: 'country',
                    field: 'amount',
                  },
                  {
                    id: 'sales',
                    kind: 'table',
                    title: 'Transactions',
                    source,
                    table: 'sales',
                    link: 'search',
                    to: 'country',
                  },
                ],
              },
            ],
          },
        })
      }
      if (prompt.endsWith('edit dashboard')) {
        const { interfaces } = await result('list_workspace')
        const interfaceId = (interfaces.find((t) => t.active) ?? interfaces[0]).id
        const { pages } = await result('read_interface', { interfaceId })
        await call('update_interface', {
          interfaceId,
          changes: {
            name: 'Revenue analysis',
            pages: [
              {
                id: pages[0].id,
                widgets: [
                  { id: 'figure', kind: 'chart', display: 'line', title: 'Revenue' },
                  { id: 'note', kind: 'text', title: 'Summary', content: '**Sales by country**' },
                ],
              },
            ],
          },
        })
      }
      if (prompt.endsWith('update sales')) {
        const { sources } = await result('list_workspace')
        const sourceId = sources[0].sourceId
        const update = await call('request_sql', {
          sourceId,
          sql: "UPDATE sales SET amount=55 WHERE country='DE'",
        })
        if (!update.isError)
          await call('request_sql', {
            sourceId,
            sql: "SELECT amount FROM sales WHERE country='DE'",
          })
      }
      if (prompt.endsWith('inspect workspace')) {
        const { sources, tabs } = await result('list_workspace')
        const sourceId = sources[0].sourceId
        const { tables } = await result('list_tables', { sourceId, search: '' })
        await result('get_table_schema', { sourceId, table: tables[0] })
        if (tabs.some((t) => t.type === 'database.sql.query'))
          await result('read_editor', {
            tabId: tabs.find((t) => t.type === 'database.sql.query').tabId,
          })
        const editor = tabs.find((t) => t.results?.length)
        if (editor)
          await result('read_result', { tabId: editor.tabId, result: editor.results[0].result })
        await result('sample_rows', { sourceId, table: tables[0] })
        await call('render_chart', {
          title: 'Workspace sales',
          x: 'country',
          y: 'amount',
          kind: 'bar',
        })
        await call('request_sql', { sourceId, sql: 'SELECT count(*) AS total FROM sales' })
      }
      if (prompt.endsWith('check settings')) {
        event('item/agentMessage/delta', {
          turnId,
          itemId: 'a',
          delta: packet.params.model + ' ' + packet.params.effort,
        })
      }
      const { selection, tables } = JSON.parse((await call('list_context')).content[0].text)
      if (tables.length) await call('describe_table', { table: tables[0] })
      if (selection) {
        await call('inspect_selection')
        await call('render_chart', {
          title: 'Sample',
          x: selection.columns[0],
          y: selection.columns[1],
          kind: 'bar',
        })
      }
      await call('propose_query', { sql: 'SELECT 42 AS example;' })
      const text = '**Offline test** · Turn ' + turnId
      event('item/agentMessage/delta', { turnId, itemId: 'a', delta: text })
      event('item/completed', { turnId, item: { type: 'agentMessage', id: 'a', text } })
      event('turn/completed', { turn: { id: turnId, status: 'completed' } })
      break
    }
    case 'turn/interrupt':
      respond({})
      event('turn/completed', { turn: { id: packet.params.turnId, status: 'interrupted' } })
  }
}
