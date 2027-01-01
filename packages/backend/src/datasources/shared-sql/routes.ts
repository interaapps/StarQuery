import { TableEditConflict } from '../../adapters/database/sql/shared/table-edits.ts'
import { tableBackup } from './backup.ts'
import { SqlSessions, checkPageSize } from './sessions.ts'
import { administer } from './administration.ts'
import { adminPermissionTargets, hasAnyPermission } from '../../auth/permissions.ts'
import type { DataSourceRecord } from '../../meta/types.ts'
import { bindStatements, RunningQuery } from './execution.ts'
import type { Express, Response } from 'express'
import type { AppContext } from '../../app-context.ts'
import type { AuthenticatedRequest } from '../../auth/request.ts'
import { getRequestAuth, requirePermission } from '../../auth/middleware.ts'
import { dataSourceReadPermissionTargets, dataSourceWritePermissionTargets } from '../../auth/permissions.ts'
import type {
  SQLCreateTableColumnInput,
  SQLSaveTableChangesInput,
} from '../../adapters/database/sql/default-sql-adapter/DefaultSQLAdapter.ts'
import { normalizeWhereClause } from '../../adapters/database/sql/shared/where-clause.ts'
import { getDataSourceDefinition, isSqlDataSourceType } from '../registry.ts'
import { handleSavedSql } from './saved-sql.ts'
import { withSqlAdapter } from './adapter.ts'
import { getSourceErrorResponse, sendSourceError } from '../../routes/source-route-errors.ts'
import { requireSource } from '../../routes/sources/shared.ts'

type SqlCapability = 'sqlQuery' | 'tableBrowser' | 'dataEditor' | 'schemaEditor'

async function requireSqlSource(
  context: AppContext,
  req: AuthenticatedRequest,
  res: Response,
  capability: SqlCapability,
) {
  const source = await requireSource(context, req.params.projectId, req.params.sourceId, res)
  if (!source) return null

  // Raw SQL (including user-supplied expressions) can have side effects in any dialect.
  const browsing = capability === 'tableBrowser' && !req.query.where
  const targets = browsing ? dataSourceReadPermissionTargets : dataSourceWritePermissionTargets
  if (!requirePermission(req, res, targets(source.projectId, source.id))) return null

  if (!isSqlDataSourceType(source.type) || !getDataSourceDefinition(source.type).capabilities[capability]) {
    res.status(400).json({ error: `Datasource type ${source.type} does not support this SQL operation` })
    return null
  }

  return source
}

