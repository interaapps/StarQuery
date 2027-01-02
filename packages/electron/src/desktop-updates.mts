import { app, autoUpdater, ipcMain, shell, type BrowserWindow, type WebFrameMain } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { releasesUrl, type UpdatePreferences } from '../../types/updates.mts'
import { createUpdates } from './updates.mts'

export function desktopUpdates(version: string) {
  const file = join(app.getPath('userData'), 'updates.json')
  let preferences: UpdatePreferences | undefined
  if (existsSync(file)) {
    try {
      preferences = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      preferences = { mode: 'off', channel: 'stable' }
    }
  }
  const squirrel =
    process.platform === 'win32' &&
    !process.windowsStore &&
    existsSync(join(dirname(process.execPath), '..', 'Update.exe'))
  let notify: (() => void) | undefined
  const updates = createUpdates({
    current: app.isPackaged && version === app.getVersion() ? version : 'dev',
    platform: process.platform,
    arch: process.arch,
    preferences,
    updater: process.platform === 'darwin' || squirrel ? autoUpdater : undefined,
    save: (prefs) => writeFileSync(file, JSON.stringify(prefs), { mode: 0o600 }),
    emit: () => notify?.(),
  })

  if (updates.get().current !== 'dev') {
    // Let Squirrel release the first-run installer lock.
    const delay = process.argv.includes('--squirrel-firstrun') ? 30_000 : 10_000
    const first = setTimeout(updates.check, delay)
    const periodic = setInterval(updates.check, 6 * 60 * 60_000)
    app.once('will-quit', () => {
      clearTimeout(first)
      clearInterval(periodic)
    })
  }

  return (
    window: BrowserWindow,
    trusted: (frame: WebFrameMain | null | undefined) => boolean,
    stop: () => Promise<void>,
  ) => {
    const contents = window.webContents
    const prefix = 'starquery:updates:'
    notify = () => {
      if (!contents.isDestroyed() && trusted(contents.mainFrame))
        contents.send(prefix + 'state', updates.get())
    }
    const actions = {
      get: updates.get,
      check: updates.check,
      configure: updates.configure,
      download: updates.download,
      restart: () => updates.restart(stop),
      notes: () => {
        const { version } = updates.get()
        return shell.openExternal(version ? releasesUrl + '/tag/v' + version : releasesUrl)
      },
    }
    for (const [action, handler] of Object.entries(actions)) {
      ipcMain.handle(prefix + action, (event, arg) => {
        if (event.sender !== contents || !trusted(event.senderFrame))
          throw new Error('Untrusted window.')
        return handler(arg)
      })
    }
    contents.once('destroyed', () => {
      notify = undefined
      for (const action of Object.keys(actions)) ipcMain.removeHandler(prefix + action)
    })
  }
}
