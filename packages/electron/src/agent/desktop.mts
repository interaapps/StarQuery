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
import type { AgentProvider } from './provider.mts'
import type { AgentTurn, WorkspaceAnswer } from '../../../types/agent.mts'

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
  handle('providers', () =>
    Promise.all(
      providers.map(async ({ id, name, executable }) => {
        const detected = await findExecutable(
          executable.replace(/\.exe$/i, ''),
          name,
          savedPath(id),
        ).then(
          () => true,
          () => false,
        )
        return { id, name, executable, detected }
      }),
    ),
  )
  let version = 0
  function reset() {
    version++
    host.reset()
  }
  handle('connect', async (id: string, choosePath: boolean | 'auto' = false) => {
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
    return host.connect(provider, path)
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
