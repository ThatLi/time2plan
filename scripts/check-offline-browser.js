// Optional end-to-end check using an isolated Chrome/Edge/Firefox profile and Node's
// built-in WebSocket. No application data from the user's browser is accessed.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { access, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve, sep } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { prepareOffline } from './prepare-offline.js'
import { runCalendarAcceptance } from './calendar-acceptance.js'

const project = fileURLToPath(new URL('../', import.meta.url))
const basePath = '/time2plan/'
const temporary = await mkdtemp(join(tmpdir(), 'time2plan-browser-'))
let root = join(project, 'dist')
let browser
let socket
let serverListening = false
let nextId = 0
const pending = new Map()
const firefox = process.argv.includes('--firefox')
const edge = process.argv.includes('--edge')
let firefoxCapabilities
let sharingService
let originalRoot = root

const server = createServer(async (request, response) => {
  try {
    if (sharingService && request.url.startsWith('/sharing-api')) {
      await sharingService.handle(request, response)
      return
    }
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
    if (pathname === '/worker-status') {
      response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
        .end('<!doctype html><title>Worker lifecycle probe</title>')
      return
    }
    if (!pathname.startsWith(basePath)) {
      response.writeHead(404).end('Not found')
      return
    }
    const path = resolve(root, pathname.slice(basePath.length) || 'index.html')
    if (!path.startsWith(`${resolve(root)}${sep}`)) {
      response.writeHead(403).end()
      return
    }
    const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }
    const contents = await readFile(path)
    response.writeHead(200, {
      'Content-Type': mime[extname(path)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    }).end(contents)
  } catch {
    response.writeHead(404).end('Not found')
  }
})

async function until(check, label, timeout = 20000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await check()) return
    await new Promise((done) => setTimeout(done, 100))
  }
  throw new Error(`Timed out: ${label}`)
}

function send(method, params = {}, sessionId) {
  return new Promise((resolveCommand, reject) => {
    const id = ++nextId
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error(`Browser command timed out: ${method}`))
    }, 20000)
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolveCommand(value) },
      reject: (error) => { clearTimeout(timer); reject(error) },
    })
    socket.send(JSON.stringify({ id, method, params, sessionId }))
  })
}

// Keep the cases identical across Chromium's CDP and Firefox's native BiDi.
async function command(method, params = {}, sessionId) {
  if (!firefox) return send(method, params, sessionId)
  const context = sessionId
  switch (method) {
    case 'Browser.getVersion': return { product: `Firefox/${firefoxCapabilities.browserVersion}` }
    case 'Browser.setDownloadBehavior':
    case 'Page.enable':
    case 'Network.enable':
    case 'Network.setCacheDisabled': return {}
    case 'Target.createTarget': {
      const result = await send('browsingContext.create', { type: 'tab' })
      return { targetId: result.context }
    }
    case 'Target.attachToTarget': return { sessionId: params.targetId }
    case 'Target.closeTarget': return send('browsingContext.close', { context: params.targetId })
    case 'Page.navigate': return send('browsingContext.navigate', { context, url: params.url, wait: 'complete' })
    case 'Page.reload': return send('browsingContext.reload', { context, wait: 'complete' })
    case 'Emulation.setDeviceMetricsOverride': return send('browsingContext.setViewport', {
      context, viewport: { width: params.width, height: params.height }, devicePixelRatio: 1,
    })
    case 'Runtime.evaluate': {
      const result = await send('script.evaluate', {
        expression: `(async () => JSON.stringify(await eval(${JSON.stringify(params.expression)})))()`,
        target: { context }, awaitPromise: true, userActivation: true,
      })
      if (result.type === 'exception') return { exceptionDetails: result.exceptionDetails }
      return { result: { value: result.result.type === 'undefined' ? undefined : JSON.parse(result.result.value) } }
    }
    case 'Input.dispatchMouseEvent': {
      const action = params.type === 'mouseMoved'
        ? { type: 'pointerMove', x: Math.round(params.x), y: Math.round(params.y), duration: 30, origin: 'viewport' }
        : { type: params.type === 'mousePressed' ? 'pointerDown' : 'pointerUp', button: 0 }
      return send('input.performActions', { context, actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [action] }] })
    }
    case 'DOM.getDocument': return { root: { nodeId: 0 } }
    case 'DOM.querySelector': {
      const result = await send('script.evaluate', {
        expression: `document.querySelector(${JSON.stringify(params.selector)})`, target: { context }, awaitPromise: false,
      })
      return { nodeId: result.result.sharedId }
    }
    case 'DOM.setFileInputFiles': return send('input.setFiles', { context, element: { sharedId: params.nodeId }, files: params.files })
    case 'Browser.close': return send('browser.close')
    default: throw new Error(`Browser adapter does not support ${method}`)
  }
}

