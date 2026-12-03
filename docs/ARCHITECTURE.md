# Architecture

**Project:** personal-news
**Last verified:** 2026-11-30

This is the entry point for how Personal News is built. It covers the process model, the repository layout, startup, the source-module system, and the main data flows. Details that change often (channel lists, schema, widget layout) live in the topic docs indexed in section 9; this document links to them instead of repeating them.

---

## 1. Purpose and Constraints

Personal News is a desktop Electron app that gives one person a single local dashboard over the sources they chose: YouTube channels, Reddit digests, saved links, personal Python scripts, weather, astronomy, and sports. It is not a hosted service, and it has no accounts or sync. [VISION.md](../VISION.md) is the authority on scope; the constraints that shape the architecture are:

- **Local-first.** Content, settings, and history live in a local SQLite database. The only network traffic is requests to sources the user enabled, plus update checks against the project's GitHub releases.
- **User-chosen sources.** Every source is optional and plugs into the module system (section 5) instead of changing core code.
- **Contained untrusted content.** The renderer has no Node, database, or filesystem access. Remote content is shown as inert data, secrets never reach the renderer, and the user's own scripts are the one place the app executes code.

---

## 2. Process Model and Boundaries

```
+--------------------------------------------------------------+
| Renderer (Chromium)                                          |
| React UI. No Node, SQLite, or filesystem access.             |
+------------------------------+-------------------------------+
                               | window.api.invoke / on
+------------------------------v-------------------------------+
| Preload (contextBridge)                                      |
| Allowlisted channels only: invoke (request/response),        |
| on (push events, returns an unsubscribe function)            |
+------------------------------+-------------------------------+
                               | Electron IPC
+------------------------------v-------------------------------+
| Main (Node.js)                                               |
| SQLite . source modules . schedulers . child processes .     |
| notifications . tray . auto-updates . settings               |
+--------------------------------------------------------------+
```

The renderer reaches data only through typed IPC contracts in `src/shared/ipc-types.ts`. The main process owns the database, every source module, scheduled work, notifications, the tray, and updates.

`createWindow()` in `src/main/index.ts` sets `contextIsolation: true` and `nodeIntegration: false`. It also sets **`sandbox: false`**. The renderer sandbox is disabled today. This is a known limit, not a feature; the mitigations are the Content Security Policy in `src/renderer/index.html`, the IPC allowlists, and navigation locks, described in [SECURITY.md](SECURITY.md). New windows are denied (`setWindowOpenHandler`), only HTTP(S) URLs are handed to the system browser, and `will-navigate`/`will-redirect` are blocked unless the target is the trusted renderer URL.

### IPC trust model

- The preload exposes one object, `window.api`, with `invoke` and `on`. Both check an explicit channel allowlist before touching Electron IPC.
- Main handlers only serve the registered `webContents` (`setTrustedIpcWebContents`) and its main frame. Other senders are rejected.
- Generic settings reads and writes are limited to allowlisted keys and validated values (`src/main/security/ipc-policy.ts`).
- Two synchronous bootstrap channels (theme and sidebar state) are preload-only so the first paint is correct; the renderer cannot call them.
- Push events usually carry no payload; the renderer re-queries through the matching invoke channel.

The channel registry, allowlist mechanics, and ownership are in [architecture/ipc.md](architecture/ipc.md).

---

## 3. Repository Map

