export function remaining(ttl: unknown, elapsed: number) {
  if (typeof ttl !== 'number' || !Number.isFinite(ttl)) return '—'
  if (ttl === -1 || ttl === -1000) return 'Persistent'
  const seconds = Math.ceil((ttl - Math.max(0, elapsed)) / 1000)
  if (seconds <= 0) return 'Expired'
  if (seconds < 60) return seconds + ' s'
  const two = (n: number) => String(Math.floor(n) % 60).padStart(2, '0')
  return (
    (seconds >= 3600 ? Math.floor(seconds / 3600) + ':' : '') +
    two(seconds / 60) +
    ':' +
    two(seconds)
  )
}
