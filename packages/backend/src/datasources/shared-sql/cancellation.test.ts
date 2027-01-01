import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { createRawAuthToken } from '../../auth/tokens.ts'
import { startBackendServer } from '../../server.ts'
import { buildProjectAccessPermissions } from '../../routes/project-user-access.ts'

test('only the submitting account can interrupt an active query, and IDs are released afterwards', async (t) => {
  const { url, metaStore, close } = await startBackendServer(
    { auth: { enabled: true } },
    {
      STARQUERY_MODE: 'local',
      HOST: '127.0.0.1',
      PORT: '0',
      STARQUERY_META_DRIVER: 'sqlite',
      STARQUERY_META_SQLITE_PATH: ':memory:',
    },
  )
  t.after(() => close())
  const [project] = await metaStore.listProjects()
  const source = await metaStore.createDataSource({
    projectId: project.id,
    type: 'sqlite',
    name: 'Test',
    config: { filePath: ':memory:' },
  })
  const endpoint = url + '/api/projects/' + project.id + '/sources/' + source.id + '/query'
  async function writer(name: string) {
    const user = await metaStore.createUser({
      name,
      email: name + '@example.com',
      permissions: buildProjectAccessPermissions(project.id, 'write'),
    })
    const token = createRawAuthToken()
    await metaStore.createAuthToken({
      userId: user.id,
      kind: 'session',
      storage: 'session',
      name: 'Test',
      tokenPrefix: token.prefix,
      tokenHash: token.hash,
    })
    return (query?: string) =>
      fetch(endpoint + (query ? '' : '/cancel'), {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token.raw, 'content-type': 'application/json' },
        body: JSON.stringify({ queryId: 'test-cancellation-123', query }),
      })
  }
  const owner = await writer('owner')
  const other = await writer('other')
  const pending = owner(
    'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<100000000) SELECT sum(i) FROM n',
  )
  await delay(120)
  assert.equal((await other()).status, 404)
  assert.equal((await owner('SELECT 2')).status, 409)
  assert.equal((await owner()).status, 200)
  const response = await pending
  assert.equal(response.status, 409)
  assert.partialDeepStrictEqual(await response.json(), { cancelled: true })
  assert.equal((await owner()).status, 404)
  assert.equal((await owner('SELECT 1')).status, 200)
})
