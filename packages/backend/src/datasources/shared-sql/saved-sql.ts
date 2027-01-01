import type { Request, Response } from 'express'
import { splitSqlStatements } from '../../adapters/database/sql/shared/sql-statements.ts'
import { SavedSqlConflict, type savedSqlRepository } from '../../meta/repositories/saved-sql-repository.ts'

// This is a format check for the editor. Even SELECT may have side effects, so
// opening a definition never grants permission to execute its SQL.
export function isViewQuery(query: string) {
  const statements = splitSqlStatements(query)
  if (statements.length !== 1) return false

  const tokens = statements[0].matchAll(
    /--[^\r\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|[\w$]+|[^\s]/g,
  )
  let depth = 0
  let started = false
  let select = false
  for (const [token] of tokens) {
    if (token.startsWith('/*!')) return false
    if (token.startsWith('--') || token.startsWith('/*')) continue
    const word = token.toUpperCase()
    if (!started) {
      if (word !== 'SELECT' && word !== 'WITH') return false
      started = true
    }
    if (['INSERT', 'UPDATE', 'DELETE', 'MERGE', 'INTO'].includes(word)) return false
    if (word === '(') depth++
    if (word === ')') depth--
    if (depth < 0) return false
    if (depth === 0 && word === 'SELECT') select = true
  }
  return select && depth === 0
}

export async function handleSavedSql(req: Request<Record<string, string>>, res: Response, repository: ReturnType<typeof savedSqlRepository>) {
  const id = req.params.entryId
  const missing = () => res.status(404).json({ error: 'Saved SQL not found' })
  if (req.method === 'GET' || req.method === 'HEAD') {
    const result = id ? await repository.get(id) : await repository.list()
    return result ? res.json(result) : missing()
  }

  const { name, kind, query, revision } = req.body ?? {}
  if (id && (typeof revision !== 'string' || !revision)) {
    return res.status(400).json({ error: 'Revision is required' })
  }
  try {
    if (req.method === 'DELETE') {
      return (await repository.remove(id, revision)) ? res.sendStatus(204) : missing()
    }
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) {
      return res.status(400).json({ error: 'Enter a name between 1 and 120 characters.' })
    }
    if ((kind !== 'script' && kind !== 'view') || typeof query !== 'string' || !query.trim()) {
      return res.status(400).json({ error: 'Choose a type and enter SQL.' })
    }
    // Keep saved definitions portable to MySQL MEDIUMTEXT.
    if (Buffer.byteLength(query) > 0xffffff) {
      return res.status(413).json({ error: 'Saved SQL must be smaller than 16 MiB.' })
    }
    if (kind === 'view' && !isViewQuery(query)) {
      return res
        .status(400)
        .json({ error: 'A virtual view requires a single SELECT query, optionally starting with WITH.' })
    }
    const result = await repository.save({ name: name.trim(), kind, query }, id ? { id, revision } : undefined)
    return result ? res.status(id ? 200 : 201).json(result) : missing()
  } catch (error) {
    if (error instanceof SavedSqlConflict) return res.status(409).json({ error: error.message })
    throw error
  }
}
