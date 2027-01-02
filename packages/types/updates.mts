// The same release policy is used by Actions, the desktop main process and hosted servers.
export const repository = 'interaapps/StarQuery'
export const releasesUrl = 'https://github.com/' + repository + '/releases'
export type Channel = 'stable' | 'preview'
export type Product = 'desktop' | 'docker'
export type Release = { version: string; dockerHub?: boolean }
export type Feed = Partial<Record<Channel, Release>> & { manualThrough?: string }

// Only ship stable versions and explicitly numbered (or initial) alpha, beta and rc tags.
// Ignore build metadata, test builds and arbitrary refs rather than using them in URLs.
function parts(value: unknown) {
  if (typeof value !== 'string' || value.length > 64) return
  const match =
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta|rc)(?:\.(0|[1-9]\d*))?)?$/.exec(value)
  if (!match) return
  const numbers = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    ['alpha', 'beta', 'rc', undefined].indexOf(match[4]),
    Number(match[5] ?? -1),
  ]
  if (numbers.every(Number.isSafeInteger)) return numbers
}

export function isVersion(value: unknown): value is string {
  return !!parts(value)
}

export function channelFor(version: string): Channel {
  return version.includes('-') ? 'preview' : 'stable'
}

export function newer(version: string, current: string) {
  const a = parts(version),
    b = parts(current)
  if (!a || !b) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] > b[i]
  }
  return false
}

export function parseFeed(value: unknown): Feed {
  if (!value || typeof value !== 'object') throw new Error('Invalid release feed')
  const feed = value as Feed
  if (!feed.stable && !feed.preview) throw new Error('Empty release feed')
  for (const key of ['stable', 'preview'] as const) {
    const entry = feed[key]
    if (entry === undefined) continue
    if (
      !isVersion(entry?.version) ||
      channelFor(entry.version) !== key ||
      (entry.dockerHub !== undefined && typeof entry.dockerHub !== 'boolean')
    )
      throw new Error('Invalid release')
  }
  if (feed.manualThrough !== undefined && !isVersion(feed.manualThrough))
    throw new Error('Invalid manual upgrade version')
  return feed
}

export function findUpdate(feed: Feed, current: string, channel: Channel) {
  let target = feed.stable
  if (
    channel === 'preview' &&
    feed.preview &&
    (!target || newer(feed.preview.version, target.version))
  )
    target = feed.preview
  if (!target || !newer(target.version, current)) return
  return {
    version: target.version,
    dockerHub: target.dockerHub === true,
    manual:
      !!feed.manualThrough &&
      newer(feed.manualThrough, current) &&
      !newer(feed.manualThrough, target.version),
  }
}

export async function fetchFeed(product: Product, signal = AbortSignal.timeout(6000)) {
  const response = await fetch(
    'https://raw.githubusercontent.com/' + repository + '/refs/heads/updates/' + product + '.json',
    {
      signal,
      redirect: 'error',
      credentials: 'omit',
    },
  )
  if (!response.ok || !response.body) throw new Error('Release feed unavailable')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let json = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    json += decoder.decode(value, { stream: true })
    if (json.length > 8192) {
      await reader.cancel()
      throw new Error('Oversized release feed')
    }
  }
  return parseFeed(JSON.parse(json + decoder.decode()))
}

export type ServerUpdate = {
  current: string
  channel: Channel
  status: 'disabled' | 'error' | 'current' | 'available'
  checkedAt?: number
  version?: string
  dockerHub?: boolean
}

export type UpdateMode = 'automatic' | 'notify' | 'off'
export type UpdatePreferences = { mode: UpdateMode; channel: Channel }
export type DesktopUpdate = UpdatePreferences & {
  current: string
  native: boolean
  status:
    | 'idle'
    | 'checking'
    | 'current'
    | 'available'
    | 'downloading'
    | 'ready'
    | 'error'
    | 'restarting'
  checkedAt?: number
  version?: string
  manual?: boolean
}
export type UpdateBridge = {
  get: () => Promise<DesktopUpdate>
  configure: (preferences: UpdatePreferences) => Promise<void>
  check: () => Promise<void>
  download: () => Promise<void>
  restart: () => Promise<void>
  notes: () => Promise<void>
  subscribe: (handler: (state: DesktopUpdate) => void) => () => void
}
