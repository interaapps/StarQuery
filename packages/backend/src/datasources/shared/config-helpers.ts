// Whitespace is part of a password, including when it comes from a bootstrap variable.
function normalizeString(key: string, value: string) {
  return key === 'password' ? value : value.trim()
}

export function requireString(config: Record<string, unknown>, key: string, label = key) {
  const value = config[key]
  const normalized = typeof value === 'string' ? normalizeString(key, value) : ''
  if (!normalized) {
    throw new Error(`Datasource config requires ${label}`)
  }

  return normalized
}

export function optionalString(config: Record<string, unknown>, key: string) {
  const value = config[key]
  if (value === undefined || value === null || value === '') {
    return undefined
  }

  return normalizeString(key, String(value)) || undefined
}

export function requirePort(config: Record<string, unknown>, fallback: number, key = 'port') {
  const value = config[key]
  const nextValue = Number(value ?? fallback)
  if (!Number.isFinite(nextValue) || nextValue <= 0) {
    throw new Error(`Datasource config requires a valid ${key}`)
  }

  return nextValue
}

export function optionalBoolean(config: Record<string, unknown>, key: string, fallback = false) {
  const value = config[key]
  if (value === undefined || value === null || value === '') {
    return fallback
  }

  if (typeof value === 'boolean') {
    return value
  }

  if (typeof value === 'string') {
    return value.toLowerCase() === 'true'
  }

  return Boolean(value)
}
