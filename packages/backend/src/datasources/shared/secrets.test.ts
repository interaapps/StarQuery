import test from 'node:test'
import assert from 'node:assert/strict'
import { REDACTED_PASSWORD, mergeDataSourceConfig, sanitizeDataSourceRecord } from './secrets.ts'

const source = {
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  id: 'source-1',
  projectId: 'project-1',
  name: 'warehouse',
  type: 'mysql',
  position: 0,
  config: {
    host: 'db.internal',
    port: 3306,
    user: 'app',
    password: 'database-secret',
    database: 'warehouse',
    ssh: {
      enabled: true,
      host: 'bastion.internal',
      port: 22,
      username: 'tunnel',
      authMethod: 'password',
      password: 'ssh-secret',
    },
    tls: {
      mode: 'verify-full',
      clientKeyPassphrase: 'tls-secret',
    },
  },
} as const

test('sanitizeDataSourceRecord redacts nested SSH and TLS secrets', () => {
  const sanitized = sanitizeDataSourceRecord(source)

  assert.equal(sanitized.config.password, REDACTED_PASSWORD)
  assert.equal((sanitized.config.ssh as Record<string, unknown>).password, REDACTED_PASSWORD)
  assert.equal((sanitized.config.tls as Record<string, unknown>).clientKeyPassphrase, REDACTED_PASSWORD)
})

test('a saved MongoDB URI stays private and can be replaced with host settings', () => {
  const uri = 'mongodb://reader:database-secret@mongo.internal/warehouse'
  const mongo = { ...source, type: 'mongodb' as const, config: { uri } }
  const sanitized = sanitizeDataSourceRecord(mongo)
  assert.equal(sanitized.config.uri, REDACTED_PASSWORD)
  assert.equal(mergeDataSourceConfig(mongo, 'mongodb', sanitized.config).uri, uri)
  assert.equal(mergeDataSourceConfig(mongo, 'mongodb', { uri: '', host: 'mongo' }).uri, '')
})

test('mergeDataSourceConfig preserves redacted nested secrets while applying other changes', () => {
  const merged = mergeDataSourceConfig(
    source,
    'mysql',
    {
      host: 'db.internal',
      port: 3307,
      ssh: {
        enabled: true,
        host: 'bastion.internal',
        port: 22,
        username: 'tunnel',
        authMethod: 'password',
        password: REDACTED_PASSWORD,
      },
      tls: {
        mode: 'verify-ca',
        clientKeyPassphrase: REDACTED_PASSWORD,
      },
    },
  )

  assert.equal(merged.port, 3307)
  assert.equal((merged.ssh as Record<string, unknown>).password, 'ssh-secret')
  assert.equal((merged.tls as Record<string, unknown>).clientKeyPassphrase, 'tls-secret')
  assert.equal((merged.tls as Record<string, unknown>).mode, 'verify-ca')
})
