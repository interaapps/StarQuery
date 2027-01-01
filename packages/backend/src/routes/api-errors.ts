import type { ErrorRequestHandler } from 'express'

const requestErrors = new Map([
  [400, 'Invalid request. Check the URL and JSON body.'],
  [413, 'Request body exceeds the allowed size.'],
  [415, 'Unsupported request encoding.'],
])

export const handleApiError: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) return next(error)

  const message = requestErrors.get(error?.status)
  if (message) {
    res.status(error.status).json({ error: message })
    return
  }

  // Driver errors can include SQL parameters, credentials and connection URLs.
  console.error('Unhandled API error', req.method, req.route?.path, error?.name)
  res.status(500).json({ error: 'The server could not complete the request.' })
}
