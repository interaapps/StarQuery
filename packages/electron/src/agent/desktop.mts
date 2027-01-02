import {
  app,
  dialog,
  ipcMain,
  type BrowserWindow,
  type IpcMainInvokeEvent,
  type WebFrameMain,
} from 'electron'
import { basename, join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { findExecutable } from './cli.mts'
import { codex } from './codex.mts'
import { claude, antigravity } from './headless.mts'
import { opencode } from './opencode.mts'
import { createSessions } from './sessions.mts'
import { runSetup, setupPlan, signInClaude } from './setup.mts'
import type { AgentProvider } from './provider.mts'
import type { AgentTurn, SetupAction, WorkspaceAnswer } from '../../../types/agent.mts'

const providers: AgentProvider[] = [codex, claude, opencode, antigravity]

export function attachAgent(
  window: BrowserWindow,
  trusted: (frame: WebFrameMain | null | undefined) => boolean,
) {
  const contents = window.webContents
  const host = createSessions((event) => {
    if (!contents.isDestroyed() && trusted(contents.mainFrame))
      contents.send('starquery:agent:event', event)
  })
  const names: string[] = []
  function handle<T extends unknown[]>(name: string, fn: (...args: T) => unknown) {
    const channel = 'starquery:agent:' + name
    names.push(channel)
    ipcMain.handle(channel, (e: IpcMainInvokeEvent, ...args: T) => {
      if (e.sender !== contents || !trusted(e.senderFrame)) throw new Error('Untrusted window.')
      return fn(...args)
    })
  }
  function config(id: string) {
    return join(app.getPath('userData'), 'agent-' + id + '.txt')
  }
  function savedPath(id: string) {
    try {
      return readFileSync(config(id), 'utf8') || undefined
    } catch {
      return undefined
    }
  }
  async function inspect({ id, name, executable }: AgentProvider) {
    const binary = executable.replace(/\.exe$/i, '')
    const path = savedPath(id) || process.env['STARQUERY_' + binary.toUpperCase() + '_PATH']
    const detected = await findExecutable(binary, name, path).then(
      () => true,
      () => false,
    )
    const plan = setupPlan(id)
    const setup = plan && {
      install: path ? undefined : plan.install,
      login: plan.login,
      installPreview: true,
    }
    return { id, name, executable, detected, setup }
  }
  handle('providers', () => Promise.all(providers.map(inspect)))
  let version = 0
  let pending: AbortController | undefined
  let loginTarget: { id: string; path: string } | undefined
  function reset() {
    version++
    pending?.abort()
    loginTarget = undefined
    host.reset()
  }
  handle('cancel-setup', () => pending?.abort())
  handle('setup', async (id: string, action: SetupAction, request: number) => {
    const provider = providers.find((p) => p.id === id)
    const plan = setupPlan(id)
    if (
      !provider ||
      !plan ||
      !Number.isSafeInteger(request) ||
      (action !== 'install' && action !== 'login')
    )
      throw new Error('Unsupported setup action.')
    if (pending) throw new Error('Provider setup is already running.')
    const operation = new AbortController()
    pending = operation
    try {
      if (action === 'login') {
        // Use the exact executable that reported signed out, including a Desktop fallback.
        if (loginTarget?.id !== id) throw new Error('Reconnect the provider before signing in.')
        if (id === 'claude') {
          const status = await signInClaude(loginTarget.path, operation.signal, (path) =>
            host.connect(provider, path),
          )
          if (status) loginTarget = undefined
          return status
        }
        return await runSetup(plan, operation.signal, loginTarget.path)
      }
      const info = await inspect(provider)
      if (operation.signal.aborted) return false
      if (info.detected || !info.setup?.install)
        throw new Error('Check the provider path and reconnect.')
      const result = await dialog.showMessageBox(window, {
        type: 'question',
        message: 'Install ' + provider.name + ' CLI and sign in?',
        detail:
          'StarQuery will download and run the official installer for your user account. It may update your PATH. If needed, the CLI will open your browser for sign-in.\n\n' +
          plan.url,
        buttons: ['Install & sign in', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        signal: operation.signal,
      })
      if (result.response !== 0 || operation.signal.aborted || !trusted(contents.mainFrame))
        return false
      return await runSetup(plan, operation.signal, undefined, (text) => {
        if (pending === operation && !contents.isDestroyed() && trusted(contents.mainFrame))
          contents.send('starquery:agent:install-output', request, text)
      })
    } finally {
      pending = undefined
    }
  })
  handle('connect', async (id: string, choosePath: boolean | 'auto' = false) => {
    if (pending) throw new Error('Wait for provider setup to finish.')
    const current = ++version
    const provider = providers.find((p) => p.id === id)
    if (!provider) throw new Error('Unknown provider.')
    const filePath = config(provider.id)
    let path: string | undefined
    if (choosePath === 'auto') writeFileSync(filePath, '', { mode: 0o600 })
    else if (choosePath) {
      const result = await dialog.showOpenDialog(window, {
        title: 'Choose ' + provider.executable,
        properties: ['openFile'],
      })
      if (
        result.canceled ||
        current !== version ||
        contents.isDestroyed() ||
        !trusted(contents.mainFrame)
      )
        return null
      const file = result.filePaths[0]
      if (basename(file) !== provider.executable)
        throw new Error('Choose the ' + provider.executable + ' executable.')
      path = file
      writeFileSync(filePath, file, { mode: 0o600 })
    } else path = savedPath(provider.id)
    loginTarget = undefined
    const status = await host.connect(provider, path)
    if (current === version && status && !status.signedIn) loginTarget = { id, path: status.path }
    return status
  })
  handle('model-options', (id: string) => host.modelOptions(id))
  handle('send', (turn: AgentTurn) => host.send(turn))
  handle('stop', (id: string) => host.stop(id))
  handle('reset', reset)
  handle('forget', (chatId: string) => host.forget(chatId))
  handle('answer', (id: string, callId: string, result: WorkspaceAnswer) =>
    host.answer(id, callId, result),
  )
  contents.on('did-start-navigation', (_event, _url, inPlace, main) => {
    if (main && !inPlace) reset()
  })
  contents.on('render-process-gone', reset)
  contents.once('destroyed', () => {
    for (const channel of names) ipcMain.removeHandler(channel)
    reset()
  })
  return reset
}
