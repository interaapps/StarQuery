import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  channelFor,
  isVersion,
  newer,
  parseFeed,
  type Feed,
  type Product,
} from '../../packages/types/updates.mts'

export function versionFromTag(tag: string) {
  if (!tag.startsWith('v') || !isVersion(tag.slice(1)))
    throw new Error('Expected vX.Y.Z or an alpha, beta or rc release tag')
  return tag.slice(1)
}

export function prepareDesktop(version: string, dir = 'packages/electron') {
  const file = join(dir, 'package.json')
  const pkg = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, JSON.stringify({ ...pkg, version }, null, 2) + '\n')
}

// Every native feed is attached to one immutable release. The main process
// selects the tag before invoking Squirrel, including for preview → stable.
export function prepareAssets(dir: string, version: string, repo: string) {
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' })
  const asset = (name: string) => {
    const matches = files.filter((path) => path.split('/').pop() === name)
    if (matches.length !== 1) throw new Error('Missing or ambiguous release asset: ' + name)
    return join(dir, matches[0])
  }
  const packages = readFileSync(asset('RELEASES'), 'utf8').trim().split(/\r?\n/)
  const nupkg = 'starquery-' + version.replace(/-([a-z]+)\./, '-$1') + '-full.nupkg'
  if (!packages.some((line) => line.split(/\s+/)[1] === nupkg))
    throw new Error('Squirrel package does not match the tag')
  asset(nupkg)
  for (const ext of ['.exe', '.msix', '.deb', '.rpm']) {
    if (!files.some((file) => file.endsWith(ext))) throw new Error('Missing ' + ext)
  }
  for (const arch of ['arm64', 'x64']) {
    const name = 'StarQuery-darwin-' + arch + '-' + version + '.zip'
    const bytes = readFileSync(asset(name))
    const entry = {
      url: 'https://github.com/' + repo + '/releases/download/v' + version + '/' + name,
      name: 'StarQuery ' + version,
      version,
      size: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    }
    writeFileSync(join(dir, 'mac-' + arch + '.json'), JSON.stringify(entry) + '\n')
  }
}

export function advance(
  feed: Feed,
  version: string,
  product: Product,
  manual: boolean,
  dockerHub: boolean,
) {
  const key = channelFor(version)
  const previous = feed[key]
  if (previous && newer(previous.version, version)) return
  const next = { ...feed, [key]: product === 'docker' ? { version, dockerHub } : { version } }
  if (
    manual &&
    product === 'desktop' &&
    (!feed.manualThrough || newer(version, feed.manualThrough))
  ) {
    next.manualThrough = version
  }
  return parseFeed(next)
}

function promoteImages(version: string, hub: boolean) {
  const repo = process.env.GITHUB_REPOSITORY!.toLowerCase()
  const images = ['ghcr.io/' + repo + '-backend', 'ghcr.io/' + repo + '-frontend']
  if (hub) images.push('docker.io/interaapps/starquery', 'docker.io/interaapps/starquery-frontend')
  const tools = (...args: string[]) =>
    execFileSync('docker', ['buildx', 'imagetools', ...args], { encoding: 'utf8' })
  for (const image of images) {
    const index = JSON.parse(tools('inspect', '--raw', image + ':' + version))
    for (const arch of ['amd64', 'arm64']) {
      if (
        !index.manifests?.some(
          ({ platform }) => platform?.os === 'linux' && platform.architecture === arch,
        )
      )
        throw new Error(image + ' missing linux/' + arch)
    }
  }
  if (channelFor(version) === 'stable') {
    for (const image of images) tools('create', '--tag', image + ':latest', image + ':' + version)
  }
}

// A separate orphan branch keeps deployment metadata out of the source tree.
// A normal fast-forward push prevents concurrent Docker and desktop releases
// from overwriting one another. On a conflict, rebuild on the new parent.
export function publishFeed(product: Product, version: string, manual: boolean, hub: boolean) {
  const ref = 'refs/heads/updates'
  const path = product + '.json'
  const git = (args: string[], input?: string) =>
    execFileSync('git', args, {
      input,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_INDEX_FILE: join(process.env.RUNNER_TEMP!, 'updates-' + process.pid + '.index'),
      },
    }).trim()
  for (let attempt = 0; attempt < 4; attempt++) {
    const exists = git(['ls-remote', '--heads', 'origin', ref])
    if (exists) git(['fetch', '--depth=1', 'origin', ref])
    const parent = exists && git(['rev-parse', 'FETCH_HEAD'])
    const old =
      parent && git(['ls-tree', '--name-only', parent, path])
        ? git(['show', parent + ':' + path])
        : ''
    const feed = advance(old ? parseFeed(JSON.parse(old)) : {}, version, product, manual, hub)
    if (!feed) return
    if (product === 'docker') promoteImages(version, hub)
    const json = JSON.stringify(feed, null, 2)
    if (json === old) return
    git(['read-tree', parent || '--empty'])
    const blob = git(['hash-object', '-w', '--stdin'], json + '\n')
    git(['update-index', '--add', '--cacheinfo', '100644,' + blob + ',' + path])
    const tree = git(['write-tree'])
    const commit = git([
      '-c',
      'user.name=github-actions[bot]',
      '-c',
      'user.email=41898282+github-actions[bot]@users.noreply.github.com',
      'commit-tree',
      tree,
      ...(parent ? ['-p', parent] : []),
      '-m',
      product + ' v' + version,
    ])
    try {
      git(['push', 'origin', commit + ':' + ref])
      return
    } catch (error) {
      if (attempt === 3) throw error
    }
  }
}

if (import.meta.main) {
  const version = versionFromTag(process.env.GITHUB_REF_NAME!)
  const action = process.argv[2]
  if (action === 'prepare') {
    prepareDesktop(version)
    appendFileSync(process.env.GITHUB_ENV!, 'STARQUERY_RELEASE_VERSION=' + version + '\n')
  } else if (action === 'docker-version') {
    appendFileSync(process.env.GITHUB_OUTPUT!, 'version=' + version + '\n')
  } else if (action === 'assets') {
    prepareAssets('artifacts', version, process.env.GITHUB_REPOSITORY!)
    appendFileSync(
      process.env.GITHUB_OUTPUT!,
      'preview=' + (channelFor(version) === 'preview') + '\n',
    )
  } else if (action === 'desktop' || action === 'docker') {
    publishFeed(
      action,
      version,
      process.env.MANUAL_UPDATE_TAG === 'v' + version,
      Boolean(process.env.DOCKERHUB_USERNAME && process.env.DOCKERHUB_TOKEN),
    )
  } else throw new Error('Unknown release action')
}
