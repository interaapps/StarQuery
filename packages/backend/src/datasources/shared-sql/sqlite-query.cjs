const { performance } = require('node:perf_hooks')
const process = require('node:process')
// SQLite's synchronous VM cannot process a cancellation message while it is running.
// Keep the full batch on a single, disposable connection (including transactions).
const port = process.parentPort
const send = (result) => (port ? port.postMessage(result) : process.send(result))
let db
function execute({ filePath, statements, pinned, byteLimit }) {
  let index = -1
  try {
    let Database
    try {
      Database = require('node:sqlite').DatabaseSync
    } catch {
      Database = require('better-sqlite3')
    }
    db ??= new Database(filePath)
    const results = statements.map(({ sql, params }) => {
      const start = performance.now()
      index++
      const statement = db.prepare(sql)
      const args = params.map((value) => (typeof value === 'boolean' ? Number(value) : value))
      // Electron releases embedding Node 22 may not have StatementSync.columns yet.
      const columns = statement.reader === false ? [] : statement.columns?.().map((column) => column.name)
      if (
        columns?.length ||
        (!columns && /^\s*(?:select|pragma|with|explain|values)\b/i.test(sql.replace(/^\s*--[^\n]*\n/gm, '')))
      ) {
        if (byteLimit != null && statement.iterate) {
          const encoded = []
          let names = columns
          for (const row of statement.iterate(...args)) {
            names ??= Object.keys(row)
            const json = JSON.stringify(row)
            byteLimit -= json.length * 2 + 32
            if (byteLimit < 0) throw new Error('Result exceeds the snapshot limit. Check changes before retrying.')
            encoded.push(json)
          }
          return {
            type: 'SELECT',
            columns: names ?? [],
            rows: [],
            encoded,
            elapsedMs: Math.round(performance.now() - start),
          }
        }
        const rows = statement.all(...args)
        return {
          type: 'SELECT',
          elapsedMs: Math.round(performance.now() - start),
          columns: columns ?? Object.keys(rows[0] ?? {}),
          rows,
        }
      }
      const result = statement.run(...args)
      return {
        type: 'RESULT',
        elapsedMs: Math.round(performance.now() - start),
        result: { affectedRows: Number(result.changes), insertId: Number(result.lastInsertRowid) },
      }
    })
    if (!pinned) db.close()
    send({ results })
  } catch (error) {
    if (!pinned) db?.close()
    send({ error: error.message, statement: index })
  }
}
if (port) port.on('message', (event) => execute(event.data))
else process.on('message', execute)
if (!port) process.once('disconnect', () => process.exit())
