import { and, eq } from 'drizzle-orm'
import type { MetaRepositoryContext } from './context.ts'

export type WorkflowRow = { id: string; projectId: string; revision: string; definition: string }
export function workflowRepository({ db, schema: { workflows: table } }: MetaRepositoryContext, projectId: string) {
  const scope = eq(table.projectId, projectId)
  const byId = (id: string) => and(scope, eq(table.id, id))
  const get = async (id: string): Promise<WorkflowRow | undefined> => {
    const [row] = await db.select().from(table).where(byId(id)).limit(1)
    return row
  }
  return {
    get,
    async list(): Promise<WorkflowRow[]> {
      return db.select().from(table).where(scope)
    },
    async insert(row: WorkflowRow) {
      await db.insert(table).values(row)
    },
    async replace(row: WorkflowRow, revision: string) {
      await db
        .update(table)
        .set(row)
        .where(and(byId(row.id), eq(table.revision, revision)))
      return (await get(row.id))?.revision === row.revision
    },
    async remove(id: string, revision: string) {
      await db.delete(table).where(and(byId(id), eq(table.revision, revision)))
      return !(await get(id))
    },
  }
}
