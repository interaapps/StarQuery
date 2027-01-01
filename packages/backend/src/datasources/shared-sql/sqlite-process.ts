import { fork } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import type { QueryResult } from '../../adapters/database/sql/default-sql-adapter/DefaultSQLAdapter.ts'

export function sqliteProcess(filePath: string) {
  // The Electron build copies this worker beside main.js. A static new URL()
  // would make Vite inline the worker as a data URL instead of a file path.
  const script = join(dirname(fileURLToPath(import.meta.url)), 'sqlite-query.cjs')
  const electron = process.versions.electron ? createRequire(import.meta.url)('electron') : undefined
  const child = electron
    ? electron.utilityProcess.fork(script)
    : fork(script, [], { execArgv: [], serialization: 'advanced' })
  let stopped = false
  let fail: ((error: Error) => void) | undefined
  function stop() {
    if (!stopped) {
      stopped = true
      if (electron) child.kill()
      else child.kill('SIGKILL')
    }
    fail?.(new Error('SQLite process stopped'))
  }
  child.once('error', stop)
  child.once('exit', () => {
    stopped = true
    stop()
  })
  function run(statements: { sql: string; params: unknown[] }[], pinned: boolean, byteLimit?: number) {
    return new Promise<(QueryResult & { elapsedMs?: number; encoded?: string[] })[]>((resolve, reject) => {
      if (stopped) return reject(new Error('SQLite process stopped'))
      fail = reject
      child.once('message', (message: { results: QueryResult[]; error?: string; statement?: number }) => {
        fail = undefined
        if (message.error) reject(Object.assign(new Error(message.error), { statement: message.statement }))
        else resolve(message.results)
      })
      const payload = { filePath, statements, pinned, byteLimit }
      if (electron) child.postMessage(payload)
      else child.send(payload)
    })
  }
  return { run, stop }
}
