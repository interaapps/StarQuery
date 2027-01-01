import { randomUUID } from 'node:crypto'
import { and, asc, eq, isNull } from 'drizzle-orm'
import type { MetaRepositoryContext } from './context.ts'

export type SavedSqlInput = { name: string; kind: 'view' | 'script'; query: string }
export type SavedSql = SavedSqlInput & { id: string; revision: string }

export class SavedSqlConflict extends Error {}

export function savedSqlRepository(context: MetaRepositoryContext, sourceId: string, userId: string | null) {
  const {
    db,
    schema: { savedSql: table },
  } = context
  const scope = and(eq(table.sourceId, sourceId), userId === null ? isNull(table.userId) : eq(table.userId, userId))
  const byId = (id: string) => and(scope, eq(table.id, id))
  const fields = { id: table.id, name: table.name, kind: table.kind, revision: table.revision }

  async function get(id: string): Promise<SavedSql | null> {
    const [row] = await db
      .select({ ...fields, query: table.query })
      .from(table)
      .where(byId(id))
      .limit(1)
    return row ?? null
  }

  return {
    get,
    async list(): Promise<Omit<SavedSql, 'query'>[]> {
      return db.select(fields).from(table).where(scope).orderBy(asc(table.name))
    },
    async save(input: SavedSqlInput, previous?: { id: string; revision: string }) {
      // A nullable user FK alone would allow duplicate names for unauthenticated local workspaces.
      const nameKey = (userId ?? 'local') + ':' + input.name.toLowerCase()
      const id = previous?.id ?? randomUUID()
      const revision = randomUUID()
      const values = { ...input, nameKey, revision }
      try {
        if (previous) {
          await db
            .update(table)
            .set(values)
            .where(and(byId(id), eq(table.revision, previous.revision)))
          const current = await get(id)
          if (!current) return null
          if (current.revision !== revision) throw new SavedSqlConflict('This entry changed. Reopen it or save a copy.')
        } else {
          await db.insert(table).values({ ...values, id, userId, sourceId })
        }
      } catch (error) {
        const cause = error instanceof Error ? (error.cause ?? error) : error
        if (
          cause instanceof Error &&
          (('code' in cause && cause.code === 'ER_DUP_ENTRY') ||
            cause.message.includes('UNIQUE constraint failed: saved_sql.'))
        ) {
          throw new SavedSqlConflict('An entry of this type already has that name.')
        }
        throw error
      }
      return { id, revision, ...input }
    },
    async remove(id: string, revision: string) {
      const current = await get(id)
      if (!current) return false
      await db.delete(table).where(and(byId(id), eq(table.revision, revision)))
      if (await get(id)) throw new SavedSqlConflict('This entry changed. Reopen it before deleting it.')
      return true
    },
  }
}