| Path                           | Role                                                                                     |
| ------------------------------ | ---------------------------------------------------------------------------------------- |
| `src/main/index.ts`            | Entry point: profile selection, window, tray, startup order                              |
| `src/main/db/`                 | `database.ts` (open, WAL, migrations), `database-profile.ts`, `migrations/*.sql`         |
| `src/main/ipc/`                | `index.ts` registers every `ipcMain.handle` channel                                      |
| `src/main/security/`           | `ipc-policy.ts` (allowlists, sender checks), `network.ts` (bounded fetch)                |
| `src/main/settings/`           | `store.ts`, key/value access to the `settings` table                                     |
| `src/main/sources/`            | Module registry, one folder per source, shared link/metadata helpers                     |
| `src/main/sync/`               | Sync registry: one run per key, manual/scheduled origin, cancellation, optional progress |
| `src/main/features/`           | Feature enablement state, dispatcher, and hooks for enable/disable                       |
| `src/main/onboarding/`         | First-run onboarding state                                                               |
| `src/main/notifications/`      | Desktop notification preferences and emitters                                            |
| `src/main/updates/`            | Auto-update service, release notes, "What's new"                                         |
| `src/main/dev-test-data/`      | Synthetic fixtures for dev and harness (`dev-test-data.ts` is the entry)                 |
| `src/main/harness-mode.ts`     | Detects the isolated Electron harness run                                                |
| `src/preload/index.ts`         | The `contextBridge` surface                                                              |
| `src/shared/`                  | IPC names and payload types, sync types, grid and sports helpers                         |
| `src/renderer/src/routes/`     | Dashboard, YouTube, RedditDigest, SavedPosts, ScriptManager, Sports, Settings, etc.      |
| `src/renderer/src/modules/`    | Per-source widgets and settings; `registry.ts` is the widget registry                    |
| `src/renderer/src/providers/`  | `ThemeProvider`                                                                          |
| `src/renderer/src/contexts/`   | Feature enablement, sidebar config, radio player, widget instance, transfer              |
| `src/renderer/src/hooks/`      | IPC-backed loading and subscription hooks                                                |
| `src/renderer/src/components/` | Shared UI; `ui/` holds the shadcn-style primitives                                       |
| `scripts/`, `resources/`       | Harness and verification scripts; bundled icons and `resources/scripts/reddit_digest.py` |

Tests sit beside the code in `__tests__/` folders and as `*.test.ts` files. Renderer layout, routing, and the dashboard grid are covered in [architecture/frontend.md](architecture/frontend.md).

---

## 4. Startup and Lifecycle

Profile selection runs at module load, before Electron is ready. `resolveDatabaseProfile` picks the user-data path and database path (section 7); a failure is stored and thrown once the app is ready, so the app quits with a clear error instead of touching the wrong database.

Once `app.whenReady()` fires, `src/main/index.ts` does the following in order:

1. Quit if the profile selection failed, then take the single-instance lock. A second launch focuses the existing window.
2. Set the app user model id and register the `before-quit` handler, which persists window bounds.
3. `openDatabase()` opens SQLite and applies migrations. A `--smoke-test` run writes a report and exits here.
4. `initializeOnboardingState(...)`, then, if onboarding is not required, `initializeDevTestDataForStartup(...)` (a no-op outside dev and harness).
5. Default the tray and window settings (close to tray on, start minimized off, and so on) and apply the launch-at-login setting.
6. `registerFeatureHooks()`, then `registerModule(...)` for `youtube`, `reddit`, `scripts`, `weather`, `astronomy`, `sports`.
7. `initializeAll(db)`: every module's `initialize` runs first, then every optional `start`.
8. `registerIpcHandlers()`, then `initializeAutoUpdates()` (failures are logged, not fatal).
9. `createWindow()`, `createTray()`, window lifecycle listeners, and notification listeners are attached to the window.

Closing the window hides it to the tray by default (`app_close_to_tray`); the tray menu's Quit sets the quitting flag and exits. On `window-all-closed`, `shutdownAll()` calls each module's `shutdown` to stop timers and child processes, and the app quits on every platform except macOS.

---

## 5. Source Modules

Each main-process source implements `DataSourceModule` from `src/main/sources/registry.ts`:

```typescript
interface DataSourceModule {
  id: string;
  displayName: string;
  initialize(db: Database.Database): void;
  start?(): void;
  shutdown(): void;
}
```

`initializeAll` initializes all registered modules and only then calls each `start`, so a module can depend on another module's state being ready in `start`. Weather and astronomy use `start`; the other four do only `initialize` work.

| Module ID   | Display name   | Code                          | Responsibility                                                      |
| ----------- | -------------- | ----------------------------- | ------------------------------------------------------------------- |
| `youtube`   | YouTube        | `src/main/sources/youtube/`   | Channel polling, video details, live status, notifications          |
| `reddit`    | Reddit         | `src/main/sources/reddit/`    | ntfy polling for Saved Posts, Reddit and link metadata, dedupe      |
| `scripts`   | Script Manager | `src/main/sources/scripts/`   | User scripts, cron scheduling, run history; hosts the Reddit Digest |
| `weather`   | Weather        | `src/main/sources/weather/`   | Locations, forecasts, air quality, alerts                           |
| `astronomy` | Astronomy      | `src/main/sources/astronomy/` | Local solar and lunar calculations for saved weather locations      |
| `sports`    | Sports         | `src/main/sources/sports/`    | Scores, schedules, standings, team data, radio lookup               |