async function evaluate(page, expression) {
  const result = await command('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  }, page.sessionId)
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
  return result.result.value
}

async function pageAt(url) {
  const { targetId } = await command('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await command('Target.attachToTarget', { targetId, flatten: true })
  const page = { targetId, sessionId }
  await command('Page.enable', {}, sessionId)
  await command('Network.enable', {}, sessionId)
  await command('Network.setCacheDisabled', { cacheDisabled: true }, sessionId)
  await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1800, deviceScaleFactor: 1, mobile: false }, sessionId)
  await command('Page.navigate', { url }, sessionId)
  return page
}

async function ready(page) {
  await until(() => evaluate(page,
    'document.body?.textContent.includes("Ready to reopen offline.") && document.body.textContent.includes("Saved in this browser.")'), 'offline and calendar readiness')
}

async function rename(page, from, to) {
  await evaluate(page, `[...document.querySelectorAll('button.activity-name')].find(button => button.textContent.trim() === ${JSON.stringify(from)}).click()`)
  await until(() => evaluate(page, 'Boolean(document.querySelector(".activity-form input[type=text]"))'), 'rename form')
  await evaluate(page, `{
    const input = document.querySelector('.activity-form input[type=text]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(to)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }`)
  await evaluate(page, 'document.querySelector(".activity-form input[type=text]").form.requestSubmit()')
  await until(() => evaluate(page, `[...document.querySelectorAll('button.activity-name')].some(button => button.textContent.trim() === ${JSON.stringify(to)}) && document.body.textContent.includes('Saved in this browser.')`), 'offline rename save')
}

