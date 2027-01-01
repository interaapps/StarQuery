import { randomUUID } from 'node:crypto'
import type { AppContext } from '../../app-context.ts'
import type { DataSourceRecord } from '../../meta/types.ts'
import type { QueryResult } from '../../adapters/database/sql/default-sql-adapter/DefaultSQLAdapter.ts'
import { openSqlAdapter } from './adapter.ts'
import { RunningQuery, snapshotCapacity as capacity, type bindStatements } from './execution.ts'

type Session = Awaited<ReturnType<typeof openSqlAdapter>> & {
  owner: string
  last: number
  busy: boolean
  points: string[]
  failed: boolean
}
type Snapshot = { owner: string; last: number; rows: string[]; size: number }
const ttl = 10 * 60_000
export const transactionDrivers = ['postgres', 'mysql', 'mariadb', 'sqlite', 'duckdb', 'cockroachdb']

export function checkPageSize(value: unknown) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 1000)
    throw new Error('Invalid page size')
  return value
}

export class SqlSessions {
  private sessions = new Map<string, Session>()
  private opening = 0
  private pages = new Map<string, Snapshot>()
  private bytes = 0
  private timer = setInterval(() => this.expire(), 30_000).unref()

  private expire() {
    const cutoff = Date.now() - ttl
    for (const [id, s] of this.sessions) if (!s.busy && s.last < cutoff) void this.drop(id, s)
    for (const [id, p] of this.pages) if (p.last < cutoff) this.release(id, p.owner)
  }
  async close() {
    clearInterval(this.timer)
    this.pages.clear()
    this.bytes = 0
    await Promise.all([...this.sessions].map(([id, s]) => this.drop(id, s)))
  }
  private async drop(id: string, s: Session) {
    this.sessions.delete(id)
    // All supported drivers roll back uncommitted changes when their connection closes.
    await s.close()
  }
  has(id: string, owner: string) {
    return this.sessions.get(id)?.owner === owner
  }
  private async acquire<T>(id: string, owner: string, callback: (session: Session) => Promise<T>) {
    const s = this.sessions.get(id)
    if (!s || s.owner !== owner) throw new Error('Transaction expired or unavailable. Start a new transaction.')
    if (s.busy) throw new Error('Transaction is busy')
    if (s.last < Date.now() - ttl) {
      await this.drop(id, s)
      throw new Error('Transaction expired or unavailable. Start a new transaction.')
    }
    s.busy = true
    try {
      return await callback(s)
    } finally {
      s.last = Date.now()
      s.busy = false
    }
  }
  async transaction(
    source: DataSourceRecord,
    context: AppContext,
    owner: string,
    action: string,
    id: string,
    name?: string,
  ) {
    if (!transactionDrivers.includes(source.type)) throw new Error('Manual transactions unavailable')
    const control = (s: Session, sql: string) => new RunningQuery().run(s.adapter, [{ sql, params: [] }])
    if (action === 'begin') {
      if (this.sessions.size + this.opening >= 32) throw new Error('Too many open transactions')
      this.opening++
      try {
        const s: Session = {
          ...(await openSqlAdapter(source, context)),
          owner,
          last: Date.now(),
          busy: false,
          points: [],
          failed: false,
        }
        try {
          s.adapter.pinSession?.()
          await control(s, 'BEGIN')
          const transactionId = randomUUID()
          this.sessions.set(transactionId, s)
          return { transactionId, points: [] }
        } catch (e) {
          await s.close()
          throw e
        }
      } finally {
        this.opening--
      }
    }
    return this.acquire(id, owner, async (s) => {
      if (action === 'commit' || action === 'rollback') {
        if (action === 'commit' && s.failed)
          throw new Error('Roll back the failed transaction or return to a savepoint first.')
        try {
          await control(s, action.toUpperCase())
        } finally {
          await this.drop(id, s)
        }
        return { transactionId: '', points: [] }
      }
      if (typeof name !== 'string' || !/^sq_[a-z0-9_]{1,48}$/.test(name)) throw new Error('Invalid savepoint')
      const at = s.points.indexOf(name)
      if (action === 'savepoint' && at === -1 && !s.failed) {
        await control(s, 'SAVEPOINT ' + name)
        s.points.push(name)
      } else if (action === 'revert' && at >= 0) {
        await control(s, 'ROLLBACK TO SAVEPOINT ' + name)
        s.points.splice(at + 1)
        s.failed = false
      } else throw new Error('Invalid transaction action or savepoint')
      return { transactionId: id, points: s.points }
    })
  }
  async run(
    id: string,
    owner: string,
    job: RunningQuery,
    statements: ReturnType<typeof bindStatements>,
    driver: string,
  ) {
    return this.acquire(id, owner, async (s) => {
      if (s.failed) throw new Error('Transaction failed. Roll back or return to a savepoint.')
      for (const { sql } of statements) {
        const body = sql.replace(/^(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*/, '')
        if (!/^(select|insert|update|delete|with|values|explain|merge|replace|show)\b/i.test(body))
          throw new Error(
            'Use the transaction menu for transaction control. Only queries and data changes are supported in manual mode.',
          )
      }
      try {
        return await job.run(s.adapter, statements)
      } catch (e) {
        s.failed = true
        // A deadlock or lost connection can discard the entire transaction.
        const cause = e as { errno?: number; fatal?: boolean }
        if (job.stopped || cause.fatal || (['mysql', 'mariadb'].includes(driver) && cause.errno === 1213))
          await this.drop(id, s)
        throw e
      }
    })
  }

  // Never replay arbitrary SQL for pagination (RETURNING and volatile SELECTs may write).
  snapshot(results: QueryResult[], owner: string, size: number, encoded = new Map<number, string[]>()) {
    let used = 0
    let cached = 0
    const next = new Map<string, Snapshot>()
    const response = results.map((r, index) => {
      if (r.type !== 'SELECT') return r
      const stream = encoded.get(index)
      const rows = stream ?? []
      const start = used
      for (const entry of stream ?? r.rows) {
        const json = stream ? (entry as string) : JSON.stringify(entry)
        if (!stream) rows.push(json)
        used += json.length * 2 + 32
        if (used > capacity)
          throw new Error('SQL executed, but results exceed the 64 MiB snapshot limit. Check changes before retrying.')
      }
      const first = rows.slice(0, size).map((json) => JSON.parse(json))
      if (rows.length <= size) return { ...r, rows: first }
      cached += used - start
      const pageId = randomUUID()
      next.set(pageId, { owner, rows, last: Date.now(), size: used - start })
      return { ...r, rows: first, pageId, total: rows.length, page: 1, pageSize: size }
    })
    while (this.bytes + cached > capacity) {
      const [id, p] = this.pages.entries().next().value!
      this.release(id, p.owner)
    }
    for (const [id, p] of next) this.pages.set(id, p)
    this.bytes += cached
    return response
  }
  release(id: string, owner: string) {
    const p = this.pages.get(id)
    if (p?.owner === owner) {
      this.bytes -= p.size
      this.pages.delete(id)
    }
  }
  page(id: string, owner: string, page: number, size: number) {
    const p = this.pages.get(id)
    if (!p || p.owner !== owner || p.last < Date.now() - ttl) throw new Error('Result expired. Run the query again.')
    const offset = (page - 1) * size
    if (!Number.isSafeInteger(page) || page < 1 || offset >= p.rows.length) throw new Error('Invalid page')
    p.last = Date.now()
    this.pages.delete(id)
    this.pages.set(id, p)
    return { page, pageSize: size, rows: p.rows.slice(offset, offset + size).map((r) => JSON.parse(r)) }
  }
}
