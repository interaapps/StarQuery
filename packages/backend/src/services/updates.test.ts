import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { loadAppConfig } from '../config/app-config.ts'
import { createMetaDatabaseConnection } from '../meta/connection.ts'
import { runMetaMigrations } from '../meta/migration-runner.ts'
import { createUpdateCheck } from './updates.ts'

test('servers deduplicate checks, cache successful responses and retain the last successful time offline', async () => {
  let calls = 0,
    time = 10
  const check = createUpdateCheck(
    loadAppConfig({ STARQUERY_VERSION: '1.0.0' }),
    async (product) => {
      assert.equal(product, 'docker')
      calls++
      if (calls === 3) throw new Error('offline')
      return { stable: { version: '1.1.0', dockerHub: true }, preview: { version: '2.0.0-beta' } }
    },
    () => time,
  )
  const [a, b] = await Promise.all([check(), check(true)])
  assert.equal(a, b)
  assert.deepEqual(a, {
    current: '1.0.0',
    channel: 'stable',
    status: 'available',
    checkedAt: 10,
    version: '1.1.0',
    dockerHub: true,
  })
  await check(true)
  time += 3600000
  await check()
  assert.equal(calls, 1)
  await check(true)
  assert.equal(calls, 2)
  time += 86400000
  assert.deepEqual(await check(), {
    current: '1.0.0',
    channel: 'stable',
    status: 'error',
    checkedAt: 3600010,
  })
  assert.equal((await check()).status, 'error')
  time += 900000
  assert.equal((await check()).status, 'available')
})

test('no external requests in local mode, development or when disabled', async () => {
  let called = false
  for (const env of [
    { STARQUERY_UPDATE_CHECKS: 'false' },
    { STARQUERY_MODE: 'local' },
    { STARQUERY_VERSION: 'dev' },
  ]) {
    const config = loadAppConfig({ STARQUERY_VERSION: '1.0.0', ...env })
    const check = createUpdateCheck(config, async () => {
      called = true
      return {}
    })
    assert.equal((await check(true)).status, 'disabled')
  }
  assert.equal(called, false)
})

test('back up existing local SQLite metadata with committed WAL data only before a migration', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'starquery-upgrade-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'local.sqlite')
  const config = loadAppConfig({ STARQUERY_MODE: 'local', STARQUERY_META_SQLITE_PATH: file })
  const db = await createMetaDatabaseConnection(config)
  t.after(() => db.close())
  const backups = async () => (await readdir(dir)).filter((name) => name.startsWith('pre-upgrade-'))
  // Start with just the first schema, independently of future migrations.
  const [base] = readMigrationFiles({
    migrationsFolder: fileURLToPath(new URL('../meta/drizzle/sqlite', import.meta.url)),
  })
  for (const sql of base.sql) if (sql.trim()) await db.execute(sql)
  await db.execute(
    'CREATE TABLE __drizzle_migrations (id INTEGER PRIMARY KEY, hash TEXT NOT NULL, created_at NUMERIC NOT NULL)',
  )
  await db.execute('INSERT INTO __drizzle_migrations(hash,created_at) VALUES (?,?)', [
    base.hash,
    base.folderMillis,
  ])
  await db.execute('CREATE TABLE check_backup (name text)')
  await db.execute("INSERT INTO check_backup VALUES ('before')")
  await assert.rejects(runMetaMigrations(db, join(dir, 'absent', 'db.sqlite')))
  const workflows = "SELECT name FROM sqlite_master WHERE name='workflows'"
  assert.equal((await db.execute(workflows)).length, 0)
  assert.deepEqual(await backups(), [])
  await runMetaMigrations(db, file)
  assert.equal((await db.execute(workflows)).length, 1)
  await runMetaMigrations(db, file)
  const files = await backups()
  assert.equal(files.length, 1)
  config.metaStore.sqlitePath = join(dir, files[0], 'starquery-meta.sqlite')
  const copy = await createMetaDatabaseConnection(config)
  t.after(() => copy.close())
  assert.equal((await copy.execute(workflows)).length, 0)
  assert.equal(
    ((await copy.execute('SELECT name FROM check_backup')) as { name: string }[])[0].name,
    'before',
  )
})