export function registerSqlSourceRoutes(app: Express, context: AppContext) {
  const savedPath = '/api/projects/:projectId/sources/:sourceId/saved-sql'
  const savedSql = async (req: AuthenticatedRequest, res: Response) => {
    const source = await requireSqlSource(context, req, res, 'sqlQuery')
    if (!source) return
    const auth = getRequestAuth(req)
    const userId = auth.kind === 'local' ? null : auth.user.id
    await handleSavedSql(req, res, context.metaStore.savedSql(source.id, userId))
  }
  app.route(savedPath).get(savedSql).post(savedSql)
  app
    .route(savedPath + '/:entryId')
    .get(savedSql)
    .put(savedSql)
    .delete(savedSql)

  app.get('/api/projects/:projectId/sources/:sourceId/tables', async (req, res) => {
    const source = await requireSqlSource(context, req, res, 'tableBrowser')
    if (!source) return

    res.json(await withSqlAdapter(source, context, async (adapter) => adapter.getTables()))
  })

  app.get('/api/projects/:projectId/sources/:sourceId/tables/:table', async (req, res) => {
    const source = await requireSqlSource(context, req, res, 'tableBrowser')
    if (!source) return

    res.json(await withSqlAdapter(source, context, async (adapter) => adapter.getTableDetails(req.params.table)))
  })

  app.get('/api/projects/:projectId/sources/:sourceId/tables/:table/rows', async (req, res) => {
    const source = await requireSqlSource(context, req, res, 'tableBrowser')
    if (!source) return

    const page = Number(req.query.page ?? '1')
    const pageSize = Number(req.query.pageSize ?? '50')
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 1000) {
      res.status(400).json({ error: 'Use a positive page number and a page size between 1 and 1000' })
      return
    }

    const sortBy = typeof req.query.sortBy === 'string' ? req.query.sortBy : undefined
    const sortDirection = req.query.sortDirection === 'desc' ? 'desc' : 'asc'

    try {
      const where = typeof req.query.where === 'string' ? normalizeWhereClause(req.query.where) : undefined
      res.json(
        await withSqlAdapter(source, context, async (adapter) =>
          adapter.getTableRows({
            table: req.params.table,
            page,
            pageSize,
            sortBy,
            sortDirection,
            where,
          }),
        ),
      )
    } catch (error) {
      sendSourceError(res, error, 'Unable to load table rows', 400)
    }
  })

  app.post('/api/projects/:projectId/sources/:sourceId/tables', async (req, res) => {
    const source = await requireSqlSource(context, req, res, 'schemaEditor')
    if (!source) return

    const { name, columns } = (req.body ?? {}) as {
      name?: string
      columns?: SQLCreateTableColumnInput[]
    }

    if (typeof name !== 'string' || !name.trim() || !Array.isArray(columns)) {
      res.status(400).json({ error: 'Table name and columns are required' })
      return
    }

    try {
      await withSqlAdapter(source, context, async (adapter) => adapter.createTable(name.trim(), columns))
      res.status(201).json({ ok: true })
    } catch (error) {
      sendSourceError(res, error, 'The table could not be created')
    }
  })

  app.delete('/api/projects/:projectId/sources/:sourceId/tables/:table', async (req, res) => {
    const source = await requireSqlSource(context, req, res, 'schemaEditor')
    if (!source) return

    try {
      await withSqlAdapter(source, context, async (adapter) => adapter.dropTable(req.params.table))
      res.json({ ok: true })
    } catch (error) {
      sendSourceError(res, error, 'The table could not be dropped')
    }
  })

  app.post('/api/projects/:projectId/sources/:sourceId/tables/:table/save', async (req, res) => {
    const source = await requireSqlSource(context, req, res, 'dataEditor')
    if (!source) return

    const payload = req.body as Omit<SQLSaveTableChangesInput, 'table'>

    try {
      res.json(
        await withSqlAdapter(source, context, async (adapter) =>
          adapter.saveTableChanges({
            table: req.params.table,
            primaryKeys: payload.primaryKeys,
            insertedRows: payload.insertedRows,
            updatedRows: payload.updatedRows,
            deletedRows: payload.deletedRows,
          }),
        ),
      )
    } catch (error) {
      sendSourceError(res, error, 'The table changes could not be saved', error instanceof TableEditConflict ? 409 : 400)
    }
  })

  const sessions = new SqlSessions()
  app.locals.sqlSessions = sessions
  function owner(req: AuthenticatedRequest, source: DataSourceRecord) {
    const auth = getRequestAuth(req)
    return JSON.stringify([auth.kind, auth.token?.id, auth.user?.id, source.projectId, source.id, source.updatedAt])
  }
  function canAdmin(req: AuthenticatedRequest, source: DataSourceRecord) {
    const auth = getRequestAuth(req)
    return (
      !!context.config.sqlAdmin &&
      ['postgres', 'mysql'].includes(source.type) &&
      (auth.kind === 'local' || hasAnyPermission(auth.permissions, adminPermissionTargets('users', 'write')))
    )
  }
  const path = '/api/projects/:projectId/sources/:sourceId/query'
  app.get(`${path}/capabilities`, async (req, res) => {
    const source = await requireSqlSource(context, req, res, 'sqlQuery')
    if (source) res.json({ admin: canAdmin(req, source) })
  })
  app.post(`${path}/backup`, async (req, res) => {
    const source = await requireSqlSource(context, req, res, 'sqlQuery')
    if (!source) return
    try {
      res
        .set('Cache-Control', 'no-store')
        .json(await withSqlAdapter(source, context, (db) => tableBackup(db, source, req.body ?? {})))
    } catch (e) {
      sendSourceError(res, e, 'Backup failed')
    }
  })
  app.post(`${path}/admin`, async (req, res) => {
    const source = await requireSqlSource(context, req, res, 'sqlQuery')
    if (!source) return
    if (!canAdmin(req, source)) {
      res.status(403).json({ error: 'Database administration is not enabled for this account and source' })
      return
    }
    try {
      res.json(await withSqlAdapter(source, context, (db) => administer(db, source, req.body ?? {})))
    } catch (e) {
      sendSourceError(res, e, 'Administration failed')
    }
  })
  app.post(`${path}/transaction`, async (req, res) => {
    const source = await requireSqlSource(context, req, res, 'sqlQuery')
    if (!source) return
    const { transactionId, action, name } = req.body ?? {}
    try {
      res.json(await sessions.transaction(source, context, owner(req, source), action, transactionId, name))
    } catch (e) {
      res.status(400).json({
        ...getSourceErrorResponse(e, 'Transaction failed'),
        transactionClosed: !sessions.has(transactionId, owner(req, source)),
      })
    }
  })
  app.post(`${path}/page`, async (req, res) => {
    const source = await requireSqlSource(context, req, res, 'sqlQuery')
    if (!source) return
    const { pageId, page, pageSize, release } = req.body ?? {}
    const scope = owner(req, source)
    if (release === true) {
      sessions.release(pageId, scope)
      res.sendStatus(204)
      return
    }
    try {
      res.json(sessions.page(pageId, scope, page, checkPageSize(pageSize)))
    } catch (e) {
      sendSourceError(res, e, 'Unable to retrieve page')
    }
  })
  const running = new Map<string, RunningQuery>()
  function queryKey(req: AuthenticatedRequest) {
    const auth = getRequestAuth(req)
    const id = req.body?.queryId
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{12,100}$/.test(id)) return
    return JSON.stringify([
      auth.kind,
      auth.kind === 'local' ? null : auth.user.id,
      req.params.projectId,
      req.params.sourceId,
      id,
    ])
  }
  app.post('/api/projects/:projectId/sources/:sourceId/query/cancel', async (req, res) => {
    const source = await requireSqlSource(context, req, res, 'sqlQuery')
    if (!source) return
    const job = running.get(queryKey(req) ?? '')
    if (!job) {
      res.status(404).json({ error: 'Query is no longer active' })
      return
    }
    try {
      await job.cancel()
      res.json({ ok: true })
    } catch (error) {
      sendSourceError(res, error, 'Unable to interrupt the query')
    }
  })

  app.post('/api/projects/:projectId/sources/:sourceId/query', async (req, res) => {
    const source = await requireSqlSource(context, req, res, 'sqlQuery')
    if (!source) return

    const query = req.body?.query
    if (typeof query !== 'string' || !query.trim()) {
      res.status(400).json({ error: 'Query is required' })
      return
    }

    const key = queryKey(req)
    if (req.body.queryId !== undefined && !key) {
      res.status(400).json({ error: 'Invalid query ID' })
      return
    }
    if (key && running.has(key)) {
      res.status(409).json({ error: 'Duplicate query ID' })
      return
    }
    let statements
    try {
      if (req.body.pageSize !== undefined) checkPageSize(req.body.pageSize)
      statements = bindStatements(query, source.type, req.body.parameters)
    } catch (error) {
      res.status(400).json({ error: (error as Error).message })
      return
    }
    const job = new RunningQuery(!!req.body.pageSize)
    if (key) running.set(key, job)
    const disconnect = () => {
      if (!res.writableEnded && key) void job.cancel().catch(() => undefined)
    }
    res.once('close', disconnect)
    try {
      const scope = owner(req, source)
      const results =
        req.body.transactionId !== undefined
          ? await sessions.run(req.body.transactionId, scope, job, statements, source.type)
          : await withSqlAdapter(source, context, async (adapter) => job.run(adapter, statements))
      const response = req.body.pageSize ? sessions.snapshot(results, scope, req.body.pageSize, job.encoded) : results
      res
        .set('Cache-Control', 'no-store')
        .json({ results: response, ...(req.body.pageSize && { durations: job.durations }) })
    } catch (error) {
      const transactionClosed = !!req.body.transactionId && !sessions.has(req.body.transactionId, owner(req, source))
      if (job.stopped && job.interrupt)
        res.status(409).json({ error: 'Query cancelled', cancelled: true, transactionClosed })
      else {
        const cause = error as { position?: string; statement?: number; lineNumber?: number }
        res.status(400).json({
          ...getSourceErrorResponse(error, 'The SQL query could not be executed'),
          transactionClosed,
          statement: cause.statement ?? job.statement,
          position: Number(cause.position) || undefined,
          line: cause.lineNumber,
        })
      }
    } finally {
      res.off('close', disconnect)
      if (key) running.delete(key)
    }
  })
}
