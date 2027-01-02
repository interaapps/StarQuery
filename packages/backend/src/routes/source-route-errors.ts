import type { Response } from 'express'

type SourceErrorResponse = {
  error: string
  details?: string[]
}

function getErrorCandidate(error: unknown) {
  return error && typeof error === 'object' ? (error as Record<string, unknown>) : {}
}

function getStringValue(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

// Drizzle wraps driver errors and includes the SQL and parameters in its own
// message. Inspect only the underlying error and never return or log those values.
function driverError(error: unknown) {
  let candidate = getErrorCandidate(error)
  for (let i = 0; i < 5 && candidate.cause instanceof Object; i++) {
    candidate = getErrorCandidate(candidate.cause)
  }
  return candidate
}

export function isUniqueConstraintError(error: unknown) {
  const { code, errcode, errno, sqlMessage, message } = driverError(error)
  return (
    code === 'ER_DUP_ENTRY' ||
    errno === 1062 ||
    code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    code === 'SQLITE_CONSTRAINT_PRIMARYKEY' ||
    errcode === 2067 ||
    errcode === 1555 ||
    /^(duplicate entry|unique constraint failed)/i.test(String(sqlMessage ?? message ?? ''))
  )
}

export function sendSourceSaveError(res: Response, error: unknown, name: string) {
  if (isUniqueConstraintError(error))
    return res
      .status(409)
      .json({
        error: `A datasource named “${name}” already exists in this workspace. Choose another name.`,
      })

  const { code, errcode } = driverError(error)
  const sqliteCode = typeof errcode === 'number' ? errcode & 255 : undefined
  if (code === 'SQLITE_BUSY' || code === 'SQLITE_LOCKED' || sqliteCode === 5 || sqliteCode === 6)
    return res
      .status(503)
      .json({ error: 'The workspace database is busy. Wait a moment and try saving again.' })
  if (code === 'SQLITE_READONLY' || sqliteCode === 8 || code === 'ER_OPTION_PREVENTS_STATEMENT')
    return res
      .status(500)
      .json({ error: 'The workspace database is read-only. Check its write permissions.' })
  if (code === 'SQLITE_FULL' || sqliteCode === 13 || code === 'ER_RECORD_FILE_FULL')
    return res.status(507).json({ error: 'The workspace database is out of space.' })
  if (code === 'ER_DATA_TOO_LONG' || code === 'ER_NET_PACKET_TOO_LARGE')
    return res
      .status(413)
      .json({
        error:
          'The datasource exceeds the workspace storage limit. Shorten the name or reduce the configuration size.',
      })
  if (
    code === 'ER_NO_REFERENCED_ROW_2' ||
    code === 'SQLITE_CONSTRAINT_FOREIGNKEY' ||
    errcode === 787
  )
    return res
      .status(409)
      .json({ error: 'This workspace no longer exists. Refresh the workspace list.' })

  const safeCode =
    typeof code === 'string' && /^(?:ER_|SQLITE_|ERR_SQLITE_)[A-Z_]{1,60}$/.test(code)
      ? code
      : undefined
  console.error('Datasource save failed', safeCode ?? 'Unknown database error', sqliteCode ?? '')
  return res
    .status(500)
    .json({
      error:
        'Could not save to the workspace database. Check the server logs.' +
        (safeCode ? ' (' + safeCode + ')' : ''),
    })
}

export function getSourceErrorResponse(error: unknown, fallback: string): SourceErrorResponse {
  const candidate = getErrorCandidate(error)

  const primaryMessage =
    getStringValue(candidate.sqlMessage) ??
    getStringValue(candidate.detail) ??
    getStringValue(candidate.message) ??
    fallback

  const details = [
    getStringValue(candidate.code),
    getStringValue(candidate.errno),
    getStringValue(candidate.sqlState),
    getStringValue(candidate.hint),
    getStringValue(candidate.where),
  ].filter(
    (value, index, values): value is string => value !== null && values.indexOf(value) === index,
  )

  return details.length ? { error: primaryMessage, details } : { error: primaryMessage }
}

export function sendSourceError(res: Response, error: unknown, fallback: string, status = 400) {
  res
    .status(status)
    .json(status >= 500 ? { error: fallback } : getSourceErrorResponse(error, fallback))
}
