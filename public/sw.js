// The production build prepends this configuration. Development does not register it.
const config = self.__TIME2PLAN_OFFLINE__
if (!config?.buildId || !Array.isArray(config.assets)) {
  throw new Error('Offline configuration is missing; run npm run build')
}

const CACHE_PREFIX = `time2plan-assets:${self.registration.scope}:`
const CACHE_NAME = `${CACHE_PREFIX}${config.buildId}`
const INDEX_URL = new URL('index.html', self.registration.scope).href
const assets = config.assets.map((asset) => ({
  url: new URL(asset.path, self.registration.scope).href,
  integrity: asset.integrity,
}))
const assetURLs = new Set(assets.map((asset) => asset.url))

if (!assetURLs.has(INDEX_URL) || assets.some((asset) =>
  !asset.url.startsWith(self.registration.scope) || !asset.integrity
)) {
  throw new Error('Offline asset configuration is incomplete')
}

let preparation = null

function prepareCache() {
  if (!preparation) {
    preparation = (async () => {
      const existed = await caches.has(CACHE_NAME)
      try {
        const cache = await caches.open(CACHE_NAME)
        // Reject responses belonging to a different build, including stale HTML.
        await cache.addAll(assets.map((asset) => new Request(asset.url, {
          cache: 'reload',
          integrity: asset.integrity,
        })))
      } catch (error) {
        if (!existed) await caches.delete(CACHE_NAME)
        throw error
      }
    })().finally(() => { preparation = null })
  }
  return preparation
}

async function getOfflineStatus() {
  if (!await caches.has(CACHE_NAME)) {
    return { ready: false, buildId: config.buildId, missing: [...assetURLs] }
  }
  const cache = await caches.open(CACHE_NAME)
  const results = await Promise.all(assets.map(async ({ url }) => ({
    url,
    present: Boolean((await cache.match(url))?.ok),
  })))
  const missing = results.filter((result) => !result.present).map((result) => result.url)
  return { ready: missing.length === 0, buildId: config.buildId, missing }
}

self.addEventListener('install', (event) => {
  // Keep the normal waiting lifecycle so open pages retain their matching build.
  event.waitUntil(prepareCache())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    !url.href.startsWith(self.registration.scope)
  ) return

  const isNavigation = request.mode === 'navigate'
  if (!isNavigation && !assetURLs.has(url.href)) return

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME)
    const response = await cache.match(isNavigation ? INDEX_URL : request)
    return response ?? fetch(request)
  })())
})

self.addEventListener('message', (event) => {
  const type = event.data?.type
  const reply = event.ports[0]
  if (!reply || !['GET_OFFLINE_STATUS', 'PREPARE_OFFLINE'].includes(type)) return

  event.waitUntil((async () => {
    try {
      if (type === 'PREPARE_OFFLINE') await prepareCache()
      reply.postMessage(await getOfflineStatus())
    } catch (error) {
      reply.postMessage({ ready: false, buildId: config.buildId, error: String(error) })
    } finally {
      reply.close()
    }
  })())
})
