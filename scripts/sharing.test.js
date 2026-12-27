import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import worker from '../sharing/worker.js'
import { createSharingClient, snapshotKey, parseSharedId, MAX_SNAPSHOT_BYTES } from '../src/calendarSharing.js'

const record = { id: 'a', name: 'Study 学', date: '2026-12-27', startMinutes: 540, endMinutes: 600 }
const backup = (activities = [record]) => ({ format: 'time2plan', version: 1, activities })
const origin = 'https://thatli.github.io'
function environment() {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('../sharing/schema.sql', import.meta.url), 'utf8'))
  return {
    ALLOWED_ORIGINS: origin,
    PUBLISH_LIMITER: { limit: async () => ({ success: true }) },
    DB: { prepare(sql) {
      return { bind(...values) {
        return {
          run: async () => db.prepare(sql).run(...values),
          first: async () => db.prepare(sql).get(...values) ?? null,
        }
      } }
    } },
    close: () => db.close(),
  }
}
function request(path = '/snapshots', method = 'POST', body = JSON.stringify(backup())) {
  return new Request(`https://sharing.example${path}`, {
    method, headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '127.0.0.1' },
    ...(method === 'POST' ? { body } : {}),
  })
}

test('content identity ignores record ordering and extra properties, but detects edits', () => {
  const second = { ...record, id: 'b' }
  assert.equal(snapshotKey([record, second]), snapshotKey([second, { ...record, ignored: true }]))
  assert.notEqual(snapshotKey([record]), snapshotKey([{ ...record, name: 'Changed' }]))
  assert.equal(parseSharedId(''), null)
  assert.equal(parseSharedId('#share=123e4567-e89b-42d3-a456-426614174000'), '123e4567-e89b-42d3-a456-426614174000')
  assert.throws(() => parseSharedId('#share=bad'))
})

test('publishing produces immutable distinct snapshots and exact validated content', async () => {
  const env = environment()
  try {
    const response = await worker.fetch(request(), env)
    assert.equal(response.status, 201)
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin)
    const { id } = await response.json()
    const next = await (await worker.fetch(request(), env)).json()
    assert.notEqual(id, next.id)
    const fetched = await worker.fetch(request(`/snapshots/${id}`, 'GET'), env)
    assert.deepEqual(await fetched.json(), backup())
    assert.equal((await worker.fetch(request(`/snapshots/${id}`, 'PUT'), env)).status, 405)
    assert.equal((await worker.fetch(request(`/snapshots/${id}`, 'DELETE'), env)).status, 405)
    assert.equal((await worker.fetch(request('/snapshots', 'GET'), env)).status, 404)
    assert.equal((await worker.fetch(request('/snapshots/123e4567-e89b-42d3-a456-426614174000', 'GET'), env)).status, 404)
  } finally { env.close() }
})

test('invalid, oversized, forbidden-origin and rate-limited uploads never publish', async () => {
  const env = environment()
  try {
    assert.equal((await worker.fetch(request('/snapshots', 'POST', '{'), env)).status, 400)
    assert.equal((await worker.fetch(request('/snapshots', 'POST', JSON.stringify(backup([{ ...record, endMinutes: 541 }]))), env)).status, 400)
    assert.equal((await worker.fetch(request('/snapshots', 'POST', 'x'.repeat(MAX_SNAPSHOT_BYTES + 1)), env)).status, 413)
    const forbidden = request()
    forbidden.headers.set('Origin', 'https://elsewhere.example')
    assert.equal((await worker.fetch(forbidden, env)).status, 403)
    env.PUBLISH_LIMITER.limit = async () => ({ success: false })
    assert.equal((await worker.fetch(request(), env)).status, 429)
    env.PUBLISH_LIMITER.limit = async () => { throw new Error('secret infrastructure detail') }
    const failure = await worker.fetch(request(), env)
    assert.equal(failure.status, 503)
    assert.ok(!(await failure.text()).includes('secret infrastructure detail'))
  } finally { env.close() }
})

test('client publishes and fetches through the actual handler; missing config and bad data fail', async () => {
  const env = environment()
  try {
    const client = createSharingClient('https://sharing.example', (url, options) => {
      const req = new Request(url, options)
      req.headers.set('Origin', origin)
      return worker.fetch(req, env)
    })
    const id = await client.createSnapshot([record])
    assert.deepEqual(await client.fetchSnapshot(id), [record])
    await assert.rejects(createSharingClient('').createSnapshot([]), /configured/)
    await assert.rejects(createSharingClient('https://sharing.example', async () => new Response('bad', { status: 503 })).createSnapshot([]), /unavailable/)
    await assert.rejects(createSharingClient('https://sharing.example', async () => Response.json({ id: 'bad' })).createSnapshot([]), /identifier/)
    await assert.rejects(createSharingClient('https://sharing.example', async () => Response.json(backup([{ ...record, name: '' }]))).fetchSnapshot(id), /nonblank/)
  } finally { env.close() }
})

test('an accepted compact upload remains within the download limit', async () => {
  const env = environment()
  try {
    const activities = Array.from({ length: 2000 }, (_, i) => ({ ...record, id: String(i), name: 'n'.repeat(20) }))
    const body = JSON.stringify(backup(activities))
    assert.ok(new TextEncoder().encode(body).byteLength < MAX_SNAPSHOT_BYTES)
    const response = await worker.fetch(request('/snapshots', 'POST', body), env)
    assert.equal(response.status, 201)
    const { id } = await response.json()
    const retrieved = await worker.fetch(request(`/snapshots/${id}`, 'GET'), env)
    const text = await retrieved.text()
    assert.ok(new TextEncoder().encode(text).byteLength <= MAX_SNAPSHOT_BYTES)
    assert.deepEqual(JSON.parse(text), backup(activities))
  } finally { env.close() }
})
