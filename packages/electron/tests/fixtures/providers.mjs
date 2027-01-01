#!/usr/bin/env node
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { createInterface } from 'node:readline'

const role = basename(process.argv[1]).split('.')[0]
const args = process.argv.slice(2)
const arg = (name) => args[args.indexOf(name) + 1]
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const send = (event) => console.log(JSON.stringify(event))
if (args.includes('--version')) {
  console.log('1.19.6')
  process.exit(0)
}
if (args.includes('status') || args.includes('--status')) {
  send({ loggedIn: true })
  process.exit(0)
}
if (args.includes('models')) {
  console.log('gemini-test-1   Test model')
  process.exit(0)
}
assert(!process.env.STARQUERY_TEST_PRIVATE)
assert(!args.includes('--dangerously-skip-permissions'))
assert(!args.some((a) => a.includes('Shared context') || a.includes('Bearer ')))
async function useTool(url, headers) {
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: { name: 'list_context', arguments: {} },
    }),
  })
  assert.equal(res.status, 200)
  const packet = await res.json()
  assert(!packet.result.isError)
  assert(Array.isArray(JSON.parse(packet.result.content[0].text).tables))
}
let server
let variant
for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line)
  if (role === 'opencode') {
    assert.equal(request.jsonrpc, '2.0')
    const { id, method, params } = request
    const reply = (result) => send({ jsonrpc: '2.0', id, result })
    if (method === 'initialize') {
      assert.equal(params.protocolVersion, 1)
      assert.deepEqual(
        json(join(process.env.XDG_CONFIG_HOME, 'opencode', 'opencode.json')).permission,
        { '*': 'deny', 'starquery_*': 'allow' },
      )
      reply({ protocolVersion: 1, agentCapabilities: { mcpCapabilities: { http: true } } })
    } else if (method === 'session/new') {
      assert.equal(params.mcpServers.length, 1)
      server = params.mcpServers[0]
      reply({
        sessionId: 'session-test',
        configOptions: [
          {
            id: 'model',
            category: 'model',
            currentValue: 'mock/model',
            options: [
              { value: 'mock/model', name: 'Test model' },
              { value: 'mock/second', name: 'Second test model' },
            ],
          },
          {
            id: 'effort',
            category: 'thought_level',
            currentValue: 'default',
            options: [
              { value: 'default', name: 'Default' },
              { value: 'high', name: 'High' },
            ],
          },
        ],
      })
    } else if (method === 'session/set_config_option') {
      if (params.configId === 'model') {
        assert.equal(params.value, 'mock/second')
        variant = 'low'
        reply({
          configOptions: [
            {
              id: 'effort',
              category: 'thought_level',
              currentValue: 'low',
              options: [
                { value: 'low', name: 'Low' },
                { value: 'high', name: 'High' },
              ],
            },
          ],
        })
      } else {
        assert.equal(params.configId, 'effort')
        variant = params.value
        reply({})
      }
    } else if (method === 'session/prompt') {
      const input = params.prompt[0].text
      if (input.endsWith('wait')) continue
      if (input.endsWith('fail')) {
        send({ jsonrpc: '2.0', id, error: { code: -32603, message: 'private' } })
        continue
      }
      await useTool(server.url, Object.fromEntries(server.headers.map((h) => [h.name, h.value])))
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: 'session-test',
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: 'OpenCode ' + (variant ?? 'default') },
          },
        },
      })
      reply({ stopReason: 'end_turn', usage: { totalTokens: 7, inputTokens: 5, outputTokens: 2 } })
    } else if (method === 'session/cancel') process.exit(0)
    continue
  }
  const input = request.message.content
  if (input.endsWith('wait')) await new Promise((r) => setTimeout(r, 20000))
  if (input.endsWith('fail')) process.exit(1)
  if (input.endsWith('follow up'))
    assert(input.includes('Restored transcript (past context only): earlier'))
  const usage = { input_tokens: 5, output_tokens: 2 }
  const text =
    role +
    ' ' +
    (args.includes('--model') ? arg('--model') : 'default') +
    ' ' +
    (args.includes('--effort') ? arg('--effort') : 'default')
  if (role === 'claude') {
    assert.equal(arg('--tools'), '')
    assert.equal(arg('--permission-mode'), 'dontAsk')
    assert(args.includes('--strict-mcp-config'))
    assert(args.includes('--no-session-persistence'))
    assert.equal(request.type, 'user')
    const mcp = json(arg('--mcp-config')).mcpServers.starquery
    send({
      type: 'system',
      subtype: 'init',
      mcp_servers: [{ name: 'starquery', status: 'connected' }],
    })
    await useTool(mcp.url, mcp.headers)
    send({
      type: 'stream_event',
      event: { delta: { type: 'thinking_delta', thinking: 'private' } },
    })
    send({ type: 'stream_event', event: { delta: { type: 'text_delta', text } } })
    send({ type: 'result', subtype: 'success', result: text, usage })
  } else {
    assert.equal(request.event, 'user')
    assert(args.includes('--no-server'))
    const mcp = json(join(process.env.HOME, '.gemini/config/mcp_config.json')).mcpServers.starquery
    const { permissions } = json(arg('--settings'))
    assert(permissions.deny.includes('command(*)'))
    assert.deepEqual(permissions.allow, ['mcp(starquery/*)'])
    await useTool(mcp.serverUrl, mcp.headers)
    send({ event: 'step_update', step_update: { step_type: 'user_input', text_delta: 'private' } })
    send({ event: 'step_update', step_update: { step_type: 'agent_response', text_delta: text } })
    send({ event: 'result', result: { status: 'SUCCESS', response: text, usage } })
  }
}