### Providers

| Module      | Endpoints (verified in code)                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------------------------------- |
| `youtube`   | `youtube.com/feeds/videos.xml` (RSS), YouTube Data API v3 `channels` and `videos` (user-supplied key)                |
| `reddit`    | ntfy server (default `https://ntfy.sh`), `reddit.com` post `.json`, X oEmbed, Bluesky public API, generic link fetch |
| `scripts`   | None fixed; the bundled `reddit_digest.py` reads Reddit's public top-post JSON. User scripts choose their own        |
| `weather`   | Open-Meteo geocoding, forecast, and air-quality APIs                                                                 |
| `astronomy` | None; calculated locally                                                                                             |
| `sports`    | TheSportsDB, ESPN core and site APIs, Radio Browser station search                                                   |

The per-source fetch, merge, and cache behavior is documented in [data-sources.md](data-sources.md) and [dashboard-sports-data-sources.md](dashboard-sports-data-sources.md). Those are specifications and may describe more than the code does today; check the module when they disagree.

### Bounded requests

Source fetches go through `src/main/security/network.ts`. `fetchBounded` and `fetchBoundedText` take `timeoutMs`, `maxBytes`, `maxRedirects`, and a `validateRedirect` hook, and `parseHttpUrl` rejects non-web schemes and credential-bearing URLs. Generic link metadata adds public-address validation on each hop. Not every call site uses the helper yet; it is the pattern for new fetches.

### Adding a source

1. Create `src/main/sources/<id>/index.ts` exporting a `DataSourceModule`, and call `registerModule` for it in `src/main/index.ts`.
2. Add IPC channels in `src/shared/ipc-types.ts`, handlers in `src/main/ipc/index.ts`, and the allowlist entries in `src/main/security/ipc-policy.ts`.
3. Add a renderer folder `src/renderer/src/modules/<id>/` and register its widget with `registerRendererModule`. The module `id` joins the two sides. The Script Manager has a route but no dashboard widget module, so a renderer module is only needed for dashboard widgets.
4. Gate polling on feature enablement and skip automatic work in the Electron harness, as the existing modules do.

---

## 6. Key Data Flows

### YouTube poll

1. `YouTubeModule.initialize` reads `rss_poll_interval_minutes`, starts a `node-cron` task, and runs one immediate poll when the feature is enabled and no dev fixtures are active.
2. A poll runs through `syncRegistry.runSync("youtube", ...)`, so concurrent triggers collapse and a manual run can be cancelled.
3. For each enabled `yt_channels` row it fetches the channel's Atom feed, then compares video IDs with `yt_videos`.
4. New IDs and tracked upcoming or live videos are fetched in batches from the Data API with the decrypted key.
5. Results are upserted into `yt_videos`, notifications fire per user preferences, and `youtube:updated` is pushed so the renderer re-queries.

### ntfy ingest

The Reddit module polls the configured ntfy topic for shared links using a persisted message cursor. Each message is parsed for an HTTP(S) URL, deduplicated against `ingested_links`, enriched per source (Reddit, X, Bluesky, or generic), and upserted into `saved_posts`. Triggers, cursor rules, and failure behavior are in [architecture/ntfy-module.md](architecture/ntfy-module.md).

### Script run

1. The user clicks Run (or the cron scheduler or an `on_app_start` schedule fires); the renderer invokes `scripts:run`.
2. `runScript` in `scripts/executor.ts` validates the input, then `spawn`s the configured interpreter with the script path, `shell: false`, and no stdin.
3. A `script_runs` row is inserted at start; stdout and stderr chunks are capped and forwarded as `scripts:output` events.
4. On exit the row is updated with the exit code and captured output, and `scripts:runComplete` and `scripts:updated` are pushed.

### Renderer hydration and push events

1. A route or hook mounts and calls `window.api.invoke(IPC.X)`.
2. The main handler reads SQLite synchronously through `better-sqlite3` and returns serializable data.
3. The hook stores the result in React state. Hooks that need live updates subscribe with `window.api.on(...)` inside an effect and return the unsubscribe function as cleanup.
4. When a push event arrives, the hook re-invokes the query rather than trusting an event payload.

