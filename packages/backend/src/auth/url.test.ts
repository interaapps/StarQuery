import test from 'node:test'
import assert from 'node:assert/strict'
import { loadAppConfig } from '../config/app-config.ts'
import { getAppBaseUrl, resolveSafeReturnTo } from './url.ts'
import type { AuthenticatedRequest } from './request.ts'

function createRequest(protocol = 'http', host = 'localhost:3000') {
  return {
    protocol,
    get(header: string) {
      return header.toLowerCase() === 'host' ? host : undefined
    },
  } as AuthenticatedRequest
}

test('getAppBaseUrl prefers configured publicUrl over request headers', () => {
  const config = loadAppConfig({ STARQUERY_PUBLIC_URL: 'https://app.example.com/' })
  const req = createRequest('http', 'evil.example.com')

  assert.equal(getAppBaseUrl(config, req), 'https://app.example.com/')
})

test('resolveSafeReturnTo allows relative paths on the same origin', () => {
  const config = loadAppConfig({ STARQUERY_PUBLIC_URL: 'https://app.example.com/' })
  const req = createRequest()

  assert.equal(resolveSafeReturnTo(config, req, '/workspaces/demo'), 'https://app.example.com/workspaces/demo')
})

test('resolveSafeReturnTo rejects external redirect targets', () => {
  const config = loadAppConfig({ STARQUERY_PUBLIC_URL: 'https://app.example.com/' })
  const req = createRequest()

  assert.throws(
    () => resolveSafeReturnTo(config, req, 'https://evil.example.com/steal'),
    /same origin/u,
  )
})
