import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, copyFile, chmod, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAgentHost } from '../src/agent/host.mts'
import { claude, antigravity } from '../src/agent/headless.mts'
import { opencode } from '../src/agent/opencode.mts'
import { codex } from '../src/agent/codex.mts'

for (const [provider, initialModel, expected] of [
  [claude, 'sonnet', 'claude sonnet high'],
  [opencode, 'mock/model', 'OpenCode high'],
  [antigravity, 'gemini-test-1', 'agy gemini-test-1 high'],
]) {
  test(
    provider.name + ' uses the chat MCP endpoint, selection and cancellation',
    { skip: process.platform === 'win32', timeout: 20000 },
    async (t) => {
      const dir = await mkdtemp(join(tmpdir(), 'starquery-cli-test-'))
      const path = join(dir, provider.executable + '.mjs')
      await copyFile(new URL('./fixtures/providers.mjs', import.meta.url), path)
      await chmod(path, 0o700)
      const outputs = []
      let finish
      const host = createAgentHost(({ output }) => {
        outputs.push(output)
        if (output.type === 'end') finish(output)
      })
      process.env.STARQUERY_TEST_PRIVATE = 'not for children'
      t.after(async () => {
        host.reset()
        delete process.env.STARQUERY_TEST_PRIVATE
        await rm(dir, { recursive: true, force: true })
      })
      const status = await host.connect(provider, path)
      let model = initialModel
      assert(status.signedIn)
      assert(status.models.find((m) => m.id === model).efforts.some((x) => x.id === 'high'))
      if (provider === opencode) {
        assert.equal(await host.modelOptions('unknown'), undefined)
        assert(status.models.find((m) => m.id === 'mock/second').loadEfforts)
        const options = await host.modelOptions('mock/second')
        assert.deepEqual(
          options.efforts.map((x) => x.id),
          ['low', 'high'],
        )
        assert.equal(options.defaultEffort, 'low')
        model = options.id
      }
      function turn(id, prompt, selected = model) {
        outputs.length = 0
        const end = new Promise((resolve) => {
          finish = resolve
        })
        host.send({
          id,
          prompt,
          model: selected,
          effort: 'high',
          history: id === 'second' ? 'earlier' : undefined,
          context: { attachments: [] },
        })
        return end
      }
      for (const id of ['first', 'second']) {
        const end = await turn(id, id === 'first' ? 'Hello' : 'follow up')
        assert.equal(end.status, 'completed', end.error)
        assert.deepEqual(
          outputs.filter((e) => e.type === 'text').map((e) => e.text),
          [expected],
        )
        assert(outputs.some((e) => e.type === 'usage' && e.tokens.last === 7))
        assert(outputs.some((e) => e.type === 'activity' && e.name === 'list_context'))
      }
      assert.equal((await turn('invalid', 'hi', '--unknown')).status, 'failed')
      const failure = await turn('failure', 'fail')
      assert.equal(failure.status, 'failed')
      assert.doesNotMatch(failure.error, /private|undefined/)
      if (provider === opencode) assert.match(failure.error, /session\/prompt/)
      const waiting = turn('long', 'wait')
      setTimeout(() => host.stop('long'), 150)
      assert.equal((await waiting).status, 'interrupted')
    },
  )
}
test('missing executables fail independently before an agent session starts', async () => {
  for (const provider of [codex, claude, opencode, antigravity]) {
    await assert.rejects(
      provider.connect(
        { url: '', token: '' },
        join(tmpdir(), 'does-not-exist-starquery', provider.executable),
      ),
      /CLI not found/,
    )
  }
})
