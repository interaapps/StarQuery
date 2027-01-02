import axios from 'axios'
import { ref } from 'vue'
import { getStoredAuthTokenForUrl } from '@/services/auth-storage'

export function normalizeServerUrl(url: string) {
  return url.trim().replace(/\/+$/, '')
}

export const activeRequests = ref(0)

export function createBackendClient(baseUrl: string) {
  const normalizedBaseUrl = normalizeServerUrl(baseUrl)

  const client = axios.create({
    baseURL: normalizedBaseUrl,
  })

  if (typeof window !== 'undefined' && window.starqueryDesktop?.updates) {
    const send = axios.getAdapter(client.defaults.adapter!)
    client.defaults.adapter = async (config) => {
      activeRequests.value++
      try {
        return await send(config)
      } finally {
        activeRequests.value--
      }
    }
  }

  client.interceptors.request.use((config) => {
    const token = getStoredAuthTokenForUrl(normalizedBaseUrl)
    if (token) {
      config.headers = config.headers ?? {}
      config.headers.Authorization = `Bearer ${token}`
    }

    return config
  })

  return client
}

export function buildWsUrl(baseUrl: string, path: string) {
  return `${normalizeServerUrl(baseUrl).replace(/^http/i, 'ws')}${path}`
}