Long refreshes (YouTube, saved posts, sports, weather, astronomy) share the sync registry in `src/main/sync/` and its state events, which feed `useSyncState` in the renderer. When a source reports progress, the registry publishes the latest completed and total counts in `SyncRunState`; the shared sync control presents known progress and falls back to a spinner when counts are unavailable.

---

## 7. Storage and Profiles

`src/main/db/database-profile.ts` chooses the profile from where the app runs:

| Mode        | User-data path                              | Database                    |
| ----------- | ------------------------------------------- | --------------------------- |
| Packaged    | The existing Electron `userData` directory  | `data.db` in that directory |
| Development | `{appData}/<appName> Development/`          | `data.db` in that directory |
| Harness     | `user-data/` under a per-run temporary root | `data.db` in that directory |

`npm run dev` and `npm run start` share the persistent Development profile and its single-instance lock, so they cannot run at once. Harness mode is rejected in packaged builds and requires a session token and a loopback debugging port; it enables CDP on `127.0.0.1` only and suppresses automatic polling and user-script startup. Logs and screenshots go to `artifacts/electron-harness/<scenario>-<uuid>/`. See [scripts/PLAYWRIGHT-HARNESS.md](../scripts/PLAYWRIGHT-HARNESS.md).

`PERSONAL_NEWS_DB_PATH` overrides the database file, not the profile. Development and harness runs reject any override that resolves to the protected production database, and harness paths must stay inside the run's temporary root. Never point tests at production data.

SQLite runs in WAL mode through `better-sqlite3`; schema and migrations are in [architecture/data-model.md](architecture/data-model.md). The YouTube API key is encrypted with Electron `safeStorage` in `src/main/ipc/index.ts` and saved as `youtube_api_key_encrypted` in the `settings` table. Saving is refused when encryption is unavailable. `src/main/settings/store.ts` itself is plain key/value access.

---

## 8. Security Summary and Known Limits

- **Inert remote content.** The CSP allows `script-src 'self'` and HTTPS images only. Remote text and images are rendered as data. Links open in the system browser, limited to HTTP(S).
- **Secrets stay in main.** The renderer sees only a key status (a suffix); the generic settings interface excludes the stored key, and decryption happens only when a request needs it.
- **Bounded requests.** Selected fetches carry deadlines, size caps, and redirect checks (section 5), but this is not universal.
- **Scripts are unsandboxed.** Scripts run with the user's OS permissions. Paths are checked against the script directory and the interpreter starts without a shell, but a script can read files, start programs, and use the network. Only the user installs and enables them.
- **SQLite is not encrypted.** Settings, saved content, locations, and script output rely on OS account and disk protection.
- **`sandbox: false`.** The renderer sandbox is off (section 2).
- **Plain HTTP is possible** for custom ntfy servers and radio streams.

[SECURITY.md](SECURITY.md) is the user-facing statement of these limits and must stay in step with this section.

---

## 9. Topic Docs and Related Docs

| Doc                                                                  | Covers                                      |
| -------------------------------------------------------------------- | ------------------------------------------- |
| [architecture/ipc.md](architecture/ipc.md)                           | IPC channels, allowlists, trust model       |
| [architecture/data-model.md](architecture/data-model.md)             | SQLite schema, migrations, constraints      |
| [architecture/frontend.md](architecture/frontend.md)                 | Routing, providers, dashboard grid, widgets |
| [architecture/ntfy-module.md](architecture/ntfy-module.md)           | ntfy polling and Saved Posts ingest         |
| [DESIGN.md](DESIGN.md)                                                 | UI and UX conventions                       |
| [tech-notes.md](tech-notes.md)                                       | Implementation notes and gotchas            |
| [data-sources.md](data-sources.md)                                   | Per-source behavior specification           |
| [dashboard-sports-data-sources.md](dashboard-sports-data-sources.md) | Sports providers and merge flow             |
| [SECURITY.md](SECURITY.md)                                           | Security and privacy for users              |
| [HOW-TO-RUN.md](HOW-TO-RUN.md)                                       | Setup, native dependencies, packaging       |
| [../VISION.md](../VISION.md)                                         | Product scope and constraints               |
| [archive/prototype-brief.md](archive/prototype-brief.md)             | Archived early prototype brief              |
