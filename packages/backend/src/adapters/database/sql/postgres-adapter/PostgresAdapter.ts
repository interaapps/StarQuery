import { requireSingleRow, tableEditKeys } from '../shared/table-edits.ts'
import { Client, Query } from 'pg'
import {
  DefaultSQLAdapter,
  type QueryResult,
  type SQLCreateTableColumnInput,
  type SQLSaveTableChangesInput,
  type SQLTableDetails,
  type SQLTableRowPage,
} from '../default-sql-adapter/DefaultSQLAdapter.ts'
import { assertIdentifier } from '../shared/identifier.ts'
import { splitSqlStatements } from '../shared/sql-statements.ts'
import { normalizeWhereClause } from '../shared/where-clause.ts'
import type { ResolvedNetworkTransport, TlsConfig } from '../../../../datasources/shared/transport.ts'
import { createNodeTlsOptions } from '../../../../datasources/shared/transport.ts'

export class PostgresAdapter extends DefaultSQLAdapter {
  private client!: Client
  private sessionId?: string

  constructor(
    private options: {
      host: string
      port?: number
      user: string
      password: string
      database: string
      cockroach?: boolean
      schema?: string
      tls?: TlsConfig
      transport?: ResolvedNetworkTransport
    },
  ) {
    super()
  }

  private get schema() {
    return this.options.schema ?? 'public'
  }

  private quoteIdentifier(identifier: string) {
    assertIdentifier(identifier)
    return `"${identifier.replace(/"/g, '""')}"`
  }

  private buildWhereClause(row: Record<string, unknown>, keys: string[], startIndex = 1) {
    const clauses: string[] = []
    const params: unknown[] = []
    let parameterIndex = startIndex

    for (const key of keys) {
      assertIdentifier(key)
      const value = row[key]

      if (value === null || value === undefined) {
        clauses.push(`${this.quoteIdentifier(key)} IS NULL`)
      } else {
        clauses.push(`${this.quoteIdentifier(key)} = $${parameterIndex}`)
        params.push(value)
        parameterIndex += 1
      }
    }

    return {
      sql: clauses.join(' AND '),
      params,
      nextIndex: parameterIndex,
    }
  }

  async connect() {
    const transport = this.options.transport
    this.client = new Client({
      host: transport?.connectHost ?? this.options.host,
      port: transport?.connectPort ?? this.options.port,
      user: this.options.user,
      password: this.options.password,
      database: this.options.database,
      ssl: createNodeTlsOptions(this.options.tls, transport?.serverHost ?? this.options.host),
    })

    // A JS Date would discard sub-millisecond precision from a timestamp key.
    for (const oid of [1082, 1114, 1184]) this.client.setTypeParser(oid, (value: string) => value)

    // An idle pinned connection may be closed by the database between requests.
    this.client.on('error', () => {
      void this.client.end().catch(() => undefined)
    })
    await this.client.connect()
    if (this.options.cockroach) {
      this.sessionId = (await this.client.query('SHOW session_id')).rows[0]?.session_id
    }
  }

  async close() {
    await this.client?.end()
  }

  async getTables() {
    const result = await this.client.query(
      `
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = $1
          AND table_type = 'BASE TABLE'
        ORDER BY table_name
      `,
      [this.schema],
    )

    return result.rows.map((row) => ({
      name: row.table_name as string,
    }))
  }

  async getTableDetails(table: string): Promise<SQLTableDetails> {
    assertIdentifier(table)

    const result = await this.client.query(
      `
        SELECT
          columns.column_name,
          columns.data_type,
          columns.udt_name,
          columns.udt_schema,
          columns.is_nullable,
          columns.column_default,
          EXISTS (
            SELECT 1
            FROM information_schema.table_constraints constraints
            JOIN information_schema.key_column_usage key_usage
              ON key_usage.constraint_name = constraints.constraint_name
             AND key_usage.table_schema = constraints.table_schema
             AND key_usage.table_name = constraints.table_name
            WHERE constraints.constraint_type = 'PRIMARY KEY'
              AND constraints.table_schema = columns.table_schema
              AND constraints.table_name = columns.table_name
              AND key_usage.column_name = columns.column_name
          ) AS is_primary_key,
          (
            SELECT array_agg(enum_value.enumlabel ORDER BY enum_value.enumsortorder)
            FROM pg_type enum_type
            JOIN pg_namespace enum_namespace
              ON enum_namespace.oid = enum_type.typnamespace
            JOIN pg_enum enum_value
              ON enum_value.enumtypid = enum_type.oid
            WHERE enum_type.typname = columns.udt_name
              AND enum_namespace.nspname = columns.udt_schema
          ) AS enum_values
        FROM information_schema.columns columns
        WHERE columns.table_schema = $1
          AND columns.table_name = $2
        ORDER BY columns.ordinal_position
      `,
      [this.schema, table],
    )

    if (!result.rows.length) {
      throw new Error(`Table ${table} was not found`)
    }

    const columns = result.rows.map((row) => ({
      name: row.column_name as string,
      type: ((row.udt_name as string) || (row.data_type as string) || 'text').replace(/^_/, ''),
      nullable: row.is_nullable === 'YES',
      defaultValue: row.column_default,
      autoIncrement: typeof row.column_default === 'string' && row.column_default.includes('nextval('),
      primaryKey: Boolean(row.is_primary_key),
      enumValues: Array.isArray(row.enum_values) ? (row.enum_values as string[]) : undefined,
    }))

    return {
      name: table,
      columns,
      primaryKeys: columns.filter((column) => column.primaryKey).map((column) => column.name),
    }
  }

