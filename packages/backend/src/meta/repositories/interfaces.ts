import { and, eq } from 'drizzle-orm'
import type { MetaRepositoryContext } from './context.ts'

export type InterfaceRow = {
  id: string
  projectId: string
  ownerId: string | null
  name: string
  publishedName: string | null
  revision: string
  access: string
  draft: string
  history: string
}

export function interfaceRepository({ db, schema: { interfaces: table } }: MetaRepositoryContext, projectId: string) {
  const scope = eq(table.projectId, projectId)
  const byId = (id: string) => and(scope, eq(table.id, id))

  async function get(id: string): Promise<InterfaceRow | undefined> {
    const [row] = await db.select().from(table).where(byId(id)).limit(1)
    return row
  }

  return {
    get,
    async list(): Promise<Omit<InterfaceRow, 'history' | 'draft'>[]> {
      const { id, ownerId, name, publishedName, revision, access } = table
      return db
        .select({
          id,
          ownerId,
          name,
          publishedName,
          revision,
          access,
          projectId: table.projectId,
        })
        .from(table)
        .where(scope)
    },
    async insert(row: InterfaceRow) {
      await db.insert(table).values(row)
    },
    async replace(row: InterfaceRow, previous: string) {
      await db
        .update(table)
        .set(row)
        .where(and(byId(row.id), eq(table.revision, previous)))
      return (await get(row.id))?.revision === row.revision
    },
    async remove(id: string, revision: string) {
      await db.delete(table).where(and(byId(id), eq(table.revision, revision)))
      return !(await get(id))
    },
  }
}
