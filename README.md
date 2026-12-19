# Time2Plan

A local React activity planner with quarter-hour scheduling, overlapping activities,
IndexedDB autosaving, JSON backup/restore, and offline reopening after preparation.
Inspired by When2meet's time-grid interaction. Calendar records stay in the current
browser profile and origin; there is no application backend or synchronization.

## Development

```powershell
npm install
npm run dev
```

Use Node.js and npm (verified with Node 26.14). Service workers are disabled in
development so cached production files do not interfere with editing.

## Build and prepare offline access

```powershell
npm run build
npm run preview -- --port 4173 --strictPort
```

Open the printed localhost URL online and wait for **Ready to reopen offline**.
Also wait for **Saved in this browser** before closing a calendar with new changes.
The app can then reopen at that same URL without the preview server or internet.
A deployed static copy needs HTTPS; localhost is supported for local testing.

The development and preview ports are different origins and have separate data.
Use JSON export/import to move a calendar between them. Clearing site storage also
removes saved records and cached application files; retain JSON backups.

## Application updates

Use **Check for app updates** while online. A complete new build installs in the
background and waits while existing tabs use their matching version. After the
update notice appears, wait for Saved, close all Time2Plan tabs on that origin,
and reopen. If an old view was already loaded during activation, reload normally.
An incomplete update keeps the previous working offline version.

Do not use a force refresh to test normal offline navigation: it may bypass the
service worker. Normal navigation or reload exercises the supported workflow.

If offline files are missing, the status stays unconfirmed. Reconnect and use
**Retry offline setup**; an update notice may require closing/reopening first.
Readiness is a point-in-time check of application assets, separate from the
calendar's save status. Browser storage availability can change later.

## How caching works

- `scripts/prepare-offline.js` runs after Vite. It lists the complete build and
  adds content-based versions and integrity metadata to generated `dist/sw.js`.
  Identical builds retain their version; changed assets or worker code change it.
- `public/sw.js` precaches the complete matching build before installation can
  finish. Navigation uses its cached HTML and known assets use cached responses.
  It removes only obsolete caches for its own application scope on activation.
- `src/offlineSupport.js` manages registration, bounded readiness requests,
  retry, and lifecycle observation. `OfflineStatus.jsx` displays the results.
- `src/calendarStorage.js` separately loads and saves activity records in
  IndexedDB. Asset cache updates never clear calendar records.

Edit source files, then run the build; do not edit generated `dist` files directly.

## Verification

```powershell
npm test
npm run lint
npm run build
npm run test:offline
```

The first command runs the scheduling, backup, build-manifest, service-worker,
and lifecycle tests. In environments that prohibit test-worker subprocesses, use:

```powershell
node --test --test-isolation=none src/*.test.js scripts/*.test.js
```

`test:offline` requires an installed Chrome or Edge. Set `CHROME_PATH` if it is not
found automatically. It uses a temporary profile and loopback-only server, with
HTTP caching disabled. It checks initial preparation, repair of missing assets,
failed and successful updates, server-off reopening, persisted offline edits,
and offline JSON export/import. It does not access your normal browser profile.
Run it after building. Test profiles and deployment copies are cleaned up.

For a manual check in Firefox or another browser:

1. Open preview online and wait for offline readiness and saved records.
2. Stop preview, reopen the exact URL normally, edit an activity, and wait for Saved.
3. Close/reopen again and verify the edit; export and restore a test backup offline.
4. To check updates, restart preview, make a visible source change, build, and use
   Check for app updates. Wait for the notice and follow the save/close/reopen flow.

Confirmed requirements are in `TIME2PLAN_OVERVIEW.md`; learning milestones and
known limitations are in `LEARNING_PROGRESS.md`. Material under `ref/` is study
material, not a bundled application dependency.
