import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { installOutput } from '../src/agent/install-output.mts'
import { runSetup, setupPlan, signInClaude } from '../src/agent/setup.mts'
import { claude } from '../src/agent/headless.mts'
import { clientPaths } from '../src/agent/cli.mts'

const cases = [
  [
    'codex',
    'https://chatgpt.com/codex/install',
    'sh',
    ['login', '-c', 'cli_auth_credentials_store="file"'],
  ],
  ['claude', 'https://claude.ai/install', 'bash', ['auth', 'login']],
  ['antigravity', 'https://antigravity.google/cli/install', 'bash', ['login']],
]

test('only supported providers and platforms can request an installer', () => {
  for (const id of ['other', 'constructor', '__proto__', 'opencode', 'codex; echo hi', '../claude'])
    assert.equal(setupPlan(id), undefined)
  assert.equal(setupPlan('claude', 'freebsd'), undefined)
  for (const [id, source, shell, login] of cases) {
    for (const platform of ['darwin', 'linux', 'win32']) {
      const plan = setupPlan(id, platform)
      const win = platform === 'win32'
      assert.equal(plan.url, source + (win ? '.ps1' : '.sh'))
      assert(plan.install.includes(plan.url))
      assert.equal(plan.install.includes('CODEX_NON_INTERACTIVE=1'), id === 'codex')
      assert.deepEqual(plan.loginArgs, login)
      if (win) {
        assert(plan.interpreter.endsWith('powershell.exe'))
        assert(plan.args.includes('-NoProfile'))
        assert(plan.args.includes('-NonInteractive'))
        assert.doesNotMatch(plan.args.join(' '), /Bypass/i)
      } else assert.equal(plan.interpreter, '/bin/' + shell)
    }
  }
})

test('Windows finds user installs before PATH is refreshed', (t) => {
  t.mock.property(process, 'platform', 'win32')
  const local = join(tmpdir(), 'Local')
  t.mock.property(process, 'env', { LOCALAPPDATA: local })
  assert(clientPaths('agy').includes(join(local, 'agy', 'bin')))
  assert(clientPaths('codex').includes(join(local, 'Programs', 'OpenAI', 'Codex', 'bin')))
  assert(clientPaths('claude').some((path) => path.endsWith(join('.local', 'bin'))))
})

function download(t, body, status = 200, redirect) {
  return t.mock.method(globalThis, 'fetch', async (url) => {
    const response = new Response(body, { status })
    Object.defineProperty(response, 'url', { value: redirect ?? url })
    return response
  })
}

test('preview reports a confirmed install before waiting for the download', async (t) => {
  const plan = setupPlan('claude')
  const updates = []
  let atDownload
  t.mock.method(globalThis, 'fetch', async () => {
    atDownload = updates.at(-1)
    return new Response('', { status: 503 })
  })
  await assert.rejects(
    runSetup(plan, new AbortController().signal, undefined, (text) => updates.push(text)),
    /Installation failed/,
  )
  assert.equal(atDownload, 'Downloading ' + plan.url + '\n')
  assert.match(updates.at(-1), /Installation failed\./)
})

test('invalid, partial and non-HTTPS downloads are never executed', async (t) => {
  const plan = setupPlan('claude')
  for (const [body, status, url] of [
    ['exit 0', 403],
    ['exit 0', 206],
    ['exit 0', 200, 'http://claude.ai/install.sh'],
    ['exit 0', 200, 'https://example.org/install.sh'],
    ['  <html>', 200],
    ['', 200],
    ['#'.repeat(2 * 1024 * 1024 + 1), 200],
  ]) {
    const request = download(t, body, status, url)
    await assert.rejects(runSetup(plan, new AbortController().signal), /Installation failed/)
    request.mock.restore()
  }
})

