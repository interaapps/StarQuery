import { test } from 'node:test'
import assert from 'node:assert/strict'
import { environmentKey, workspaceDefaults } from '../src/services/workspace-environment.ts'

test('environment follows the workspace across sources but stays isolated by server and project', () => {
  const scope = { serverId: 'hosted', serverUrl: 'https://example.org', projectId: 'one' }
  const key = environmentKey(scope)
  assert.equal(environmentKey({ ...scope, sourceId: 'a' }), key)
  assert.notEqual(environmentKey({ ...scope, serverUrl: 'https://other.example.org' }), key)
  assert.notEqual(environmentKey({ ...scope, projectId: 'two' }), key)
  const local = { ...scope, serverId: 'local-computer', serverUrl: 'http://127.0.0.1:1234' }
  assert.equal(
    environmentKey(local),
    environmentKey({ ...local, serverUrl: 'http://127.0.0.1:9000' }),
  )
})

test('old source labels preserve production protection regardless of the order', () => {
  const legacy = {
    '["server","one","a"]': 'Staging',
    '["server","one","b"]': 'Production',
    '["server","one","c"]': 'Development',
    '["server","two","a"]': 'Development',
    '["server","two","b"]': 'Staging',
    invalid: 'Production',
  }
  const expected = { '["server","one"]': 'Production', '["server","two"]': 'Staging' }
  assert.deepEqual(workspaceDefaults(legacy), expected)
  assert.deepEqual(
    workspaceDefaults(Object.fromEntries(Object.entries(legacy).reverse())),
    expected,
  )
})
