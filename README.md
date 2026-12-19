# Time2Plan

Version **1.0.0** implements the confirmed feature set. See
[the acceptance review](ACCEPTANCE_REVIEW.md) for browser versions, evidence,
fixes, and remaining usability/accessibility work.

A local React activity planner with quarter-hour scheduling, overlapping activities,
IndexedDB autosaving, JSON backup/restore, and offline reopening after preparation.
Inspired by When2meet's time-grid interaction. Calendar records stay in the current
browser profile and origin; there is no application backend or synchronization.

## Using the calendar

Choose a week with Previous Week, Today, Next Week, or the date picker. In Add
mode, drag over time, enter a name, and save. Click an activity name to edit it or
drag its start/end handles. Exact times appear in the selection summary.

In Erase mode, select an activity by name, then drag over its date to trim, split,
or remove its time. Other overlapping activities stay unchanged. Resize handles
are available in Add mode so they do not interfere with erasing.

To cross midnight, hold the pointer while scrolling from late time on one date
to early time on its neighbor (or reverse). Show boundary days exposes the
previous Sunday and following Monday. A selection creates two dated entries.
Dates from 0001-01-01 through 9999-12-31 are supported.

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
The app is served under `/time2plan/`, including during development and preview
(for example, `http://localhost:4173/time2plan/`).
If preview still shows the older app previously hosted at `/`, export a backup,
unregister that old root-scoped worker in DevTools, close the app tabs, and reopen
`/time2plan/`. Unregistering a worker does not delete IndexedDB; avoid clearing
site storage unless you intend to remove saved records.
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

## GitHub Pages deployment

The Vite base path is `/time2plan/`, for a project site at
`https://USERNAME.github.io/time2plan/`.

1. In the GitHub repository, open **Settings → Pages** and set the deployment
   **Source** to **GitHub Actions**.
2. Push these files to `main`, or run **Deploy Time2Plan to GitHub Pages** from the
   Actions tab once the workflow is on the default branch.
3. Open the URL shown by the successful deployment. Wait for **Ready to reopen
   offline** and **Saved in this browser**, then verify normal offline reopening.

`.github/workflows/deploy.yml` installs locked dependencies with Node 26, runs
lint/tests, builds with `npm run build`, and publishes only `dist/`. That full
build command also generates the service worker's offline manifest. Deployment
uses the `github-pages` environment and the workflow's built-in token; no personal
access token is needed. Build failures prevent deployment.

The workflow runs on pushes to `main` and by manual dispatch. If the repository
name or hosting path changes, update Vite's `base` and the browser check's
`basePath` together. Deployment serves app files; calendar records remain
in each visitor's browser. Export/import a JSON backup to move data from localhost.

See the [Vite Pages guide](https://vite.dev/guide/static-deploy.html#github-pages)
and [GitHub's workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).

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
npm run test:acceptance
npm run test:acceptance:edge
npm run test:acceptance:firefox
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

The three acceptance commands additionally exercise real calendar drags,
navigation, overlapping edits, cross-midnight/boundary selections, narrow-window
alignment, save failure/retry, and invalid/failed/empty replacement imports.
The first uses Chrome (or Edge as a fallback); the second explicitly uses Edge on
Windows; the third uses Firefox's native WebDriver BiDi support. Set `FIREFOX_PATH`
if Firefox is not found automatically. No test driver dependencies are installed.

For a manual check in Firefox or another browser:

1. Open preview online and wait for offline readiness and saved records.
2. Stop preview, reopen the exact URL normally, edit an activity, and wait for Saved.
3. Close/reopen again and verify the edit; export and restore a test backup offline.
4. To check updates, restart preview, make a visible source change, build, and use
   Check for app updates. Wait for the notice and follow the save/close/reopen flow.

Confirmed requirements are in `TIME2PLAN_OVERVIEW.md`; learning milestones and
known limitations are in `LEARNING_PROGRESS.md`. Material under `ref/` is study
material, not a bundled application dependency.
