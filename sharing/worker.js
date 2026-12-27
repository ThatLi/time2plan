import { parseSharedId, readSnapshotBody, validateSnapshot } from '../src/calendarSharing.js'

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin')
    const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((value) => value.trim())
    const headers = {
      'Content-Type': 'application/json', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff', Vary: 'Origin',
    }
    const respond = (body, status = 200) => new Response(JSON.stringify(body), { status, headers })
    if ((origin && !allowed.includes(origin)) || (!origin && request.method !== 'GET')) return respond({ error: 'Origin is not allowed.' }, 403)
    if (origin) headers['Access-Control-Allow-Origin'] = origin
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
    headers['Access-Control-Allow-Headers'] = 'Content-Type'
    const path = new URL(request.url).pathname
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (!['GET', 'POST'].includes(request.method)) return respond({ error: 'Method not allowed.' }, 405)
    try {
      if (request.method === 'POST' && path === '/snapshots') {
        const { success } = await env.PUBLISH_LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'unknown' })
        if (!success) {
          headers['Retry-After'] = '60'
          return respond({ error: 'Publishing rate limit exceeded.' }, 429)
        }
        if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') return respond({ error: 'Expected application/json.' }, 415)
        let activities
        try {
          activities = validateSnapshot(await readSnapshotBody(request))
        } catch (error) {
          return respond({ error: 'Invalid snapshot.' }, /size limit|too large/.test(error.message) ? 413 : 400)
        }
        const id = crypto.randomUUID()
        // Compact normalized data cannot expand past an accepted upload's limit.
        const body = JSON.stringify({ format: 'time2plan', version: 1, activities })
        await env.DB.prepare('INSERT INTO snapshots (id, body) VALUES (?, ?)').bind(id, body).run()
        return respond({ id }, 201)
      }
      if (request.method === 'GET' && path.startsWith('/snapshots/')) {
        const id = path.slice('/snapshots/'.length)
        try { parseSharedId(`#share=${id}`) } catch { return respond({ error: 'Snapshot not found.' }, 404) }
        const row = await env.DB.prepare('SELECT body FROM snapshots WHERE id = ?').bind(id).first()
        if (!row) return respond({ error: 'Snapshot not found.' }, 404)
        return new Response(row.body, { headers })
      }
      return respond({ error: 'Not found.' }, 404)
    } catch {
      return respond({ error: 'Sharing service is unavailable.' }, 503)
    }
  },
}
