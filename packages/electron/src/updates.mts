import type { AutoUpdater } from 'electron'
import {
  channelFor,
  fetchFeed,
  findUpdate,
  isVersion,
  releasesUrl,
  type DesktopUpdate,
  type UpdatePreferences,
} from '../../types/updates.mts'

export function nativeFeed(version: string, platform: string, arch: string) {
  if (!isVersion(version)) throw new Error('Invalid release version')
  const base = releasesUrl + '/download/v' + version
  // The target has already passed the channel and SemVer checks. Use a
  // version-specific Squirrel.Mac server response, including for prereleases.
  if (platform === 'darwin' && ['arm64', 'x64'].includes(arch))
    return { url: base + '/mac-' + arch + '.json' }
  if (platform === 'win32' && arch === 'x64') return { url: base }
}

function validPreferences(prefs: UpdatePreferences) {
  return (
    ['automatic', 'notify', 'off'].includes(prefs?.mode) &&
    ['stable', 'preview'].includes(prefs?.channel)
  )
}

type Options = {
  current: string
  platform: string
  arch: string
  updater?: AutoUpdater
  preferences?: UpdatePreferences
  save: (prefs: UpdatePreferences) => void
  emit: (state: DesktopUpdate) => void
  load?: typeof fetchFeed
}

export function createUpdates({
  current,
  platform,
  arch,
  updater,
  preferences,
  save,
  emit,
  load = fetchFeed,
}: Options) {
  const enabled = isVersion(current)
  const native = !!(enabled && updater && nativeFeed(current, platform, arch))
  let state: DesktopUpdate = {
    current,
    native,
    status: 'idle',
    mode: !enabled
      ? 'off'
      : preferences && validPreferences(preferences)
        ? preferences.mode
        : native
          ? 'automatic'
          : 'notify',
    channel:
      preferences && validPreferences(preferences) ? preferences.channel : channelFor(current),
  }
  if (!native && state.mode === 'automatic') state.mode = 'notify'
  function set(update: Partial<DesktopUpdate>) {
    state = { ...state, ...update }
    emit(state)
  }

  function failed() {
    if (state.status === 'downloading') set({ status: 'error' })
  }
  if (native) {
    updater!.on('error', failed)
    updater!.on('update-not-available', failed)
    updater!.on('update-downloaded', () => {
      if (state.status === 'downloading') set({ status: 'ready' })
    })
  }

  function download() {
    if (!native || state.manual || state.status !== 'available' || !state.version) return
    const feed = nativeFeed(state.version, platform, arch)
    if (!feed) return
    set({ status: 'downloading' })
    try {
      updater!.setFeedURL(feed)
      updater!.checkForUpdates()
    } catch {
      failed()
    }
  }

  async function check() {
    if (
      !enabled ||
      state.mode === 'off' ||
      ['checking', 'downloading', 'ready', 'restarting'].includes(state.status)
    )
      return
    set({ status: 'checking', version: undefined, manual: undefined })
    try {
      const feed = await load('desktop')
      const target = findUpdate(feed, current, state.channel)
      set({
        status: target ? 'available' : 'current',
        checkedAt: Date.now(),
        version: target?.version,
        manual: target?.manual,
      })
      if (state.mode === 'automatic') download()
    } catch {
      set({ status: 'error' })
    }
  }

  function configure(prefs: UpdatePreferences) {
    if (!enabled || !validPreferences(prefs) || (!native && prefs.mode === 'automatic'))
      throw new Error('Invalid update settings.')
    if (['checking', 'downloading', 'restarting'].includes(state.status)) return
    const next = { mode: prefs.mode, channel: prefs.channel }
    save(next)
    if (state.status === 'ready') {
      set(next) // A staged native update cannot be cancelled by changing preferences.
      return
    }
    set({ ...next, status: 'idle', checkedAt: undefined, version: undefined, manual: undefined })
    return check()
  }

  async function restart(stop: () => Promise<void>) {
    if (state.status !== 'ready' || !native) return
    set({ status: 'restarting' })
    try {
      await stop()
      updater!.quitAndInstall()
    } catch (error) {
      set({ status: 'ready' })
      throw error
    }
  }

  return { get: () => state, check, configure, download, restart }
}