test(
  'only an explicit install downloads a script and only Codex gets noninteractive mode',
  { skip: process.platform === 'win32' },
  async (t) => {
    for (const [id] of cases) {
      const plan = setupPlan(id)
      const request = download(
        t,
        '#!/bin/sh\n[ "$CODEX_NON_INTERACTIVE" = "' + (id === 'codex' ? '1' : '') + '" ]\n',
      )
      assert.equal(await runSetup(plan, new AbortController().signal), true)
      assert.equal(request.mock.callCount(), 1)
      assert.equal(request.mock.calls[0].arguments[0], plan.url)
      request.mock.restore()
    }
  },
)

test(
  'login honors an exact path, keeps output private and supports cancellation',
  { skip: process.platform === 'win32', timeout: 5000 },
  async (t) => {
    const home = await mkdtemp(join(tmpdir(), 'starquery-setup-test-'))
    t.after(() => rm(home, { recursive: true, force: true }))
    const path = join(home, 'a path $with spaces', 'claude')
    await mkdir(join(home, 'a path $with spaces'))
    const request = download(t, 'exit 1')
    const plan = setupPlan('claude')
    const controller = new AbortController()
    await writeFile(path, '#!/bin/sh\nprintf "%s" "$*" > "$0.args"\n', { mode: 0o700 })
    assert.equal(await runSetup(plan, controller.signal, path), true)
    assert.equal(await readFile(path + '.args', 'utf8'), 'auth login')
    await writeFile(path, '#!/bin/sh\necho private-code >&2\nexit 1\n')
    const previews = []
    await assert.rejects(
      runSetup(plan, controller.signal, path, (text) => previews.push(text)),
      (error) => {
        assert.match(error.message, /Sign-in failed/)
        assert.doesNotMatch(error.message, /private-code/)
        return true
      },
    )
    assert.deepEqual(previews, [])
    await writeFile(path, '#!/bin/sh\nsleep 30\n')
    const login = runSetup(plan, controller.signal, path)
    setTimeout(() => controller.abort(), 100)
    assert.equal(await login, false)
    assert.equal(request.mock.callCount(), 0)
  },
)

test(
  'Claude login and session use the same OS identity, config and executable while status catches up',
  { skip: process.platform === 'win32', timeout: 10000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'starquery-claude-test-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const path = join(dir, 'Claude Code')
    t.mock.property(process, 'platform', 'darwin')
    t.mock.property(process, 'env', {
      PATH: dir,
      USER: 'test-user',
      LOGNAME: 'test-user',
      SHELL: '/bin/zsh',
      CLAUDE_CONFIG_DIR: join(dir, 'Claude settings'),
    })
    await writeFile(
      path,
      `#!/bin/sh
case "$*" in
  --version) echo "Claude Code 2.1.1"; exit 0 ;;
  "auth login")
    echo login >> "$0.calls"
    printf '%s' "$USER|$LOGNAME|$SHELL|$CLAUDE_CONFIG_DIR|$HOME|$PATH" > "$0.identity"
    exit 0 ;;
  "auth status")
    [ -f "$0.identity" ] || exit 1
    [ "$USER" = "test-user" ] && [ -n "$CLAUDE_CONFIG_DIR" ] || exit 1
    [ "$(cat "$0.identity")" = "$USER|$LOGNAME|$SHELL|$CLAUDE_CONFIG_DIR|$HOME|$PATH" ] || exit 1
    if [ ! -f "$0.waited" ]; then
      echo pending > "$0.waited"
      echo '{"loggedIn":false}'
      exit 1
    fi
    echo '{"loggedIn":true}' ;;
  *) exit 1 ;;
esac`,
      { mode: 0o700 },
    )
    const connect = async (target) => {
      assert.equal(target, path)
      const session = await claude.connect({ url: 'http://127.0.0.1/mcp', token: 'test' }, target)
      session.close()
      return session.status
    }
    const { signal } = new AbortController()
    const status = await signInClaude(path, signal, connect)
    assert.equal(status.signedIn, true)
    assert.equal(status.path, path)
    // A second click after an external login should not launch another browser.
    assert.equal((await signInClaude(path, signal, connect)).signedIn, true)
    assert.equal(await readFile(path + '.calls', 'utf8'), 'login\n')
  },
)

