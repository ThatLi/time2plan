import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const source = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8')
const scope = 'http://localhost:4173/planner/'
const paths = ['index.html', 'assets/app.js', 'assets/app.css']
const cacheName = `time2plan-assets:${scope}:current`

function workerFixture() {
  const handlers = new Map()
  const stores = new Map()
  const requests = []
  let online = true
  let claimed = false
  const fetchResource = async (request) => {
    requests.push(request)
    if (!online) throw new Error('Network unavailable')
    return new Response(request.url.endsWith('index.html') ? '<h1>Time2Plan</h1>' : 'asset')
  }
  const caches = {
    has: async (name) => stores.has(name),
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    open: async (name) => {
      if (!stores.has(name)) stores.set(name, new Map())
      const entries = stores.get(name)
      return {
        match: async (request) => entries.get(typeof request === 'string' ? request : request.url)?.clone(),
        addAll: async (items) => {
          // Model Cache.addAll's all-or-nothing batch, not browser HTTP behavior.
          const responses = await Promise.all(items.map(fetchResource))
          items.forEach((request, index) => entries.set(request.url, responses[index]))
        },
      }
    },
  }
  const self = {
    __TIME2PLAN_OFFLINE__: {
      buildId: 'current',
      assets: paths.map((path) => ({ path, integrity: 'sha256-test' })),
    },
    registration: { scope },
    location: new URL(`${scope}sw.js`),
    clients: { claim: async () => { claimed = true } },
    addEventListener: (type, handler) => handlers.set(type, handler),
  }
  vm.runInNewContext(source, { self, caches, Request, URL, fetch: fetchResource })

  async function lifecycle(type) {
    let completion
    handlers.get(type)({ waitUntil: (promise) => { completion = promise } })
    await completion
  }
  async function message(type = 'GET_OFFLINE_STATUS') {
    let result
    let completion
    handlers.get('message')({
      data: { type },
      ports: [{ postMessage: (value) => { result = JSON.parse(JSON.stringify(value)) }, close() {} }],
      waitUntil: (promise) => { completion = promise },
    })
    await completion
    return result
  }
  function resource(url, { navigate = false, method = 'GET' } = {}) {
    let result
    handlers.get('fetch')({
      request: { url, method, mode: navigate ? 'navigate' : 'cors' },
      respondWith: (promise) => { result = promise },
    })
    return result
  }
  return {
    lifecycle, message, resource, stores, requests,
    offline: () => { online = false },
    claimed: () => claimed,
  }
}

test('worker precaches its complete build using fresh, integrity-checked requests', async () => {
  const worker = workerFixture()
  await worker.lifecycle('install')
  assert.equal(worker.requests.length, paths.length)
  assert.ok(worker.requests.every((request) => request.cache === 'reload' && request.integrity))
  assert.deepEqual(await worker.message(), { ready: true, buildId: 'current', missing: [] })
})

test('offline navigations (including query strings) and bundled assets use stored responses', async () => {
  const worker = workerFixture()
  await worker.lifecycle('install')
  worker.offline()
  const html = await worker.resource(`${scope}?week=2026-12-14`, { navigate: true })
  assert.match(await html.text(), /Time2Plan/)
  assert.equal(await (await worker.resource(`${scope}assets/app.js`)).text(), 'asset')
  assert.equal(worker.requests.length, paths.length)
})

test('unrelated origins, paths, methods, and resources are not intercepted', () => {
  const worker = workerFixture()
  assert.equal(worker.resource('https://example.com/', { navigate: true }), undefined)
  assert.equal(worker.resource('http://localhost:4173/other/', { navigate: true }), undefined)
  assert.equal(worker.resource(`${scope}index.html`, { method: 'POST' }), undefined)
  assert.equal(worker.resource(`${scope}unrelated.json`), undefined)
})

test('activation removes only older caches for this app scope', async () => {
  const worker = workerFixture()
  const old = `time2plan-assets:${scope}:old`
  const other = 'time2plan-assets:http://localhost:4173/other/:old'
  worker.stores.set(old, new Map())
  worker.stores.set(other, new Map())
  worker.stores.set('unrelated-cache', new Map())
  await worker.lifecycle('install')
  await worker.lifecycle('activate')
  assert.ok(!worker.stores.has(old))
  assert.ok(worker.stores.has(other))
  assert.ok(worker.stores.has('unrelated-cache'))
  assert.ok(worker.stores.has(cacheName))
  assert.ok(worker.claimed())
})

test('a failed install removes its empty cache and preserves previous offline builds', async () => {
  const worker = workerFixture()
  const old = `time2plan-assets:${scope}:old`
  worker.stores.set(old, new Map())
  worker.offline()
  await assert.rejects(worker.lifecycle('install'), /Network unavailable/)
  assert.ok(worker.stores.has(old))
  assert.ok(!worker.stores.has(cacheName))
})

test('missing assets are reported accurately and explicit preparation repairs the cache', async () => {
  const worker = workerFixture()
  await worker.lifecycle('install')
  worker.stores.get(cacheName).delete(`${scope}assets/app.css`)
  assert.deepEqual((await worker.message()).missing, [`${scope}assets/app.css`])
  assert.equal((await worker.message()).ready, false)
  assert.equal((await worker.message('PREPARE_OFFLINE')).ready, true)
})

test('a failed repair preserves existing cached records and reports failure', async () => {
  const worker = workerFixture()
  await worker.lifecycle('install')
  worker.stores.get(cacheName).delete(`${scope}assets/app.css`)
  worker.offline()
  const result = await worker.message('PREPARE_OFFLINE')
  assert.equal(result.ready, false)
  assert.match(result.error, /Network unavailable/)
  assert.ok(worker.stores.get(cacheName).has(`${scope}index.html`))
})
