import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { loadAppConfig } from '../config/app-config.ts'
import { MetaStore } from '../meta/store.ts'
import { resolveOpenIdUser } from './openid-user.ts'

const email = 'alex@example.com'
const identity = { sub: 'subject-A', email: 'Alex@Example.com', email_verified: true }

async function createStore(t: TestContext) {
  const store = new MetaStore(loadAppConfig({
    STARQUERY_META_DRIVER: 'sqlite',
    STARQUERY_META_SQLITE_PATH: ':memory:',
  }))
  await store.initialize()
  t.after(() => store.close())
  return store
}

test('new OpenID users need verified email and start without permissions', async (t) => {
  const store = await createStore(t)
  for (const verified of [false, undefined, 'true']) {
    assert.equal(await resolveOpenIdUser(store, { ...identity, email_verified: verified }), null)
  }
  assert.equal(await store.countUsers(), 0)
  const user = await resolveOpenIdUser(store, identity)
  assert.equal(user.email, email)
  assert.deepEqual(user.permissions, [])
  assert.equal((await resolveOpenIdUser(store, { sub: identity.sub, email }))?.id, user.id)
  assert.equal(await resolveOpenIdUser(store, { ...identity, sub: 'subject-B' }), null)
})

test('only one verified subject can link to an enabled local account', async (t) => {
  const store = await createStore(t)
  const user = await store.createUser({ name: 'Alex', email, permissions: ['*'] })
  assert.equal(await resolveOpenIdUser(store, { ...identity, email_verified: false }), null)
  const results = await Promise.all(['subject-A', 'subject-B'].map((sub) =>
    resolveOpenIdUser(store, { ...identity, sub }),
  ))
  assert.deepEqual(results.filter(Boolean).map((result) => result.id), [user.id])
  const updated = await store.updateUser(user.id, { disabled: true })
  assert.equal(updated.externalSubject, results.find(Boolean).externalSubject)
  assert.deepEqual(updated.permissions, ['*'])
  assert.equal(await resolveOpenIdUser(store, { ...identity, sub: updated.externalSubject }), null)
})

test('disabled local accounts remain unchanged', async (t) => {
  const store = await createStore(t)
  const user = await store.createUser({ name: 'Alex', email, disabled: true })
  assert.equal(await resolveOpenIdUser(store, identity), null)
  assert.deepEqual(await store.getUserById(user.id), user)
})
