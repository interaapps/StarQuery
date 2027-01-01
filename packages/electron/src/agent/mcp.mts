import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { tools, type createTools } from './tools.mts'

// Stateless Streamable HTTP. The packaged Electron app has RunAsNode disabled.
// Each provider instance owns a private endpoint. Only an active turn has data.
export async function startMcp() {
  const token = randomBytes(32).toString('hex')
  let host: string
  let active: ReturnType<typeof createTools> | undefined
  const server = createServer({ requestTimeout: 10000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (
      req.headers.host !== host ||
      req.headers.origin !== undefined ||
      req.url !== '/mcp' ||
      req.headers.authorization !== 'Bearer ' + token
    ) {
      res.writeHead(403).end()
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' }).end()
      return
    }
    const current = active
    const reply = (body: object) =>
      res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ jsonrpc: '2.0', ...body }))
    try {
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 128 * 1024) {
          res.writeHead(413).end()
          return
        }
        chunks.push(chunk)
      }
      const { id, method, params, jsonrpc } = JSON.parse(Buffer.concat(chunks).toString())
      if (jsonrpc !== '2.0' || typeof method !== 'string') {
        res.writeHead(400).end()
        return
      }
      if (id === undefined) {
        res.writeHead(202).end()
        return
      }
      switch (method) {
        case 'initialize':
          reply({
            id,
            result: {
              protocolVersion: '2025-06-18',
              capabilities: { tools: {} },
              serverInfo: { name: 'starquery', version: '1.0.0' },
            },
          })
          break
        case 'ping':
          reply({ id, result: {} })
          break
        case 'tools/list':
          reply({ id, result: { tools } })
          break
        case 'tools/call': {
          try {
            if (!current || current !== active) throw new Error('No active turn.')
            const data = await current.call(params?.name, params?.arguments ?? {})
            if (current !== active) throw new Error('Turn expired.')
            reply({ id, result: { content: [{ type: 'text', text: JSON.stringify(data) }] } })
          } catch (error) {
            reply({
              id,
              result: {
                isError: true,
                content: [
                  {
                    type: 'text',
                    text: error instanceof Error ? error.message : 'Invalid tool call.',
                  },
                ],
              },
            })
          }
          break
        }
        default:
          reply({ id, error: { code: -32601, message: 'Method not found' } })
      }
    } catch {
      if (!res.headersSent) res.writeHead(400).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('MCP listener unavailable.')
  host = '127.0.0.1:' + address.port
  return {
    url: 'http://' + host + '/mcp',
    token,
    activate(scope?: ReturnType<typeof createTools>) {
      active = scope
    },
    close() {
      active = undefined
      server.close()
      server.closeAllConnections()
    },
  }
}

export type McpConnection = Pick<Awaited<ReturnType<typeof startMcp>>, 'url' | 'token'>
