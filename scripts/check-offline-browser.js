// Optional end-to-end check using an isolated Chrome/Edge profile and Node's
// built-in WebSocket. No application data from the user's browser is accessed.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { access, cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve, sep } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { prepareOffline } from './prepare-offline.js'

const project = fileURLToPath(new URL('../', import.meta.url))
const temporary = await mkdtemp(join(tmpdir(), 'time2plan-browser-'))
let root = join(project, 'dist')
let browser
let socket
let serverListening = false
let nextId = 0
const pending = new Map()

const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
    const path = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`)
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

function command(method, params = {}, sessionId) {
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
  const candidates = [process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean)
  let executable
  for (const candidate of candidates) {
    try { await access(candidate); executable = candidate; break } catch { /* Try the next installed browser. */ }
  }
  if (!executable) throw new Error('Set CHROME_PATH to an installed Chrome or Edge executable')

  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  serverListening = true
  const origin = `http://127.0.0.1:${server.address().port}`
  const endpoint = await new Promise((resolveEndpoint, reject) => {
    browser = spawn(executable, [
      '--headless=new', '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--disable-background-networking',
      `--user-data-dir=${join(temporary, 'profile')}`,
      '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', 'about:blank',
    ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
    const timer = setTimeout(() => reject(new Error('Headless browser did not start')), 20000)
    browser.once('error', (error) => { clearTimeout(timer); reject(error) })
    browser.stderr.on('data', (chunk) => {
      const match = chunk.toString().match(/DevTools listening on (ws:\/\/\S+)/)
      if (match) { clearTimeout(timer); resolveEndpoint(match[1]) }
    })
  })
  socket = new WebSocket(endpoint)
  await new Promise((done, reject) => { socket.onopen = done; socket.onerror = reject })
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data)
    const call = pending.get(message.id)
    if (!call) return
    pending.delete(message.id)
    if (message.error) call.reject(new Error(JSON.stringify(message.error)))
    else call.resolve(message.result)
  }

  const downloads = join(temporary, 'downloads')
  await command('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads })
  let page = await pageAt(`${origin}/`)
  await ready(page)
  console.log('PASS: production app installs its worker and confirms the full cache')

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
  await cp(join(project, 'dist'), updated, { recursive: true })
  await writeFile(join(updated, 'index.html'), (await readFile(join(updated, 'index.html'), 'utf8')).replace(/<title>.*?<\/title>/, '<title>Time2Plan offline update test</title>'))
  await prepareOffline(updated, join(project, 'public', 'sw.js'))
  root = updated
  await evaluate(page, `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Check for app updates').click()`)
  await until(() => evaluate(page, 'document.body.textContent.includes("An app update is ready")'), 'waiting-update notice')
  assert.ok(await evaluate(page, 'document.body.textContent.includes("Offline browser check")'))
  await command('Target.closeTarget', { targetId: page.targetId })
  page = await pageAt(`${origin}/`)
  await ready(page)
  await command('Page.reload', {}, page.sessionId)
  await ready(page)
  await until(() => evaluate(page, 'document.title === "Time2Plan offline update test"'), 'updated application HTML')
  console.log('PASS: a complete update waits safely, activates after closing the tab, and retains calendar records')

  server.closeAllConnections()
  await new Promise((done) => server.close(done))
  serverListening = false
  await command('Page.reload', {}, page.sessionId)
  await ready(page)
  await rename(page, 'Offline browser check', 'Renamed while offline')
  await command('Target.closeTarget', { targetId: page.targetId })
  page = await pageAt(`${origin}/`)
  await ready(page)
  await until(() => evaluate(page, 'document.body.textContent.includes("Renamed while offline")'), 'offline reopening with edited record')
  console.log('PASS: with HTTP cache disabled and server stopped, fresh navigation and offline edits persist')

  await evaluate(page, `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Export backup').click()`)
  let backupPath
  await until(async () => {
    try {
      const name = (await readdir(downloads)).find((file) => file.endsWith('.json'))
      if (name) backupPath = join(downloads, name)
      return Boolean(name)
    } catch { return false }
  }, 'offline backup download')
  const backup = JSON.parse(await readFile(backupPath, 'utf8'))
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
