import test from 'node:test'
import assert from 'node:assert/strict'
import { loadAppConfig } from '../config/app-config.ts'
import { createOriginPolicy } from './cors.ts'

const host = '127.0.0.1:3000'

test('hosted CORS accepts the public origin and explicit wildcard', () => {
  const config = loadAppConfig({ STARQUERY_PUBLIC_URL: 'https://app.example.com/' })
  const allowed = createOriginPolicy(config)
  assert.equal(allowed('https://app.example.com', host), true)
  assert.equal(allowed('https://other.example.com', host), false)
  assert.equal(createOriginPolicy({ ...config, corsAllowedOrigins: ['*'] })('https://other.example.com', host), true)
})

test('local access requires a loopback host and ignores hosted wildcard settings', () => {
  const allowed = createOriginPolicy(loadAppConfig({
    STARQUERY_MODE: 'local',
    STARQUERY_CORS_ALLOWED_ORIGINS: '*,http://localhost:5173',
    STARQUERY_PUBLIC_URL: 'https://app.example.com',
  }))
  assert.equal(allowed(undefined, host), true)
  assert.equal(allowed(`http://${host}`, host), true)
  assert.equal(allowed('http://localhost:5173', host), true)
  assert.equal(allowed('http://[::1]:3000', '[::1]:3000'), true)
  assert.equal(allowed(undefined, 'other.example.com'), false)
  for (const origin of ['null', 'file://', 'https://app.example.com', 'http://localhost:5174', 'invalid']) {
    assert.equal(allowed(origin, host), false, origin)
  }
})

test('the packaged desktop app can opt into the Electron file origin', () => {
  const allowed = createOriginPolicy(loadAppConfig({ STARQUERY_MODE: 'local', STARQUERY_CORS_ALLOWED_ORIGINS: 'file://' }))
  assert.equal(allowed('file://', host), true)
  assert.equal(allowed('null', host), false)
})
