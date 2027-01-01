import assert from 'node:assert/strict'
import test from 'node:test'
import { generate, starter } from '../../../docs/.vitepress/theme/initial-config.mts'
import example from '../src/components/admin/bootstrap.example.json' with { type: 'json' }

test('the admin download matches the default configuration in the docs generator', () => {
  assert.deepEqual(example, JSON.parse(generate(starter()).json))
})
