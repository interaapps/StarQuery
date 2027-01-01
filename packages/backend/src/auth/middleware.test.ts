import test from 'node:test'
import assert from 'node:assert/strict'
import { loadAppConfig } from '../config/app-config.ts'
import type { AppContext } from '../app-context.ts'
import type { AuthenticatedRequest } from './request.ts'
import { authenticateRequest } from './middleware.ts'
import { hashAuthToken } from './tokens.ts'

function createContext(overrides: Partial<AppContext['config']> = {}, metaStoreOverrides: Partial<AppContext['metaStore']> = {}) {
  return {
    config: {
      ...loadAppConfig({}),
      ...overrides,
    },
    metaStore: {
      getAuthTokenByHash: async () => null,
      deleteAuthToken: async () => undefined,
      getUserWithRoles: async () => null,
      updateAuthTokenLastUsed: async () => undefined,
      countUsers: async () => 0,
      ...metaStoreOverrides,
    },
  } as unknown as AppContext
}

function createRequest(token?: string) {
  return {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  } as AuthenticatedRequest
}

test('authenticateRequest grants full local access when auth is disabled', async () => {
  const context = createContext(loadAppConfig({ STARQUERY_MODE: 'local' }))
  const req = createRequest()

  const auth = await authenticateRequest(context, req)

  assert.equal(auth.kind, 'local')
  assert.deepEqual(auth.permissions, ['*'])
})

async function assertRejectedExpiry(expiresAt: string) {
  const deletions: string[] = []
  const rawToken = 'expired-token'
  const context = createContext(
    {},
    {
      getAuthTokenByHash: async (tokenHash: string) =>
        tokenHash === hashAuthToken(rawToken)
          ? {
              id: 'token-1',
              userId: 'user-1',
              kind: 'session',
              name: 'Expired',
              tokenPrefix: 'expired',
              tokenHash,
              storage: 'local',
              expiresAt,
              lastUsedAt: null,
              createdAt: '2000-01-01T00:00:00.000Z',
            }
          : null,
      deleteAuthToken: async (tokenId: string) => {
        deletions.push(tokenId)
      },
    },
  )
  const req = createRequest(rawToken)

  const auth = await authenticateRequest(context, req)

  assert.equal(auth.kind, 'anonymous')
  assert.deepEqual(deletions, ['token-1'])
}

test('expired and malformed token dates fail closed', async () => {
  await assertRejectedExpiry('2000-01-01T00:00:00.000Z')
  await assertRejectedExpiry('invalid date')
})
