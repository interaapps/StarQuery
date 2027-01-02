export function encode64(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary)
}

export function binaryBytes(value: unknown, plainBase64 = true): Uint8Array | undefined {
  if (value instanceof Uint8Array) return value
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (value && typeof value === 'object') {
    const record = value as {
      type?: string
      data?: unknown
      $binary?: { base64?: string } | string
    }
    let data = record.type === 'Buffer' ? record.data : value
    // JSON serialization of a Uint8Array (including Node SQLite) uses numeric keys.
    if (!Array.isArray(data) && Object.prototype.hasOwnProperty.call(value, '0')) {
      const keys = Object.keys(value)
      if (keys.length <= 8_000_000 && keys.every((k, i) => k === String(i)))
        data = Object.values(value)
    }
    if (
      Array.isArray(data) &&
      data.length <= 8_000_000 &&
      data.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
    )
      return Uint8Array.from(data)
    if (record.$binary) plainBase64 = true
    value = typeof record.$binary === 'string' ? record.$binary : record.$binary?.base64
  }
  if (typeof value !== 'string' || value.length > 12_000_000) return
  if (/^(?:\\x|0x)(?:[\da-f]{2})+$/i.test(value))
    return Uint8Array.from(value.slice(2).match(/../g)!, (x) => parseInt(x, 16))
  const text = value.replace(/^data:[^,]*;base64,/i, '')
  if (!plainBase64 && text === value) return
  const payload = text.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/')
  if (!payload || !/^[a-zA-Z0-9+/]+={0,2}$/.test(payload)) return
  try {
    return Uint8Array.from(atob(payload), (c) => c.charCodeAt(0))
  } catch {
    return
  }
}
export function binaryType(bytes: Uint8Array) {
  const magic = String.fromCharCode(...bytes.subarray(0, 12))
  if (magic.startsWith('%PDF-')) return 'application/pdf'
  if (magic.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (magic.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (/^GIF8[79]a/.test(magic)) return 'image/gif'
  if (magic.startsWith('RIFF') && magic.endsWith('WEBP')) return 'image/webp'
  return 'application/octet-stream'
}
export function hexDump(bytes: Uint8Array, offset = 0) {
  const lines: string[] = []
  for (let i = 0; i < bytes.length; i += 16) {
    const row = Array.from(bytes.subarray(i, i + 16))
    lines.push(
      (i + offset).toString(16).padStart(6, '0') +
        '  ' +
        row
          .map((n) => n.toString(16).padStart(2, '0'))
          .join(' ')
          .padEnd(47) +
        '  ' +
        row.map((n) => (n >= 32 && n < 127 ? String.fromCharCode(n) : '.')).join(''),
    )
  }
  return lines.join('\n')
}
