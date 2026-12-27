import { parseBackup, serializeBackup } from './calendarBackup.js'

export const MAX_SNAPSHOT_BYTES = 256 * 1024
export const MAX_SNAPSHOT_ACTIVITIES = 2000
const identifier = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export function parseSharedId(hash) {
  if (!hash.startsWith('#share=')) return null
  const id = hash.slice(7)
  if (!identifier.test(id)) throw new Error('Invalid sharing link identifier.')
  return id
}

export function validateSnapshot(text) {
  if (new TextEncoder().encode(text).byteLength > MAX_SNAPSHOT_BYTES) {
    throw new Error('Calendar is too large to share. Export a JSON backup instead.')
  }
  const activities = parseBackup(text)
  if (activities.length > MAX_SNAPSHOT_ACTIVITIES) throw new Error('Calendar has too many activities to share.')
  return activities
}

// Normalize fields and ordering so a rename followed by undo is no longer stale.
export function snapshotKey(activities) {
  const normalized = parseBackup(serializeBackup(activities)).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  return JSON.stringify(normalized)
}

export async function readSnapshotBody(message) {
  if (Number(message.headers.get('Content-Length')) > MAX_SNAPSHOT_BYTES) throw new Error('Snapshot exceeds size limit.')
  if (!message.body) throw new Error('Snapshot body is missing.')
  const reader = message.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0
  let text = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) return text + decoder.decode()
      size += value.byteLength
      if (size > MAX_SNAPSHOT_BYTES) throw new Error('Snapshot exceeds size limit.')
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export function createSharingClient(baseURL, fetcher = fetch) {
  async function request(path, options) {
    if (!baseURL) throw new Error('Sharing is not configured. See SHARING.md for setup.')
    const base = new URL(baseURL)
    if (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(base.hostname))) {
      throw new Error('Sharing requires an HTTPS service URL.')
    }
    const response = await fetcher(`${base.href.replace(/\/$/, '')}${path}`, {
      ...options, signal: AbortSignal.timeout(15000), credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
    })
    if (!response.ok) {
      if (response.status === 404) throw new Error('Shared calendar was not found.')
      if (response.status === 429) throw new Error('Too many sharing requests. Please try again later.')
      if (response.status === 413) throw new Error('Calendar is too large to share. Export a JSON backup instead.')
      throw new Error('Sharing service is unavailable. Please try again.')
    }
    return response
  }
  return {
    async createSnapshot(activities) {
      const body = JSON.stringify({ format: 'time2plan', version: 1, activities: parseBackup(serializeBackup(activities)) })
      validateSnapshot(body)
      const response = await request('/snapshots', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
      const { id } = JSON.parse(await readSnapshotBody(response))
      if (!identifier.test(id)) throw new Error('Invalid sharing link identifier from service.')
      return id
    },
    async fetchSnapshot(id) {
      parseSharedId(`#share=${id}`)
      const response = await request(`/snapshots/${id}`, { method: 'GET' })
      return validateSnapshot(await readSnapshotBody(response))
    },
  }
}

export function sharingURL(id, pageURL) {
  parseSharedId(`#share=${id}`)
  const url = new URL(pageURL)
  url.search = ''
  url.hash = `share=${id}`
  return url.href
}
