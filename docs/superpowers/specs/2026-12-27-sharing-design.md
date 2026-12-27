# Editable shared snapshots

Approved behavior: Copy sharing link publishes an immutable snapshot. Opening it
creates an editable browser-local copy, isolated from the personal calendar and
other snapshot links. Edits never modify the published snapshot. Sharing edits
creates a new URL. The button sits next to Export backup and reads Copy new
sharing link when the current contents differ from a previously copied snapshot.

## Approaches

URL-embedded snapshots avoid hosting but have practical length limits. A mutable
live calendar needs ownership and synchronization. The user chose hosted,
immutable snapshots with independent editing, eliminating ownership accounts.

## Implementation decisions

- Keep React/JavaScript, IndexedDB, JSON backups, GitHub Pages, and offline use.
- Add a Cloudflare Worker/D1 service: POST /snapshots and GET /snapshots/:id only.
  No update, delete, or listing API. Server generates random UUID identifiers.
- Reuse backup validation on both ends; cap payloads at 256 KiB and 2000 entries.
  Require configured origins and apply per-IP publishing rate limits.
- Use #share=<id> URLs. Each snapshot has its own IndexedDB database and an
  initialization marker, so an intentionally emptied local copy stays empty.
- Load local copies first; only first opening requires fetching the snapshot.
  Handle missing, invalid, offline, and unavailable-service states explicitly.
- Compare canonical activity content, not object identity, to detect stale links.
  Persist copied-link metadata per local calendar. Retry clipboard failures using
  the already uploaded link, with a visible selectable fallback.
- Sharing is explicitly initiated; later edits remain local. No authentication,
  automatic publishing, real-time synchronization, or service credentials in UI.
- Published contents are accessible to link holders and not revocable in this
  account-free model. Cloud infrastructure provisioning remains a deployment step.

## Verification

Exercise API validation/limits/immutability/failures, content comparisons and
network errors, real IndexedDB isolation/empty copies, clipboard races and labels,
reload/offline behavior, and existing calendar acceptance. Do not claim a public
deployment until the worker/database and frontend URL are configured and tested.
