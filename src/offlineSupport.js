// One request/reply channel per operation. The worker can be stopped and restarted
// by the browser; callers never depend on its in-memory state surviving.
export function requestOfflineStatus(worker, {
  prepare = false,
  timeoutMs = 8000,
  signal,
} = {}) {
  return new Promise((resolve, reject) => {
    if (!worker) {
      reject(new Error('No service worker controls this page yet'))
      return
    }

    const channel = new MessageChannel()
    let settled = false
    const finish = (callback, value) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      signal?.removeEventListener('abort', abort)
      channel.port1.close()
      channel.port2.close()
      callback(value)
    }
    const abort = () => finish(reject, new DOMException('Check cancelled', 'AbortError'))
    const timeout = setTimeout(() => {
      finish(reject, new Error('The offline worker did not respond. Try again after updating the app.'))
    }, timeoutMs)

    channel.port1.onmessage = (event) => {
      if (typeof event.data?.ready !== 'boolean') {
        finish(reject, new Error('The offline worker returned an invalid response'))
      } else {
        finish(resolve, event.data)
      }
    }
    channel.port1.onmessageerror = () => {
      finish(reject, new Error('The offline response could not be read'))
    }
    signal?.addEventListener('abort', abort, { once: true })

    if (signal?.aborted) {
      abort()
      return
    }
    try {
      worker.postMessage(
        { type: prepare ? 'PREPARE_OFFLINE' : 'GET_OFFLINE_STATUS' },
        [channel.port2],
      )
    } catch (error) {
      finish(reject, error)
    }
  })
}

// Browser objects are explicit inputs so lifecycle/error behavior can also be
// checked without touching a user's existing service-worker registration.
export function watchOfflineSupport({
  serviceWorkers,
  events,
  workerURL,
  onChange,
  repair = false,
  setupTimeoutMs = 20000,
  requestTimeoutMs = 8000,
}) {
  let active = true
  let registration = null
  let checkAbort = null
  let checkWorker = null
  let checkPromise = null
  let requestNumber = 0
  let repairPending = repair
  const workers = new Map()

  const publish = (patch) => { if (active) onChange(patch) }
  const setupTimer = setTimeout(() => publish({
    phase: 'unconfirmed',
    error: 'Offline preparation is still incomplete. Connect to the internet and try again.',
  }), setupTimeoutMs)

  function check() {
    if (!active) return Promise.resolve()
    const worker = serviceWorkers.controller
    if (!worker) return Promise.resolve()
    if (checkWorker === worker && checkPromise) return checkPromise

    checkAbort?.abort()
    checkAbort = new AbortController()
    checkWorker = worker
    const number = ++requestNumber
    const prepare = repairPending
    repairPending = false

    checkPromise = requestOfflineStatus(worker, {
      prepare,
      signal: checkAbort.signal,
      timeoutMs: prepare ? setupTimeoutMs : requestTimeoutMs,
    }).then((result) => {
      if (!active || number !== requestNumber || serviceWorkers.controller !== worker) return
      clearTimeout(setupTimer)
      publish({
        phase: result.ready ? 'ready' : 'unconfirmed',
        error: result.ready ? '' : (result.error || 'Some application files are missing. Reconnect and retry offline setup.'),
      })
    }).catch((error) => {
      if (!active || number !== requestNumber || error.name === 'AbortError') return
      clearTimeout(setupTimer)
      publish({ phase: 'unconfirmed', error: String(error.message || error) })
    }).finally(() => {
      if (number === requestNumber) checkPromise = null
    })
    return checkPromise
  }

  function watchInstalling() {
    const worker = registration?.installing
    if (!worker || workers.has(worker)) return

    const changed = () => {
      if (!active) return
      if (worker.state === 'installed') {
        publish({ updateAvailable: Boolean(serviceWorkers.controller), updateError: '' })
      } else if (worker.state === 'redundant') {
        if (serviceWorkers.controller) {
          publish({ updateError: 'An app update could not be prepared. The current version can still be used.' })
        } else {
          clearTimeout(setupTimer)
          publish({ phase: 'unconfirmed', error: 'Offline installation failed. Reconnect and retry offline setup.' })
        }
      } else {
        return
      }
      worker.removeEventListener('statechange', changed)
      workers.delete(worker)
    }
    workers.set(worker, changed)
    worker.addEventListener('statechange', changed)
    changed()
  }

  function attach(value) {
    if (!active || !value) return
    if (registration !== value) {
      registration?.removeEventListener('updatefound', watchInstalling)
      registration = value
      registration.addEventListener('updatefound', watchInstalling)
    }
    publish({ updateAvailable: Boolean(registration.waiting) })
    watchInstalling()
  }

  const controllerChanged = () => {
    publish({ updateAvailable: Boolean(registration?.waiting) })
    check()
  }
  serviceWorkers.addEventListener('controllerchange', controllerChanged)
  events.addEventListener('focus', check)
  events.addEventListener('online', check)

  async function start() {
    // Existing controlled pages can confirm readiness even with no network.
    try {
      const existing = await serviceWorkers.getRegistration(workerURL)
      if (!active) return
      attach(existing)
      if (serviceWorkers.controller) await check()
    } catch {
      // Registration below can recover if lookup failed or no worker exists yet.
    }
    if (!active) return

    try {
      attach(await serviceWorkers.register(workerURL, { updateViaCache: 'none' }))
    } catch (error) {
      if (!active) return
      if (!serviceWorkers.controller) {
        clearTimeout(setupTimer)
        publish({ phase: 'unconfirmed', error: `Offline setup could not start: ${error.message || error}` })
      }
      return
    }
    if (!active) return
    const ready = await serviceWorkers.ready
    if (!active) return
    attach(ready)
    await check()
  }
  start().catch((error) => {
    clearTimeout(setupTimer)
    publish({ phase: 'unconfirmed', error: String(error.message || error) })
  })

  return () => {
    active = false
    clearTimeout(setupTimer)
    checkAbort?.abort()
    registration?.removeEventListener('updatefound', watchInstalling)
    for (const [worker, listener] of workers) worker.removeEventListener('statechange', listener)
    serviceWorkers.removeEventListener('controllerchange', controllerChanged)
    events.removeEventListener('focus', check)
    events.removeEventListener('online', check)
  }
}
