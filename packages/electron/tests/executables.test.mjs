import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import test from 'node:test'
import { findExecutable, selectExecutable } from '../src/agent/cli.mts'
import { claude } from '../src/agent/headless.mts'

async function setup(t, platform) {
  const home = await mkdtemp(join(tmpdir(), 'starquery-discovery-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  t.mock.property(process, 'platform', platform)
  const env = {
    HOME: home,
    USERPROFILE: home,
    APPDATA: join(home, 'AppData', 'Roaming'),
    PATH: join(home, '.local', 'bin'),
    STARQUERY_CLAUDE_PATH: '',
    STARQUERY_CODEX_PATH: '',
  }
  for (const [key, value] of Object.entries(env)) {
    const old = process.env[key]
    process.env[key] = value
    t.after(() => {
      if (old === undefined) delete process.env[key]
      else process.env[key] = old
    })
  }
  return home
}

async function executable(path, script = 'exit 1') {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, '#!/bin/sh\n' + script + '\n', { mode: 0o700 })
  return path
}

test(
  'macOS starts Codex via the real executable even for a pinned symlink',
  {
    skip: process.platform === 'win32',
  },
  async (t) => {
    const home = await setup(t, 'darwin')
    const target = await executable(join(home, 'Applications/Codex.app/Contents/Resources/codex'))
    const link = join(process.env.PATH, 'codex')
    await mkdir(dirname(link), { recursive: true })
    await symlink(target, link)
    assert.equal(await findExecutable('codex', 'Codex'), await realpath(target))
    assert.equal(await findExecutable('codex', 'Codex', link), await realpath(target))
  },
)

for (const platform of ['darwin', 'win32']) {
  test('Claude Desktop discovery on ' + platform + ' checks newest versions first', async (t) => {
    const home = await setup(t, platform)
    const mac = platform === 'darwin'
    const base = mac ? join(home, 'Library/Application Support') : process.env.APPDATA
    const root = join(base, 'Claude', 'claude-code')
    const binary = mac ? 'claude.app/Contents/MacOS/claude' : 'claude.exe'
    const cli = await executable(join(process.env.PATH, mac ? 'claude' : 'claude.exe'))
    await executable(join(root, 'unrelated', binary))
    await executable(join(root, '2.1.9', binary))
    const newer = await executable(join(root, '2.1.100', 'a4b917fc', binary))
    const usable = await executable(join(root, '2.1.99', binary))
    await mkdir(join(root, '2.1.101', binary), { recursive: true })

    assert.equal(await findExecutable('claude', 'Claude Code'), cli)
    const tried = []
    // No installed provider on the test machine should actually be run.
    const selected = await selectExecutable('claude', 'Claude Code', undefined, async (path) => {
      if (path.startsWith(home)) tried.push(path)
      if (path !== usable) throw new Error('Cannot start')
      return path
    })
    assert.equal(selected, usable)
    assert.deepEqual(tried, [cli, newer, usable])
  })
}

test(
  'Claude skips a broken CLI only in automatic mode and keeps a signed-out CLI selected',
  {
    skip: process.platform === 'win32',
  },
  async (t) => {
    const home = await setup(t, 'darwin')
    const broken = await executable(join(process.env.PATH, 'claude'))
    const other = await executable(
      join(home, 'bin', 'claude'),
      'if [ "$1" = "--version" ]; then echo "2.1.100 (Claude Code)"; else echo \'{"loggedIn":false}\'; fi',
    )
    process.env.PATH += delimiter + dirname(other)
    const endpoint = { url: 'http://127.0.0.1/mcp', token: 'test' }
    const session = await claude.connect(endpoint)
    t.after(() => session.close())
    assert.equal(session.status.path, other)
    assert.equal(session.status.signedIn, false)
    process.env.STARQUERY_CLAUDE_PATH = broken
    await assert.rejects(claude.connect(endpoint), /CLI version/)
    process.env.STARQUERY_CLAUDE_PATH = other
    await assert.rejects(claude.connect(endpoint, broken), /CLI version/)
  },
)
