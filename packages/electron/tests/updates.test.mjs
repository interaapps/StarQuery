import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createUpdates, nativeFeed } from '../src/updates.mts'
import { fetchFeed, findUpdate, newer, parseFeed, isVersion } from '../../types/updates.mts'
import {
  versionFromTag,
  advance,
  prepareAssets,
  prepareDesktop,
} from '../../../.github/scripts/release.mts'

const feed = { stable: { version: '1.1.0' }, preview: { version: '1.2.0-beta.3' } }

test('release tags, channels and numeric ordering are identical in the app and CI', () => {
  for (const tag of [
    'dev',
    'v1.0',
    'v01.1.2',
    'v1.0.0-testbuild',
    'v1.0.0/evil',
    'v1.0.0-beta.01',
    'v1.0.0+build',
  ]) {
    assert.throws(() => versionFromTag(tag))
  }
  assert.equal(versionFromTag('v1.2.0-beta.3'), '1.2.0-beta.3')
  assert.ok(newer('0.10.0', '0.9.9'))
  assert.ok(newer('1.2.0-beta.10', '1.2.0-beta.3'))
  assert.ok(newer('1.2.0', '1.2.0-rc.9'))
  assert.equal(findUpdate(feed, '1.1.0', 'stable'), undefined)
  assert.equal(findUpdate(feed, '1.2.0-beta.1', 'stable'), undefined)
  assert.equal(findUpdate(feed, '1.1.0', 'preview').version, feed.preview.version)
  const next = advance(feed, '1.2.0', 'desktop', true, false)
  assert.equal(findUpdate(next, '1.2.0-beta.3', 'preview').version, '1.2.0')
  assert.equal(findUpdate(next, '1.1.0', 'stable').manual, true)
  const future = advance(next, '1.2.1', 'desktop', false, false)
  assert.equal(findUpdate(future, '1.2.0', 'stable').manual, false)
  assert.equal(findUpdate(future, '1.1.0', 'stable').manual, true)
  assert.equal(advance(next, '1.0.0', 'desktop', false, false), undefined)
  assert.deepEqual(advance({}, '1.0.0', 'docker', false, true).stable, {
    version: '1.0.0',
    dockerHub: true,
  })
})

test('fixed GitHub feeds reject bad responses and tags', async (t) => {
  for (const malformed of [
    null,
    {},
    { stable: { version: '1.0.0-rc' } },
    { preview: { version: '1.0.0' } },
    { stable: { version: '2.0.0/../../' } },
  ]) {
    assert.throws(() => parseFeed(malformed))
  }
  assert.equal(isVersion({}), false)
  const mock = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(
      url,
      'https://raw.githubusercontent.com/interaapps/StarQuery/refs/heads/updates/desktop.json',
    )
    assert.equal(opts.redirect, 'error')
    return Response.json(feed)
  })
  assert.deepEqual(await fetchFeed('desktop'), feed)
  for (const body of [
    new Response('', { status: 404 }),
    new Response('x'.repeat(8193)),
    new Response('{'),
  ]) {
    mock.mock.mockImplementation(async () => body)
    await assert.rejects(fetchFeed('desktop'))
  }
  assert.throws(() => nativeFeed('https://example.com', 'darwin', 'x64'))
  assert.equal(nativeFeed('1.2.3', 'linux', 'x64'), undefined)
  assert.equal(nativeFeed('1.2.3', 'darwin', 'ia32'), undefined)
  assert.equal(
    nativeFeed('1.2.3', 'win32', 'x64').url,
    'https://github.com/interaapps/StarQuery/releases/download/v1.2.3',
  )
})

test('generate complete versioned packages and macOS responses only after verifying all artifacts', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'starquery-assets-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const version = '1.1.0-beta.1'
  const pkg = 'starquery-1.1.0-beta1-full.nupkg'
  writeFileSync(join(dir, 'package.json'), '{}')
  prepareDesktop(version, dir)
  assert.equal(JSON.parse(readFileSync(join(dir, 'package.json'))).version, version)
  writeFileSync(join(dir, 'RELEASES'), 'hash ' + pkg + ' 123')
  for (const name of [
    pkg,
    'app.exe',
    'app.msix',
    'app.rpm',
    'app.deb',
    'StarQuery-darwin-x64-' + version + '.zip',
  ])
    writeFileSync(join(dir, name), 'test')
  assert.throws(() => prepareAssets(dir, version, 'interaapps/StarQuery'), /arm64/)
  writeFileSync(join(dir, 'StarQuery-darwin-arm64-' + version + '.zip'), 'test')
  prepareAssets(dir, version, 'interaapps/StarQuery')
  for (const arch of ['x64', 'arm64']) {
    const entry = JSON.parse(readFileSync(join(dir, 'mac-' + arch + '.json')))
    assert.equal(
      entry.url,
      nativeFeed(version, 'darwin', arch).url.replace(
        'mac-' + arch + '.json',
        'StarQuery-darwin-' + arch + '-' + version + '.zip',
      ),
    )
    assert.equal(entry.size, 4)
    assert.equal(entry.sha256.length, 64)
  }
})

function setup(overrides = {}) {
  const events = []
  const updater = Object.assign(new EventEmitter(), {
    setFeedURL: ({ url }) => events.push(url),
    checkForUpdates: () => events.push('download'),
    quitAndInstall: () => events.push('restart'),
  })
  const updates = createUpdates({
    current: '1.0.0',
    platform: 'darwin',
    arch: 'arm64',
    updater,
    load: async () => feed,
    save() {},
    emit() {},
    ...overrides,
  })
  return { updates, updater, events }
}

test('one download at a time and no restart before a successful shutdown', async () => {
  const { updates, updater, events } = setup()
  await Promise.all([updates.check(), updates.check()])
  await updates.check()
  const stop = async () => {
    events.push('stop')
  }
  await updates.restart(stop)
  assert.deepEqual(events, [
    'https://github.com/interaapps/StarQuery/releases/download/v1.1.0/mac-arm64.json',
    'download',
  ])
  updater.emit('update-downloaded')
  await assert.rejects(
    updates.restart(async () => {
      throw new Error('shutdown failed')
    }),
  )
  assert.equal(updates.get().status, 'ready')
  await Promise.all([updates.restart(stop), updates.restart(stop)])
  assert.deepEqual(events.slice(-2), ['stop', 'restart'])
  assert.equal(events.length, 4)
})

test('notify, off, manual releases and unsupported platforms never auto-download', async () => {
  let checks = 0
  const { updates, events, updater } = setup({
    load: async () => {
      checks++
      return feed
    },
  })
  await updates.configure({ mode: 'off', channel: 'stable' })
  await updates.check()
  assert.equal(checks, 0)
  assert.throws(() => updates.configure({ mode: 'automatic', channel: 'attacker' }))
  await updates.configure({ mode: 'notify', channel: 'preview', url: 'https://example.com' })
  assert.equal(updates.get().version, feed.preview.version)
  assert.equal(events.length, 0)
  updates.download()
  assert.match(events[0], /v1.2.0-beta.3\/mac-arm64.json$/)
  updater.emit('error', new Error('offline'))
  assert.equal(updates.get().status, 'error')
  for (const options of [
    { updater: undefined },
    { platform: 'linux' },
    { load: async () => ({ ...feed, manualThrough: '1.1.0' }) },
    { current: 'dev' },
  ]) {
    const item = setup(options)
    await item.updates.check()
    item.updates.download()
    assert.equal(item.events.length, 0)
  }
})