try {
  const candidates = firefox ? [process.env.FIREFOX_PATH,
    'C:\\Program Files (x86)\\Mozilla Firefox\\firefox.exe', 'C:\\Program Files\\Mozilla Firefox\\firefox.exe', '/usr/bin/firefox',
  ].filter(Boolean) : edge ? ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'] : [process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean)
  let executable
  for (const candidate of candidates) {
    try { await access(candidate); executable = candidate; break } catch { /* Try the next installed browser. */ }
  }
  if (!executable) throw new Error('Set CHROME_PATH or FIREFOX_PATH to an installed browser executable')

  const downloads = join(temporary, 'downloads')
  await mkdir(downloads, { recursive: true })
  if (firefox) {
    await mkdir(join(temporary, 'profile'), { recursive: true })
    const preferences = {
      'browser.cache.disk.enable': false,
      'browser.cache.memory.enable': false,
      'browser.startup.homepage': 'about:blank',
      'browser.download.folderList': 2,
      'browser.download.dir': downloads,
      'browser.download.useDownloadDir': true,
      'browser.helperApps.neverAsk.saveToDisk': 'application/json',
      'browser.download.always_ask_before_handling_new_types': false,
    }
    await writeFile(join(temporary, 'profile', 'user.js'), Object.entries(preferences)
      .map(([key, value]) => `user_pref(${JSON.stringify(key)}, ${JSON.stringify(value)});`).join('\n'))
  }

  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  serverListening = true
  const appURL = `http://127.0.0.1:${server.address().port}${basePath}`
  if (process.argv.includes('--sharing')) {
    const { sharingTestService } = await import('./sharing-browser.js')
    sharingService = await sharingTestService()
    root = join(temporary, 'sharing-build')
    await new Promise((done, reject) => {
      const build = spawn(process.execPath, [join(project, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', root], {
        cwd: project, env: { ...process.env, VITE_SHARING_API_URL: new URL('/sharing-api', appURL).href },
        windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      })
      let output = ''
      build.stdout.on('data', chunk => { output += chunk })
      build.stderr.on('data', chunk => { output += chunk })
      build.once('error', reject)
      build.once('exit', code => code === 0 ? done() : reject(new Error(output)))
    })
    await prepareOffline(root, join(project, 'public', 'sw.js'))
    originalRoot = root
  }
  const endpoint = await new Promise((resolveEndpoint, reject) => {
    browser = spawn(executable, firefox ? [
      '--headless', '-no-remote', '-profile', join(temporary, 'profile'), '--remote-debugging-port', '0', 'about:blank',
    ] : [
      '--headless=new', '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--disable-background-networking',
      `--user-data-dir=${join(temporary, 'profile')}`,
      '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', 'about:blank',
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const timer = setTimeout(() => reject(new Error('Headless browser did not start')), 20000)
    browser.once('error', (error) => { clearTimeout(timer); reject(error) })
    const inspect = (chunk) => {
      const match = chunk.toString().match(firefox ? /WebDriver BiDi listening on (ws:\/\/\S+)/ : /DevTools listening on (ws:\/\/\S+)/)
      if (match) { clearTimeout(timer); resolveEndpoint(firefox ? `${match[1].replace(/\/$/, '')}/session` : match[1]) }
    }
    browser.stderr.on('data', inspect)
    browser.stdout.on('data', inspect)
  })
  socket = new WebSocket(endpoint)
  await new Promise((done, reject) => { socket.onopen = done; socket.onerror = reject })
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data)
    const call = pending.get(message.id)
    if (!call) return
    pending.delete(message.id)
    if (message.error) call.reject(new Error(`${JSON.stringify(message.error)} ${message.message || ''}`))
    else call.resolve(message.result)
  }

  if (firefox) firefoxCapabilities = (await send('session.new', { capabilities: { alwaysMatch: {} } })).capabilities
  console.log(`BROWSER: ${(await command('Browser.getVersion')).product}`)
  await command('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads })
  let page = await pageAt(appURL)
  await ready(page)
  assert.equal(await evaluate(page, 'navigator.serviceWorker.controller.scriptURL'), `${appURL}sw.js`)
  assert.equal(await evaluate(page, '(async () => (await navigator.serviceWorker.getRegistration()).scope)()'), appURL)
  console.log('PASS: production app installs its worker and confirms the full cache')

  if (sharingService) {
    const { runSharingAcceptance } = await import('./sharing-browser.js')
    await runSharingAcceptance({
      evaluate: expression => evaluate(page, expression),
      navigate: url => command('Page.navigate', { url }, page.sessionId),
      reload: () => command('Page.reload', {}, page.sessionId),
      rename: (from, to) => rename(page, from, to),
    }, sharingService)
    await ready(page)
  }

  if (process.argv.includes('--acceptance')) {
    let held = false
    await runCalendarAcceptance({
      evaluate: (expression) => evaluate(page, expression),
      viewport: (width, height) => command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, page.sessionId),
      reload: () => command('Page.reload', {}, page.sessionId),
      pointer: async (type, point) => {
        if (type === 'down') held = true
        if (type === 'up') held = false
        await command('Input.dispatchMouseEvent', {
          type: { move: 'mouseMoved', down: 'mousePressed', up: 'mouseReleased' }[type],
          x: point.x, y: point.y, button: held || type === 'up' ? 'left' : 'none', buttons: held ? 1 : 0, clickCount: 1,
        }, page.sessionId)
      },
    })
    await ready(page)
  }

  await evaluate(page, `(async () => {
    const date = new Date();
    const dateKey = [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('time2plan', 1);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('activities', 'readwrite');
        tx.objectStore('activities').put({id:'offline-browser-probe', name:'Offline browser check', date:dateKey, startMinutes:540, endMinutes:630});
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  })()`)
  await command('Page.reload', {}, page.sessionId)
  await ready(page)
  await until(() => evaluate(page, 'document.body.textContent.includes("Offline browser check")'), 'stored activity')

  await evaluate(page, `(async () => {
    const names = await caches.keys();
    const name = names.find(value => value.startsWith('time2plan-assets:'));
    const cache = await caches.open(name);
    const entries = await cache.keys();
    await cache.delete(entries.find(request => request.url.endsWith('.css')));
    window.dispatchEvent(new Event('focus'));
  })()`)
  await until(() => evaluate(page, 'document.body.textContent.includes("Retry offline setup")'), 'missing-cache feedback')
  await evaluate(page, `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Retry offline setup').click()`)
  await ready(page)
  console.log('PASS: a missing cached file is detected and Retry offline setup restores readiness')

  const bad = join(temporary, 'bad-build')
  await cp(root, bad, { recursive: true })
  await writeFile(join(bad, 'index.html'), (await readFile(join(bad, 'index.html'), 'utf8')).replace('<title>', '<title>Broken update '))
  await prepareOffline(bad, join(project, 'public', 'sw.js'))
  const missingCSS = (await readdir(join(bad, 'assets'))).find((name) => name.endsWith('.css'))
  await rm(join(bad, 'assets', missingCSS))
  root = bad
  await evaluate(page, `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Check for app updates').click()`)
  await until(() => evaluate(page, 'document.body.textContent.includes("An app update could not be prepared")'), 'failed-update feedback')
  assert.ok(await evaluate(page, 'document.body.textContent.includes("Ready to reopen offline.")'))
  console.log('PASS: an incomplete update fails without replacing the working offline version')

  const updated = join(temporary, 'updated-build')
  await cp(originalRoot, updated, { recursive: true })
  await writeFile(join(updated, 'index.html'), (await readFile(join(updated, 'index.html'), 'utf8')).replace(/<title>.*?<\/title>/, '<title>Time2Plan offline update test</title>'))
  await prepareOffline(updated, join(project, 'public', 'sw.js'))
  root = updated
  await evaluate(page, `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Check for app updates').click()`)
  await until(() => evaluate(page, 'document.body.textContent.includes("An app update is ready")'), 'waiting-update notice')
  assert.ok(await evaluate(page, 'document.body.textContent.includes("Offline browser check")'))
  await command('Target.closeTarget', { targetId: page.targetId })
  // Observe activation from outside the app's scope. Reopening too soon can create
  // another old-version client and keep the update waiting indefinitely.
  const probe = await pageAt(new URL('/worker-status', appURL).href)
  await until(() => evaluate(probe, `(async()=>{
    const registration=await navigator.serviceWorker.getRegistration(${JSON.stringify(appURL)});
    return registration?.active?.state==='activated' && !registration.waiting && !registration.installing;
  })()`), 'worker activation after the last app tab closes')
  await command('Target.closeTarget', { targetId: probe.targetId })
  page = await pageAt(appURL)
  await ready(page)
  await command('Page.reload', {}, page.sessionId)
  await ready(page)
  try {
    await until(() => evaluate(page, 'document.title === "Time2Plan offline update test"'), 'updated application HTML')
  } catch (error) {
    const state = await evaluate(page, `(async()=>{
      const r=await navigator.serviceWorker.getRegistration();
      return {title:document.title, location:location.href, active:r.active?.state, waiting:r.waiting?.state,
        clients:await (await navigator.serviceWorker.ready).active.scriptURL, caches:await caches.keys()};
    })()`)
    throw new Error(`${error.message}: ${JSON.stringify(state)}`, { cause: error })
  }
  console.log('PASS: a complete update waits safely, activates after closing the tab, and retains calendar records')

  server.closeAllConnections()
  await new Promise((done) => server.close(done))
  serverListening = false
  await command('Page.reload', {}, page.sessionId)
  await ready(page)
  await rename(page, 'Offline browser check', 'Renamed while offline')
  await command('Target.closeTarget', { targetId: page.targetId })
  page = await pageAt(appURL)
  await ready(page)
  await until(() => evaluate(page, 'document.body.textContent.includes("Renamed while offline")'), 'offline reopening with edited record')
  console.log('PASS: with HTTP cache disabled and server stopped, fresh navigation and offline edits persist')

  await evaluate(page, `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Export backup').click()`)
  let backupPath
  let backup
  await until(async () => {
    try {
      const name = (await readdir(downloads)).find((file) => file.endsWith('.json'))
      if (name) backupPath = join(downloads, name)
      if (!name) return false
      // Firefox can expose the destination before its download has finished.
      backup = JSON.parse(await readFile(backupPath, 'utf8'))
      return true
    } catch { return false }
  }, 'offline backup download')
  assert.equal(backup.activities[0].name, 'Renamed while offline')
  await rename(page, 'Renamed while offline', 'Temporary edit before import')
  const { root: documentNode } = await command('DOM.getDocument', {}, page.sessionId)
  const { nodeId } = await command('DOM.querySelector', { nodeId: documentNode.nodeId, selector: 'input[name=backupFile]' }, page.sessionId)
  await command('DOM.setFileInputFiles', { nodeId, files: [backupPath] }, page.sessionId)
  await evaluate(page, 'document.querySelector("input[name=backupFile]").form.requestSubmit()')
  await until(() => evaluate(page, 'document.body.textContent.includes("Valid backup: 1 activities")'), 'offline backup validation')
  await evaluate(page, `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Replace calendar').click()`)
  await until(() => evaluate(page, 'document.body.textContent.includes("Calendar replaced and saved")'), 'offline import commit')
  await command('Page.reload', {}, page.sessionId)
  await ready(page)
  assert.ok(await evaluate(page, 'document.body.textContent.includes("Renamed while offline") && !document.body.textContent.includes("Temporary edit before import")'))
  console.log('PASS: backup export, validated replacement import, and reload persistence work offline')
} finally {
  if (serverListening) { server.closeAllConnections(); await new Promise((done) => server.close(done)) }
  sharingService?.close()
  if (socket?.readyState === WebSocket.OPEN) {
    await command('Browser.close').catch(() => undefined)
    socket.close()
  }
  if (browser && browser.exitCode === null) {
    await Promise.race([
      new Promise((done) => browser.once('exit', done)),
      new Promise((done) => setTimeout(done, 2000)),
    ])
    if (browser.exitCode === null) browser.kill()
  }
  for (const call of pending.values()) call.reject(new Error('Browser check finished'))
  pending.clear()
  assert.ok(resolve(temporary).startsWith(`${resolve(tmpdir())}${sep}time2plan-browser-`))
  await rm(temporary, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