test(
  'Claude checks actual status after a nonzero login and stops verification on cancellation',
  { skip: process.platform === 'win32', timeout: 5000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'starquery-claude-test-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const path = join(dir, 'claude')
    await writeFile(path, '#!/bin/sh\necho private-code >&2\nexit 1\n', { mode: 0o700 })
    const controller = new AbortController()
    let checks = 0
    const result = await signInClaude(path, controller.signal, async () => ({
      path,
      signedIn: ++checks === 2,
    }))
    assert.equal(result.signedIn, true)
    checks = 0
    const cancelled = await signInClaude(path, controller.signal, async () => {
      if (++checks === 2) setTimeout(() => controller.abort(), 50)
      return { path, signedIn: false }
    })
    assert.equal(cancelled, false)
    assert.equal(checks, 2)
  },
)

test(
  'a successful Claude login command alone never marks the provider connected',
  { skip: process.platform === 'win32', timeout: 10000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'starquery-claude-test-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const path = join(dir, 'claude')
    await writeFile(path, '#!/bin/sh\necho private-code\nexit 0\n', { mode: 0o700 })
    let checks = 0
    await assert.rejects(
      signInClaude(path, new AbortController().signal, async () => {
        checks++
        return { path, signedIn: false }
      }),
      (error) => {
        assert.match(error.message, /still reports signed out.*Terminal instructions/)
        assert.doesNotMatch(error.message, /private-code/)
        return true
      },
    )
    assert.equal(checks, 5)
  },
)

test('installer preview joins split lines, hides credentials and bounds the output', async () => {
  const updates = []
  const log = installOutput((text) => updates.push(text))
  const stream = new PassThrough()
  log.watch(stream)
  stream.write('\x1b[32mChecking\x1b[0m\r25%\r50%\r\nAuthorization: Bea')
  stream.write('rer private-code\nhttps://user:pass@example.org/secret-path\n')
  stream.write('API key: private-code\n')
  stream.write('Get https://user:pass@example.org/signed?key=test\n')
  stream.write('x'.repeat(5000))
  stream.write('last part of overlong line\n')
  log.flush()
  assert.match(updates[0], /Checking\n25%\n50%/)
  assert.match(updates[0], /Get \[URL\]/)
  assert.doesNotMatch(updates[0], /private-code|pass|key=test|\x1b|last part/)
  const ended = new Promise((resolve) => stream.once('end', resolve))
  stream.end('more output\n'.repeat(5000) + 'last line')
  await ended
  log.flush()
  assert(updates.at(-1).length <= 16 * 1024)
  assert.match(updates.at(-1), /last line\n$/)
})

test('a broken installer pipe reports the interruption without echoing partial output', async () => {
  const updates = []
  const log = installOutput((text) => updates.push(text))
  const stream = new PassThrough()
  log.watch(stream)
  stream.write('incomplete')
  const closed = new Promise((resolve) => stream.once('close', resolve))
  stream.destroy(new Error('private-error'))
  await closed
  log.flush()
  assert.equal(updates.at(-1), '[Installer output interrupted]\n')
})

test(
  'installer sends live progress, stderr and the final exit code before rejecting',
  { skip: process.platform === 'win32', timeout: 5000 },
  async (t) => {
    download(t, '#!/bin/sh\necho "Installing"\nsleep 0.4\nprintf "download failed" >&2\nexit 9\n')
    const updates = []
    await assert.rejects(
      runSetup(setupPlan('claude'), new AbortController().signal, undefined, (text) =>
        updates.push(text),
      ),
      /Installation failed/,
    )
    assert(updates.some((text) => text.includes('Installing') && !text.includes('download failed')))
    assert.match(
      updates.at(-1),
      /download failed\nInstaller exited with code 9\.\nInstallation failed\./,
    )
  },
)
