import assert from 'node:assert/strict'
import test from 'node:test'
import { numericInput, tableDraft } from '../src/datasources/shared-sql/table-draft.ts'
import { setSSRHandler } from '@vueuse/core'
import { nextTick } from 'vue'

test('formatting grid cells never changes original timestamp and BIGINT keys', () => {
  const row = { id: '9007199254740993', ts: '2026-01-02 12:34:56.000', label: 'old' }
  const draft = tableDraft('1', row, Object.keys(row).map((field) => ({ field })), ['ts', 'id'], () => 'formatted')
  assert.deepEqual(draft.original, { ...row, label: 'formatted' })
  draft.values.ts = 'changed'
  assert.equal(draft.original.ts, row.ts)
  assert.equal(numericInput(row.id), row.id)
  assert.equal(numericInput('12.5'), 12.5)
})

test('parameter values from driver errors are excluded from persisted query history', async (t) => {
  const error = { sql: 'insert into t values (?)', status: 'Error', scope: 'local', ms: 1, time: Date.now() }
  const key = 'starquery.query-history.v1'
  const legacy = { ...error, message: 'Duplicate entry test-private-value' }
  const store = new Map([[key, JSON.stringify([legacy])]])
  setSSRHandler('getDefaultStorage', () => ({
    getItem: (name) => store.get(name) ?? null,
    setItem: (name, value) => store.set(name, value),
    removeItem: (name) => store.delete(name),
  }))
  t.after(() => setSSRHandler('getDefaultStorage', undefined))
  const { remember } = await import('../src/services/preferences.ts')
  await nextTick()
  assert.deepEqual(JSON.parse(store.get(key)), [error])
  remember({ ...legacy, details: ['test-private-value'] })
  await nextTick()
  assert.deepEqual(JSON.parse(store.get(key)), [error, error])
})
