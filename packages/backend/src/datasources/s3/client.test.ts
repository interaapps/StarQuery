import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import * as minio from 'minio'

test('MinIO signs object URLs with response options in both module formats', async () => {
  const commonjs = createRequire(import.meta.url)('minio') as typeof minio
  for (const { Client } of [commonjs, minio]) {
    const client = new Client({
      endPoint: '127.0.0.1',
      region: 'us-east-1',
      accessKey: 'example',
      secretKey: 'test-only',
    })
    const url = new URL(await client.presignedGetObject('test-bucket', 'a b.txt', 60, {
      'response-content-type': 'text/plain',
    }))
    assert.equal(url.pathname, '/test-bucket/a%20b.txt')
    assert.equal(url.searchParams.get('response-content-type'), 'text/plain')
  }
})