  async getTableRows(input: {
    table: string
    page: number
    pageSize: number
    sortBy?: string
    sortDirection?: 'asc' | 'desc'
    where?: string
  }): Promise<SQLTableRowPage> {
    const page = Math.max(input.page, 1)
    const pageSize = Math.max(input.pageSize, 1)
    const details = await this.getTableDetails(input.table)
    const sortBy =
      input.sortBy && details.columns.find((column) => column.name === input.sortBy)
        ? input.sortBy
        : (details.primaryKeys[0] ?? details.columns[0]?.name)
    const sortDirection = input.sortDirection === 'desc' ? 'desc' : 'asc'
    const whereClause = normalizeWhereClause(input.where)
    const fromSql = `FROM ${this.quoteIdentifier(this.schema)}.${this.quoteIdentifier(input.table)}${whereClause ? ` WHERE ${whereClause}` : ''}`

    const count = await this.client.query(`SELECT COUNT(*)::int AS total ${fromSql}`)

    const rows = await this.client.query(
      `
        SELECT *
        ${fromSql}
        ORDER BY ${this.quoteIdentifier(sortBy)} ${sortDirection.toUpperCase()}
        LIMIT $1
        OFFSET $2
      `,
      [pageSize, (page - 1) * pageSize],
    )

    return {
      page,
      pageSize,
      total: Number(count.rows[0]?.total ?? 0),
      sortBy,
      sortDirection,
      columns: details.columns,
      rows: rows.rows as Record<string, unknown>[],
    }
  }

  async cancelQuery() {
    const pid = (this.client as Client & { processID: number }).processID
    if (!this.options.cockroach && !Number.isSafeInteger(pid)) throw new Error('Missing backend PID')
    const control = new PostgresAdapter(this.options)
    try {
      await control.connect()
      if (this.options.cockroach) {
        if (!this.sessionId) throw new Error('Missing CockroachDB session')
        await control.client.query(
          'CANCEL QUERY (WITH q AS (SHOW CLUSTER STATEMENTS) SELECT query_id FROM q WHERE session_id = $1)',
          [this.sessionId],
        )
        return
      }
      const result = await control.client.query('SELECT pg_cancel_backend($1) AS cancelled', [pid])
      if (!result.rows[0]?.cancelled) throw new Error('Server declined cancellation')
    } finally {
      await control.close().catch(() => undefined)
    }
  }
  async streamRows(
    sql: string,
    params: unknown[],
    consume: (row: Record<string, unknown>) => void,
  ): Promise<QueryResult> {
    // Listening for rows makes pg skip its default full-result buffer.
    return new Promise((resolve, reject) => {
      const query = new Query({ text: sql, values: params })
      query.on('row', consume)
      query.once('error', reject)
      query.once('end', (result) => {
        if (!result.fields) {
          reject(new Error('Unexpected PostgreSQL result set'))
          return
        }
        if (result.fields.length || result.command === 'SELECT')
          resolve({ type: 'SELECT', columns: result.fields.map((field) => field.name), rows: [] })
        else resolve({ type: 'RESULT', result: { affectedRows: result.rowCount, command: result.command } })
      })
      this.client.query(query)
    })
  }
  async execute(sqlText: string, params?: unknown[]): Promise<QueryResult> {
    const result = await this.client.query(sqlText, params)

    if (result.command === 'SELECT' || result.fields.length) {
      return {
        type: 'SELECT',
        rows: result.rows as Record<string, unknown>[],
        columns: result.fields.map((field) => field.name),
      }
    }

    return {
      type: 'RESULT',
      result: {
        affectedRows: result.rowCount,
        command: result.command,
      },
    }
  }

