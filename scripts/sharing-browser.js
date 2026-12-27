import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { DatabaseSync } from 'node:sqlite'
import { readFile } from 'node:fs/promises'
import worker from '../sharing/worker.js'

export async function sharingTestService() {
  const db = new DatabaseSync(':memory:')
  db.exec(await readFile(new URL('../sharing/schema.sql', import.meta.url), 'utf8'))
  const service = { posts: 0, delay: 0, unavailable: false }
  service.handle = async (incoming, outgoing) => {
    if (service.unavailable) { outgoing.writeHead(503).end(); return }
    if (incoming.method === 'POST') {
      service.posts++
      if (service.delay) await new Promise((done) => setTimeout(done, service.delay))
    }
    const chunks = []
    for await (const chunk of incoming) chunks.push(chunk)
    const request = new Request(`http://localhost${incoming.url.replace('/sharing-api', '')}`, {
      method: incoming.method, headers: incoming.headers,
      ...(['GET', 'HEAD'].includes(incoming.method) ? {} : { body: Buffer.concat(chunks) }),
    })
    const response = await worker.fetch(request, {
      ALLOWED_ORIGINS: `http://${incoming.headers.host}`,
      PUBLISH_LIMITER: { limit: async () => ({ success: true }) },
      DB: { prepare(sql) { return { bind(...values) { return {
        run: async () => db.prepare(sql).run(...values),
        first: async () => db.prepare(sql).get(...values) ?? null,
      } } } } },
    })
    outgoing.writeHead(response.status, Object.fromEntries(response.headers))
    outgoing.end(await response.text())
  }
  service.close = () => db.close()
  return service
}

