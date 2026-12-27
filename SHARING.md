# Sharing editable calendar snapshots

**Copy sharing link**, next to **Export backup**, publishes the current calendar
as an immutable snapshot. Anyone with the link can open and edit an independent
local copy. Changes save in that browser; sharing changes creates a new snapshot
and URL. Previously published snapshots never change.

After copying, editing the calendar changes the button to **Copy new sharing
link**. Copying again without changes reuses the uploaded snapshot. The copied
version is remembered across reloads. If automatic clipboard access fails, a
selectable link appears; copy it manually or press the button again.

The personal calendar and each shared URL use separate IndexedDB databases.
Reopening a shared URL in the same browser resumes that browser's edits, even
if its local copy has been emptied. Another browser starts with the published
snapshot. A previously opened copy works offline once the application reports
offline readiness. First opening a new shared URL requires the service online.
Opening a link initially shows the current week; use week navigation or the date
picker to view activities scheduled in other weeks.

## Deploy the snapshot service

The frontend still runs on GitHub Pages. The small JavaScript service under
`sharing/` runs on Cloudflare Workers with a D1 database. It adds no frontend
dependencies. A Cloudflare account and its service quotas/billing apply; nothing
has been provisioned or deployed by this code change.

From the project root, using Cloudflare's Wrangler CLI:

```powershell
npx wrangler@4 login
```

If Wrangler cannot automatically retrieve account IDs, copy your **Account ID**
from the Cloudflare dashboard and set it in the same PowerShell terminal:

```powershell
$env:CLOUDFLARE_ACCOUNT_ID = 'YOUR_CLOUDFLARE_ACCOUNT_ID'
```

Then create the database:

```powershell
npx wrangler@4 d1 create time2plan-sharing
```

The account ID identifies your Cloudflare account; it is different from the D1
database ID returned by creation. The environment variable lasts for the current
terminal session. Alternatively, add a top-level `"account_id"` field to
`sharing/wrangler.jsonc` and pass `--config=sharing/wrangler.jsonc` to the create
command too. If authentication itself fails, run `npx wrangler@4 login` again.

Put the returned database ID in `sharing/wrangler.jsonc`, replacing
`REPLACE_WITH_YOUR_D1_DATABASE_ID`. Set `ALLOWED_ORIGINS` to the exact frontend
origin (`https://thatli.github.io`, without `/time2plan/`). For local development,
add the actual Vite origin as a comma-separated value, e.g.
`https://thatli.github.io,http://localhost:5173`.

The `PUBLISH_LIMITER` namespace identifier must be unique to this rate limiter
within your Cloudflare account; change `1001` if you already use it elsewhere.

```powershell
npx wrangler@4 d1 execute time2plan-sharing --remote --file=sharing/schema.sql --config=sharing/wrangler.jsonc
npx wrangler@4 deploy --config=sharing/wrangler.jsonc
```

Copy the deployed Worker URL, such as
`https://time2plan-sharing.YOUR-SUBDOMAIN.workers.dev`.

For a local frontend, copy `.env.example` to `.env.local`, set
`VITE_SHARING_API_URL` to that URL, and restart Vite. For GitHub Pages, create a
repository **Actions variable** named `VITE_SHARING_API_URL`, then rebuild/redeploy
the frontend. This is a public endpoint, not a secret. No database credentials
belong in Vite variables. Existing offline app installations need to receive the
new build before using the configured service.

With no configured endpoint, local planning/export/import still work. Clicking
the sharing button explains that setup is required; it never reports success or
creates a fake local-only sharing link.

## Service contract and operating limits

- `POST /snapshots`: validated Time2Plan version-1 backup JSON; returns HTTP 201
  with `{ "id": "<UUID>" }` after the database insert completes.
- `GET /snapshots/<UUID>`: returns the original backup or HTTP 404.
- There are no update, delete, or listing endpoints. SQL parameters are bound.
- Maximum upload/download payload: 256 KiB UTF-8; maximum 2000 activities. Larger
  calendars can still use JSON backup export/import.
- Uploads are limited to approximately 10 per minute per IP per Cloudflare
  location. Cloudflare's limiter is approximate, not a global hard quota.
- Browser origins are allowlisted. CORS is a browser boundary, not authentication:
  a non-browser client can supply an Origin header. Monitor quotas, storage, and
  abusive uploads; add Cloudflare edge controls if this public service attracts
  unwanted traffic. The rate limiter does not guarantee a spending cap.
- Snapshot IDs are unguessable random UUIDs, not passwords or encryption. Anyone
  holding a link can read, forward, or republish the calendar. Account-free
  publishing has no user-facing revocation. The service operator can remove
  records from D1 for abuse/retention, but cannot withdraw downloaded copies.
- No expiry is imposed by the app. Retention depends on the deployed database
  and its operator. Do not rely on a sharing link as the only backup.
- One local copy is maintained per shared URL per browser profile, including
  across tabs. This does not synchronize edits across tabs or devices.

## Verification

```powershell
node --test --test-isolation=none src/*.test.js scripts/*.test.js
npm run lint
npm run build
npm run test:sharing
```

`test:sharing` builds a temporary production frontend with a loopback snapshot
service that executes the actual Worker handler against SQLite, then runs sharing,
calendar, and offline acceptance checks in an isolated Chrome profile. It uses
real IndexedDB and scripted clipboard success/denial to exercise both paths.
It does not deploy Cloudflare or verify its production rate-limiter binding.

After deployment, manually publish a calendar, paste the link into another
browser, edit the copy, and confirm the original link opens the original snapshot
in a fresh profile. Confirm failed requests show an error rather than a copied
link, and that personal-calendar data is unchanged.

References: [D1 setup](https://developers.cloudflare.com/d1/get-started/),
[Worker rate limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).
