import type { MetaStore } from '../meta/store.ts'
import type { UserRecord } from '../meta/types.ts'

type OpenIdClaims = {
  sub?: unknown
  email?: unknown
  email_verified?: unknown
  name?: unknown
  preferred_username?: unknown
}

function claimText(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

export async function resolveOpenIdUser(store: MetaStore, claims?: OpenIdClaims): Promise<UserRecord | null> {
  const subject = claims?.sub
  const email = claimText(claims?.email).toLowerCase()
  if (typeof subject !== 'string' || !subject.trim() || !email) return null

  // Subjects are opaque and case-sensitive, even with a case-insensitive MySQL collation.
  const linked = await store.getUserByExternalSubject('openid', subject)
  if (linked) return !linked.disabled && linked.externalSubject === subject ? linked : null

  if (claims.email_verified !== true) return null
  const name = claimText(claims.name) || claimText(claims.preferred_username) || email
  const existing = await store.getUserByEmail(email)
  if (!existing) {
    return store.createUser({ email, name, authProvider: 'openid', externalSubject: subject })
  }

  if (existing.disabled || existing.email !== email || existing.externalSubject !== null) return null
  return store.linkOpenIdUser(existing.id, email, subject, name)
}