export async function runSharingAcceptance(driver, service) {
  const e = driver.evaluate
  async function until(check, label) {
    const deadline = Date.now() + 15000
    while (Date.now() < deadline) {
      if (await check()) return
      await new Promise((done) => setTimeout(done, 40))
    }
    throw new Error(`Sharing timed out: ${label}`)
  }
  const click = (text) => e(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}).click()`)
  const saved = () => until(() => e('document.body.textContent.includes("Saved in this browser.")'), 'local save')
  const link = () => e('document.querySelector(".share-calendar input").value')
  async function clipboard(fail = false) {
    await e(`Object.defineProperty(navigator, 'clipboard', {configurable:true, value:{writeText:async text=>{
      ${fail ? "throw new Error('Clipboard denied')" : 'window.__copiedLink = text'}
    }}})`)
  }
  async function imported(activities) {
    const body = JSON.stringify({ format: 'time2plan', version: 1, activities })
    await e(`{
      const transfer = new DataTransfer(); transfer.items.add(new File([${JSON.stringify(body)}], 'sharing.json', {type:'application/json'}));
      const input = document.querySelector('input[name=backupFile]'); input.files=transfer.files;
      input.dispatchEvent(new Event('change',{bubbles:true}));
    }`)
    await e('document.querySelector("input[name=backupFile]").form.requestSubmit()')
    await until(() => e('document.body.textContent.includes("Valid backup:")'), 'backup validation')
    await click('Replace calendar')
    await until(() => e('document.body.textContent.includes("Calendar replaced and saved")'), 'backup replacement')
    await saved()
  }
  const today = await e(`(()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')})()`)
  const original = { id: 'share-test', name: 'Shared original', date: today, startMinutes: 540, endMinutes: 600 }
  await imported([original])
  await clipboard()
  assert.ok(await e(`(()=>{
    const buttons=[...document.querySelectorAll('.calendar-actions > button, .share-calendar > button')];
    const a=buttons[0].getBoundingClientRect(), b=buttons[1].getBoundingClientRect();
    return buttons[0].textContent.trim()==='Export backup' && buttons[1].textContent.trim()==='Copy sharing link'
      && Math.abs(a.top-b.top)<1 && b.left>=a.right;
  })()`))
  await click('Copy sharing link')
  await until(() => e('Boolean(window.__copiedLink)'), 'copied original link')
  const first = await link()
  const firstPosts = service.posts
  await click('Copy sharing link')
  await until(() => e('!document.querySelector(".share-calendar button").disabled'), 'copy existing link')
  assert.equal(service.posts, firstPosts)
  await driver.rename('Shared original', 'Personal edited')
  assert.equal(await e('document.querySelector(".share-calendar button").textContent.trim()'), 'Copy new sharing link')
  await driver.reload()
  await saved()
  assert.equal(await e('document.querySelector(".share-calendar button").textContent.trim()'), 'Copy new sharing link')
  await clipboard(true)
  await click('Copy new sharing link')
  await until(() => e('document.body.textContent.includes("Could not copy automatically")'), 'clipboard failure fallback')
  const edited = await link()
  assert.notEqual(edited, first)
  const postsAfterFailure = service.posts
  await clipboard()
  await click('Copy new sharing link')
  await until(() => e('document.body.textContent.includes("Sharing link copied.")'), 'retry clipboard')
  assert.equal(service.posts, postsAfterFailure)
  assert.equal(await e('document.querySelector(".share-calendar button").textContent.trim()'), 'Copy sharing link')
  console.log('PASS: adjacent export/share buttons, immutable versions, stale label after reload, and clipboard retry without duplicate upload')

  await driver.navigate(first)
  await saved()
  assert.ok(await e('document.body.textContent.includes("Shared original") && document.body.textContent.includes("Editing your local copy")'))
  await driver.rename('Shared original', 'Recipient edited')
  await driver.reload()
  await saved()
  assert.ok(await e('document.body.textContent.includes("Recipient edited")'))
  await e(`location.hash=''`)
  await until(() => e('document.body.textContent.includes("Personal edited")'), 'personal isolation')
  await driver.navigate(edited)
  await saved()
  assert.ok(await e('document.body.textContent.includes("Personal edited") && !document.body.textContent.includes("Recipient edited")'))
  await driver.navigate(first)
  await saved()
  await imported([])
  await driver.reload()
  await saved()
  assert.equal(await e('document.querySelectorAll("button.activity-name").length'), 0)
  console.log('PASS: recipient edits and empty copies persist separately from personal data and other links')

  // Simulate another browser by removing only this test snapshot's local database.
  await e("location.hash=''")
  await until(() => e('document.body.textContent.includes("Personal edited")'), 'return to personal')
  const id = new URL(first).hash.slice(7)
  await e(`new Promise((resolve,reject)=>{const r=indexedDB.deleteDatabase('time2plan-shared-${id}');r.onsuccess=()=>resolve();r.onerror=()=>reject(r.error)})`)
  await driver.navigate(first)
  await saved()
  assert.ok(await e('document.body.textContent.includes("Shared original")'))
  service.unavailable = true
  await driver.reload()
  await saved()
  assert.ok(await e('document.body.textContent.includes("Shared original")'))
  await driver.navigate(first.replace(/#.*$/, '#share=123e4567-e89b-42d3-a456-426614174000'))
  await until(() => e('document.body.textContent.includes("Could not load the calendar")'), 'unavailable snapshot error')
  assert.equal(await e('document.querySelector(".weekly-calendar")'), null)
  service.unavailable = false
  await driver.reload()
  await until(() => e('document.body.textContent.includes("Shared calendar was not found")'), 'missing snapshot error')
  await driver.navigate(first.replace(/#.*$/, '#share=bad'))
  await until(() => e('document.body.textContent.includes("Invalid sharing link")'), 'malformed link')
  console.log('PASS: fresh recipients see the original, local copies reopen without the API, and bad/missing links preserve personal data')

  await driver.navigate(first.replace(/#.*$/, ''))
  await saved()
  await clipboard()
  await driver.rename('Personal edited', 'Upload race initial')
  service.delay = 800
  await click('Copy new sharing link')
  await driver.rename('Upload race initial', 'Upload race later')
  await until(() => e('document.body.textContent.includes("Sharing link copied.")'), 'upload while editing')
  assert.equal(await e('document.querySelector(".share-calendar button").textContent.trim()'), 'Copy new sharing link')
  service.delay = 0
  console.log('PASS: edits made during publishing leave the copied snapshot marked outdated')
  await e(`window.__originalStorageSet=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw new Error('Quota exceeded')}`)
  await driver.rename('Upload race later', 'Storage warning test')
  await click('Copy new sharing link')
  await until(() => e('document.body.textContent.includes("Sharing link copied.")'), 'copy with unavailable history storage')
  assert.ok(await e('document.body.textContent.includes("Link history could not be saved")'))
  await e('Storage.prototype.setItem=window.__originalStorageSet;delete window.__originalStorageSet')
  await imported([])
}
