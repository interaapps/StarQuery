import { parseSql, type Bindings, type BindValue } from '../../../../types/sql.mts'
import type {
  DefaultSQLAdapter,
  QueryResult,
} from '../../adapters/database/sql/default-sql-adapter/DefaultSQLAdapter.ts'

export function bindStatements(query: string, dialect: string, parameters: Bindings = {}) {
  return parseSql(query, dialect, parameters).map(({ sql, names }) => {
    const params = names.map((name) => {
      const value = parameters?.[name]
      if (
        !Object.hasOwn(parameters ?? {}, name) ||
        !(
          value === null ||
          typeof value === 'boolean' ||
          typeof value === 'string' ||
          (typeof value === 'number' && Number.isFinite(value))
        )
      )
        throw new Error('Invalid or missing parameter :' + name)
      return value
    })
    return { sql, params }
  })
}
export const snapshotCapacity = 64 * 1024 * 1024
export class RunningQuery {
  encoded = new Map<number, string[]>()
  private paged: boolean
  constructor(paged = false) {
    this.paged = paged
  }
  private remaining = snapshotCapacity
  private async execute(adapter: DefaultSQLAdapter, sql: string, params: BindValue[]) {
    if (
      !this.paged ||
      !adapter.streamRows ||
      !/^\s*(?:(?:--[^\n]*\n|\/\*[\s\S]*?\*\/)\s*)*(?:select|with|values|show|explain)\b/i.test(sql)
    )
      return adapter.execute(sql, params.length ? params : undefined)
    const encoded: string[] = []
    let failure: Error | undefined
    const result = await adapter.streamRows(sql, params, (row) => {
      // Never throw inside a driver event handler. Drain the response before releasing its connection.
      if (failure) return
      try {
        const json = JSON.stringify(row)
        this.remaining -= json.length * 2 + 32
        if (this.remaining < 0)
          throw new Error('Result exceeds the 64 MiB snapshot limit. Check changes before retrying.')
        encoded.push(json)
      } catch (error) {
        failure = error as Error
      }
    })
    if (failure) throw failure
    if (encoded.length) this.encoded.set(this.statement, encoded)
    return result
  }
  durations: number[] = []
  statement = 0
  stopped = false
  adapter?: DefaultSQLAdapter
  interrupt?: Promise<void>
  async cancel() {
    if (this.interrupt) return this.interrupt
    this.stopped = true
    const adapter = this.adapter
    if (!adapter) {
      this.interrupt = Promise.resolve()
      return
    }
    this.interrupt = adapter.cancelQuery().catch((error) => {
      this.stopped = false
      this.interrupt = undefined
      throw error
    })
    return this.interrupt
  }
  async run(adapter: DefaultSQLAdapter, statements: { sql: string; params: BindValue[] }[]) {
    if (this.stopped) throw new Error('Query cancelled')
    this.adapter = adapter
    try {
      if (adapter.executeIsolated) {
        const batch = await adapter.executeIsolated(statements, this.paged ? snapshotCapacity : undefined)
        return batch.map(({ elapsedMs, encoded, ...result }, index) => {
          if (encoded) this.encoded.set(index, encoded)
          this.durations.push(elapsedMs ?? 0)
          return result
        })
      }
      const results: QueryResult[] = []
      for (const { sql, params } of statements) {
        if (this.stopped) throw new Error('Query cancelled')
        this.statement = results.length
        const start = performance.now()
        const result = await this.execute(adapter, sql, params)
        this.durations.push(Math.round(performance.now() - start))
        results.push(result)
      }
      if (this.stopped && this.interrupt) throw new Error('Query cancelled')
      return results
    } finally {
      this.adapter = undefined
      await this.interrupt?.catch(() => undefined)
    }
  }
}
