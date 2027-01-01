<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import DocsButton from './DocsButton.vue'

type PlatformTarget = 'macOS' | 'Windows' | 'Linux'

type GithubReleaseAsset = {
  name: string
  browser_download_url: string
}

type GithubLatestRelease = {
  html_url: string
  assets?: GithubReleaseAsset[]
}

const latestReleaseUrl = 'https://github.com/interaapps/starquery/releases/latest'
const githubLatestReleaseApi = 'https://api.github.com/repos/interaapps/starquery/releases/latest'
const platform = ref<PlatformTarget | null>(null)
const downloadUrl = ref(latestReleaseUrl)
const isLoading = ref(false)

const props = defineProps<{
  large?: boolean
}>()

const label = computed(() => {
  const action = props.large ? 'Download' : 'Install'
  if (platform.value) return `${action} for ${platform.value}`
  return props.large ? 'Download StarQuery' : 'Install'
})

function detectPlatform(): PlatformTarget | null {
  const value = `${navigator.platform} ${navigator.userAgent}`.toLowerCase()

  if (value.includes('mac')) {
    return 'macOS'
  }

  if (value.includes('win')) {
    return 'Windows'
  }

  if (value.includes('linux')) {
    return 'Linux'
  }

  return null
}

function getAssetMatchers(target: PlatformTarget) {
  if (target === 'macOS') {
    return [
      (name: string) => name.endsWith('.zip') && (name.includes('darwin') || name.includes('mac')),
      (name: string) => name.endsWith('.zip'),
    ]
  }

  if (target === 'Windows') {
    return [
      (name: string) => name.endsWith('.exe'),
      (name: string) => name.endsWith('.msix'),
      (name: string) => name.endsWith('.nupkg'),
    ]
  }

  return [
    (name: string) => name.endsWith('.deb'),
    (name: string) => name.endsWith('.rpm'),
    (name: string) => name.endsWith('.appimage'),
    (name: string) => name.endsWith('.tar.gz'),
  ]
}

function findBestAssetUrl(target: PlatformTarget, assets: GithubReleaseAsset[]) {
  const normalizedAssets = assets.map((asset) => ({
    ...asset,
    normalizedName: asset.name.toLowerCase(),
  }))

  for (const matcher of getAssetMatchers(target)) {
    const match = normalizedAssets.find((asset) => matcher(asset.normalizedName))
    if (match) {
      return match.browser_download_url
    }
  }

  return null
}

async function loadLatestReleaseAsset(target: PlatformTarget) {
  isLoading.value = true

  try {
    const response = await fetch(githubLatestReleaseApi, {
      headers: {
        Accept: 'application/vnd.github+json',
      },
    })

    if (!response.ok) {
      return
    }

    const release = (await response.json()) as GithubLatestRelease
    const assetUrl = findBestAssetUrl(target, release.assets ?? [])
    downloadUrl.value = assetUrl || release.html_url || latestReleaseUrl
  } catch {
    downloadUrl.value = latestReleaseUrl
  } finally {
    isLoading.value = false
  }
}

onMounted(() => {
  const detectedPlatform = detectPlatform()
  platform.value = detectedPlatform

  if (detectedPlatform) {
    void loadLatestReleaseAsset(detectedPlatform)
  }
})
</script>

<template>
  <DocsButton
    :href="downloadUrl"
    :large="large"
    target="_blank"
    rel="noreferrer"
    :aria-busy="isLoading"
  >
    <svg v-if="large" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 3v12m-5-5 5 5 5-5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />
    </svg>
    {{ label }}
  </DocsButton>
</template>
