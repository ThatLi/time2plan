import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { prepareOffline } from './prepare-offline.js'

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'time2plan-build-'))
  t.after(async () => {
    assert.ok(resolve(directory).startsWith(`${resolve(tmpdir())}${sep}time2plan-build-`))
    await rm(directory, { recursive: true, force: true })
  })
  const output = join(directory, 'dist')
  const worker = join(directory, 'source-sw.js')
  await mkdir(join(output, 'assets'), { recursive: true })
  await writeFile(join(output, 'index.html'), '<script src="assets/app.js"></script>')
  await writeFile(join(output, 'assets', 'app.js'), 'console.log("app")')
  await writeFile(join(output, 'a space.svg'), '<svg/>')
  await writeFile(worker, 'self.addEventListener("install", () => {})')
  return { output, worker }
}

test('offline build lists all assets with integrity and excludes its own generated worker', async (t) => {
  const { output, worker } = await fixture(t)
  const config = await prepareOffline(output, worker)
  assert.deepEqual(config.assets.map((asset) => asset.path), ['a%20space.svg', 'assets/app.js', 'index.html'])
  assert.ok(config.assets.every((asset) => /^sha256-[A-Za-z0-9+/]+=*$/.test(asset.integrity)))
  const generated = await readFile(join(output, 'sw.js'), 'utf8')
  assert.ok(generated.startsWith(`self.__TIME2PLAN_OFFLINE__ = ${JSON.stringify(config)};`))
  assert.ok(generated.includes('addEventListener("install"'))
})

test('an identical rebuild is stable; changed assets and worker source produce new versions', async (t) => {
  const { output, worker } = await fixture(t)
  const first = await prepareOffline(output, worker)
  assert.deepEqual(await prepareOffline(output, worker), first)
  await writeFile(join(output, 'assets', 'app.js'), 'console.log("updated")')
  const changed = await prepareOffline(output, worker)
  assert.notEqual(changed.buildId, first.buildId)
  await writeFile(worker, 'self.addEventListener("install", () => { /* updated */ })')
  assert.notEqual((await prepareOffline(output, worker)).buildId, changed.buildId)
})

test('an incomplete build without its HTML fails instead of claiming offline support', async (t) => {
  const { output, worker } = await fixture(t)
  await rm(join(output, 'index.html'))
  await assert.rejects(prepareOffline(output, worker), /without dist\/index.html/)
})
