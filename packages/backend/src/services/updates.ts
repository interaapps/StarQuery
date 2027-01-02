import {
  channelFor,
  fetchFeed,
  findUpdate,
  isVersion,
  type ServerUpdate,
} from '../../../types/updates.mts'
import type { AppConfig } from '../config/app-config.ts'

export function createUpdateCheck(config: AppConfig, load = fetchFeed, now = Date.now) {
  const current = isVersion(config.releaseVersion) ? config.releaseVersion : 'dev'
  const channel = channelFor(current)
  const enabled = config.mode === 'hosted' && current !== 'dev' && config.updateChecks !== false
  let cached: ServerUpdate = { current, channel, status: 'disabled' }
  let pending: Promise<ServerUpdate> | undefined
  let lastAttempt = -Infinity

  async function check(): Promise<ServerUpdate> {
    try {
      const update = findUpdate(await load('docker'), current, channel)
      cached = {
        current,
        channel,
        checkedAt: now(),
        status: update ? 'available' : 'current',
        version: update?.version,
        dockerHub: update?.dockerHub,
      }
    } catch {
      cached = { current, channel, status: 'error', checkedAt: cached.checkedAt }
    }
    return cached
  }

  return async (manual = false) => {
    if (pending) return pending
    const ttl = manual ? 60_000 : cached.status === 'error' ? 15 * 60_000 : 24 * 60 * 60_000
    if (!enabled || now() - lastAttempt < ttl) return cached
    lastAttempt = now()
    pending = check().finally(() => {
      pending = undefined
    })
    return pending
  }
}