  async executeStatements(sqlText: string) {
    const results: QueryResult[] = []
    for (const statement of splitSqlStatements(sqlText)) {
      results.push(await this.execute(statement))
    }

    return results
  }

  async createTable(name: string, columns: SQLCreateTableColumnInput[]) {
    assertIdentifier(name)

    const normalized = columns.map((column) => {
      assertIdentifier(column.name)
      if (!column.type?.trim()) {
        throw new Error(`Column ${column.name} requires a SQL type`)
      }

      return {
        ...column,
        type: column.type.trim(),
        nullable: column.nullable ?? true,
        primaryKey: column.primaryKey ?? false,
        autoIncrement: column.autoIncrement ?? false,
      }
    })

    const definitions = normalized.map((column) => {
      const parts = [
        this.quoteIdentifier(column.name),
        column.autoIncrement && /^int/i.test(column.type) ? 'SERIAL' : column.type,
      ]

      if (!column.nullable) {
        parts.push('NOT NULL')
      }

      if (column.defaultValue) {
        parts.push(`DEFAULT ${column.defaultValue}`)
      }

      return parts.join(' ')
    })

    const primaryKeys = normalized
      .filter((column) => column.primaryKey)
      .map((column) => this.quoteIdentifier(column.name))

    if (primaryKeys.length) {
      definitions.push(`PRIMARY KEY (${primaryKeys.join(', ')})`)
    }

    await this.client.query(
      `CREATE TABLE ${this.quoteIdentifier(this.schema)}.${this.quoteIdentifier(name)} (${definitions.join(', ')})`,
    )
  }

  async dropTable(name: string) {
    assertIdentifier(name)
    await this.client.query(`DROP TABLE ${this.quoteIdentifier(this.schema)}.${this.quoteIdentifier(name)}`)
  }

  async saveTableChanges(input: SQLSaveTableChangesInput) {
    const insertedRows = input.insertedRows ?? []
    const updatedRows = input.updatedRows ?? []
    const deletedRows = input.deletedRows ?? []
    const details = await this.getTableDetails(input.table)
    const writableColumns = details.columns.map((column) => column.name)
    const keyColumns = tableEditKeys(details, input)

    const write = async (sql: string, values: unknown[] = []) => {
      const result = await this.client.query(sql, values)
      requireSingleRow(result.rowCount)
    }
    await this.client.query('BEGIN')

    try {
      for (const row of insertedRows) {
        const keys = writableColumns.filter((column) => row[column] !== undefined)

        if (!keys.length) {
          await write(
            `INSERT INTO ${this.quoteIdentifier(this.schema)}.${this.quoteIdentifier(input.table)} DEFAULT VALUES`,
          )
          continue
        }

        const placeholders = keys.map((_, index) => `$${index + 1}`).join(', ')
        await write(
          `INSERT INTO ${this.quoteIdentifier(this.schema)}.${this.quoteIdentifier(input.table)} (${keys.map((key) => this.quoteIdentifier(key)).join(', ')}) VALUES (${placeholders})`,
          keys.map((key) => row[key]),
        )
      }

      for (const row of updatedRows) {
        const changeKeys = Object.keys(row.changes).filter((key) => row.changes[key] !== undefined)
        if (!changeKeys.length) continue

        const setClause = changeKeys.map((key, index) => `${this.quoteIdentifier(key)} = $${index + 1}`).join(', ')
        const where = this.buildWhereClause(row.original, keyColumns, changeKeys.length + 1)

        await write(
          `UPDATE ${this.quoteIdentifier(this.schema)}.${this.quoteIdentifier(input.table)} SET ${setClause} WHERE ${where.sql}`,
          [...changeKeys.map((key) => row.changes[key]), ...where.params],
        )
      }

      for (const row of deletedRows) {
        const where = this.buildWhereClause(row, keyColumns)
        await write(
          `DELETE FROM ${this.quoteIdentifier(this.schema)}.${this.quoteIdentifier(input.table)} WHERE ${where.sql}`,
          where.params,
        )
      }

      await this.client.query('COMMIT')
      return {
        inserted: insertedRows.length,
        updated: updatedRows.length,
        deleted: deletedRows.length,
      }
    } catch (error) {
      await this.client.query('ROLLBACK')
      throw error
    }
  }
}
