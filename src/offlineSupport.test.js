import test from 'node:test'
import assert from 'node:assert/strict'
import { requestOfflineStatus, watchOfflineSupport } from './offlineSupport.js'

class Worker extends EventTarget {
  state = 'activated'
  calls = []
  result = { ready: true, buildId: 'test', missing: [] }

  postMessage(message, [reply]) {
    this.calls.push(message.type)
    reply.postMessage(this.result)
  }
}

function fixture({ controlled = true, registerError = null, existing = true } = {}) {
  const worker = new Worker()
  const registration = new EventTarget()
  Object.assign(registration, { active: controlled ? worker : null, installing: null, waiting: null })
  const serviceWorkers = new EventTarget()
  Object.assign(serviceWorkers, {
    controller: controlled ? worker : null,
    ready: Promise.resolve(registration),
    getRegistration: async () => existing ? registration : undefined,
    register: async () => {
      if (registerError) throw registerError
      return registration
    },
  })
  const events = new EventTarget()
  const changes = []
  let state = {}
  const start = (options = {}) => watchOfflineSupport({
    serviceWorkers, events,
    workerURL: 'http://localhost:4173/sw.js',
    setupTimeoutMs: 500,
    requestTimeoutMs: 100,
    onChange: (patch) => {
      changes.push(patch)
      state = { ...state, ...patch }
    },
    ...options,
  })
  return { worker, registration, serviceWorkers, events, changes, start, state: () => state }
}

async function until(condition) {
  const deadline = Date.now() + 1500
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for lifecycle result')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

test('offline requests return responses and distinguish explicit repair', async () => {
  const worker = new Worker()
  assert.equal((await requestOfflineStatus(worker)).ready, true)
  await requestOfflineStatus(worker, { prepare: true })
  assert.deepEqual(worker.calls, ['GET_OFFLINE_STATUS', 'PREPARE_OFFLINE'])
})

test('a silent worker times out rather than leaving preparation pending forever', async () => {
  await assert.rejects(
    requestOfflineStatus({ postMessage() {} }, { timeoutMs: 10 }),
    /did not respond/,
  )
})

test('a cancelled request rejects with AbortError', async () => {
  const controller = new AbortController()
  const pending = requestOfflineStatus({ postMessage() {} }, { signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
})

test('malformed responses and synchronous messaging errors are rejected', async () => {
  const worker = new Worker()
  worker.result = { missing: [] }
  await assert.rejects(requestOfflineStatus(worker), /invalid response/)
  await assert.rejects(requestOfflineStatus({ postMessage() { throw new Error('Detached worker') } }), /Detached/)
})

test('an existing offline page remains ready when a network registration check fails', async (t) => {
  const setup = fixture({ registerError: new Error('Offline') })
  t.after(setup.start())
  await until(() => setup.state().phase === 'ready')
  assert.equal(setup.state().error, '')
})

test('registration failures are visible and initial setup is not called ready', async (t) => {
  const setup = fixture({ controlled: false, existing: false, registerError: new Error('Blocked') })
  t.after(setup.start())
  await until(() => setup.state().phase === 'unconfirmed')
  assert.match(setup.state().error, /Blocked/)
})

test('an already waiting update is reported without changing current cache readiness', async (t) => {
  const setup = fixture()
  setup.registration.waiting = new Worker()
  t.after(setup.start())
  await until(() => setup.state().phase === 'ready')
  assert.equal(setup.state().updateAvailable, true)
})

test('updates installed while the page is open produce a notice; a controller change clears it', async (t) => {
  const setup = fixture()
  t.after(setup.start())
  await until(() => setup.state().phase === 'ready')
  const installing = new Worker()
  installing.state = 'installing'
  setup.registration.installing = installing
  setup.registration.dispatchEvent(new Event('updatefound'))
  installing.state = 'installed'
  setup.registration.waiting = installing
  installing.dispatchEvent(new Event('statechange'))
  assert.equal(setup.state().updateAvailable, true)
  setup.registration.waiting = null
  setup.serviceWorkers.controller = installing
  setup.serviceWorkers.dispatchEvent(new Event('controllerchange'))
  await until(() => installing.calls.length > 0)
  assert.equal(setup.state().updateAvailable, false)
})

test('missing files stay unconfirmed; retry asks the worker to prepare them', async (t) => {
  const setup = fixture()
  setup.worker.result = { ready: false, missing: ['app.js'] }
  const stop = setup.start()
  await until(() => setup.state().phase === 'unconfirmed')
  stop()
  setup.worker.result = { ready: true, missing: [] }
  t.after(setup.start({ repair: true }))
  await until(() => setup.state().phase === 'ready')
  assert.ok(setup.worker.calls.includes('PREPARE_OFFLINE'))
})

test('failed update installation preserves readiness of the current cached version', async (t) => {
  const setup = fixture()
  t.after(setup.start())
  await until(() => setup.state().phase === 'ready')
  const installing = new Worker()
  installing.state = 'installing'
  setup.registration.installing = installing
  setup.registration.dispatchEvent(new Event('updatefound'))
  installing.state = 'redundant'
  installing.dispatchEvent(new Event('statechange'))
  assert.equal(setup.state().phase, 'ready')
  assert.match(setup.state().updateError, /could not be prepared/)
})

test('effect cleanup detaches listeners and ignores late readiness results', async () => {
  const setup = fixture()
  const stop = setup.start()
  await until(() => setup.state().phase === 'ready')
  stop()
  const count = setup.changes.length
  const calls = setup.worker.calls.length
  setup.events.dispatchEvent(new Event('focus'))
  setup.events.dispatchEvent(new Event('online'))
  setup.serviceWorkers.dispatchEvent(new Event('controllerchange'))
  setup.registration.dispatchEvent(new Event('updatefound'))
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(setup.changes.length, count)
  assert.equal(setup.worker.calls.length, calls)
})
