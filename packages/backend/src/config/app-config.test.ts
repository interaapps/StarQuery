import test from 'node:test'
import assert from 'node:assert/strict'
import { loadAppConfig, requestLimitBytes, resolveConfig } from './app-config.ts'

test('mode overrides select matching defaults before applying explicit settings', () => {
  const local = resolveConfig({ mode: 'local' }, {})
  assert.equal(local.host, '127.0.0.1')
  assert.equal(local.metaStore.driver, 'sqlite')
  assert.equal(local.auth.enabled, false)
  assert.equal(requestLimitBytes(local.requestBodyLimit), 100 * 1024 ** 2)
  assert.equal(requestLimitBytes('1.5 KB'), 1536)
  assert.equal(requestLimitBytes('500'), 500)
  assert.equal(loadAppConfig({}).auth.enabled, true)
  assert.equal(loadAppConfig({}).host, '127.0.0.1')
  assert.equal(loadAppConfig({ HOST: '0.0.0.0' }).host, '0.0.0.0')
})

test('invalid security settings fail at startup', () => {
  assert.throws(() => resolveConfig({ auth: { enabled: false } }, {}), /authentication/)
  assert.throws(() => loadAppConfig({ STARQUERY_MODE: 'locall' }), /STARQUERY_MODE/)
  assert.throws(() => loadAppConfig({ STARQUERY_META_DRIVER: 'invalid' }), /STARQUERY_META_DRIVER/)
  assert.throws(() => loadAppConfig({ STARQUERY_AUTH_RATE_LIMIT_WINDOW_MS: '0' }), /positive integer/)
  assert.throws(() => loadAppConfig({ STARQUERY_AUTH_OIDC_STATE_TTL_MINUTES: 'invalid' }), /positive integer/)
  for (const size of ['0', 'unlimited', '-1gb', '5x']) {
    assert.throws(() => requestLimitBytes(size), /STARQUERY_REQUEST_BODY_LIMIT/)
  }
})

test('MySQL metadata rejects invalid TLS modes', () => {
  assert.throws(() => loadAppConfig({ STARQUERY_META_MYSQL_TLS: 'typo' }), /STARQUERY_META_MYSQL_TLS/)
  assert.equal(loadAppConfig({ STARQUERY_META_MYSQL_TLS: 'verify-full' }).metaStore.mysql.tlsMode, 'verify-full')
})
