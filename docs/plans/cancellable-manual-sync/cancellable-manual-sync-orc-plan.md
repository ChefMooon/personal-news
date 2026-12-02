---
name: cancellable-manual-sync
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: sonnet/high
implementer: codex gpt-6.1-terra/medium
dispatch: ctx_343196339a66
created: 2026-11-19
phases: 10/10
size: XL
impl_time: ~1h33m (implement ~1h23m + fixes ~10m)
impl_usage: implement +44% session, +7% weekly (codex, approximate)
models: [codex/gpt-6.1-terra, codex/gpt-6-luna, claude/sonnet]
files: 45
plan_time: ~10m40s
plan_usage: +13% session, +2% weekly (approximate; includes other sessions and review time)
---

# Plan: cancellable-manual-sync

## Plan (approved)

### Summary

Main gets a pure, testable sync registry, one entry per source key. It owns the run state (running or stopping), the AbortController, per-run progress and the outcome. It broadcasts state over a new `sync:stateChanged` channel. It adds `sync:cancel` and `sync:getState` channels, and it aborts everything on quit. Each source (YouTube, Weather, Astronomy, Sports, Saved Posts ntfy) runs inside the registry, checks the signal only between committed units, and returns a "cancelled, N of M" outcome instead of throwing. The renderer gets one `useSyncState` hook and one `SyncButton` (idle, syncing with "x" on hover or focus, stopping), and every manual sync button is migrated to it.

### Overview

| id | goal | files | steps | parallel_safe | effort | size |
|---|---|---|---|---|---|---|
| P1 | Shared contracts, registry, bridge, IPC policy | 8 | 9 | no | medium | L |
| P2 | Wrap every source entry point, add `sync:*` handlers, map outcomes to IPC results | 8 (7 new to the plan) | 9 | no | medium | L |
| P3 | YouTube cancel (RSS and API batches) + tests | 2 | 8 | yes | medium | M |
| P4 | Weather + Astronomy cancel + tests | 4 | 8 | yes | medium | M |
| P5 | Sports (data + badges) cancel + tests | 4 | 9 | yes | medium | M |
| P6 | Saved Posts ntfy cancel + tests | 4 | 8 | yes | medium | M |
| P7 | Renderer `useSyncState`, `SyncButton`, browser mock baseline (ui: yes) | 5 | 8 | yes | medium | M |
| P8 | Migrate route and Settings buttons (ui: yes) | 6 | 8 | yes | medium | L |
| P9 | Migrate widget and widget-settings buttons (ui: yes) | 7 | 9 | yes | medium | L |
| P10 | Browser scenario, mock hold/cancel, docs, npm script (ui: yes) | 4 (3 new to the plan) | 6 | no | medium | M |

`Size XL · 10 phases · ~45 files · 7 parallel_safe (P3-P9) · longest chain P1 → P7 → P9 → P10 · risk high (cross-cutting IPC and concurrency; data-integrity guarantees across five sources; cancel and start races)`

### Design decisions

#### Verified repo facts the design rests on

- **Manual syncs** are plain `ipcMain.handle` request/response handlers. In `src/main/ipc/index.ts`: YouTube poll at line 1844, ntfy poll at 2460, weather refresh at 3510, astronomy at 3556 and 3563. In `src/main/sources/sports/ipc.ts`: sports refresh and badges at 191 and 209.
- **Trigger functions:** `triggerYouTubePollNow`, `triggerWeatherRefresh`, `triggerAstronomyRefresh`, `triggerNtfyPoll`, `refreshSportsData`, `refreshSportsBadges`. Scheduled polls call the same inner functions: `pollAllEnabledChannels("automatic")`, `triggerWeatherRefresh(undefined, "automatic")`, `runNtfyPoll`, `refreshSportInternal(..., "automatic")`.
- **`src/main/security/network.ts`** already supports `signal`, including aborting mid-body reads. A fetch timeout also surfaces as `AbortError`. So never classify a cancel by error name alone; always require `ctx.signal.aborted`.
- **IPC policy:** `RENDERER_TO_MAIN_CHANNELS` is derived from a prefix regex in `src/main/security/ipc-policy.ts`. The prefixes today are `weather:|astronomy:|settings:|sports:|youtube:|reddit:|scripts:|…`. A `sync:` prefix must be added, or the preload will reject the new channel. `src/preload/index.ts` imports the sets, so it needs no edit.
- **Renderer tests:** Vitest uses `environment: "node"` with no jsdom or testing-library. Component tests use `renderToStaticMarkup` or direct function calls. So hover and focus must be CSS-driven (Tailwind group variants) and are verified by Playwright, not Vitest.
- **Browser mock:** `scripts/renderer-browser-api.mjs` fails the browser tests on any unhandled IPC channel or event. It has no handlers for `weather:refresh`, `youtube:pollNow` and the other refresh channels. `sync:getState` and the `sync:stateChanged` event must be added before any widget calls the new hook.
- **Per-unit transactions today:**
  - YouTube: each API video batch commits in `ingestTx`, and each thumbnail batch in `applyBatchUpdates`. The RSS phase writes nothing.
  - Weather: one transaction per location. The astronomy enrichment is a separate single-statement upsert.
  - Sports: `upsertEvents` is a transaction per league or team. `syncLeagueCatalog` upserts leagues in an un-wrapped loop. Badge cache upserts are single-statement and idempotent.
  - ntfy: `persistSavedPost` runs in a transaction per URL.
  - Astronomy: a single upsert per location.
- **Notification dispatch:** YouTube fires once at the end of the poll with all committed entries. Weather fires per location right after its commit. Saved Posts fires once at the end with the ingested count (it ignores 0).
- **YouTube retry:** the "retry or backoff" path is `enqueueRetryBatch` (`yt_sync_retry_batches`). It must not run on cancel. Dropped videos remain "new" next poll because ids are diffed against `yt_videos`, so no repair is needed.
- **ntfy specifics:**
  - `dedupeTracker.shouldProcessUrl` writes `ingested_links` before the metadata fetch, so dropped URLs must be released with `removeUrls`.
  - The `ntfy_last_message_id` cursor must not advance past the first dropped item.
  - `processItemsWithDelay` sleeps at least 5s between items with a non-abortable `setTimeout`.
- **Astronomy is synchronous:** `refreshLocationInternal` has no `await`, so a cancel can never be observed mid-run today. The loop needs a yield between units.

#### Registry design (main, new `src/main/sync/registry.ts`, no Electron imports)

- **Keys:** `SyncKey = "weather" | "astronomy" | "youtube" | "saved_posts" | \`sports:${SupportedSport}\` | \`sports-badges:${SupportedSport}\``.
  - Why per-sport keys: the renderer calls `SPORTS_REFRESH` once per sport with `Promise.all`, and sport ids contain spaces (for example "Ice Hockey"). A single `sports` key would coalesce those calls into one run that covers only the first sport.
  - `isSyncKey()` in `src/shared/sync.ts` validates against `SUPPORTED_SPORTS`.
- **`runSync(key, origin, fn)`** where `origin` is `"manual" | "scheduled"` and `fn(ctx) => Promise<T>`. The context is `{ key, origin, signal, setTotal(n), unitDone(committed = true), progress }`.
  - No entry exists: create one with status `running`, broadcast, run `fn`.
  - Entry is `running` and origin is `manual`: join it, so the request resolves with the same outcome. This keeps the existing coalescing behaviour.
  - Entry is `stopping` and origin is `manual`: throw `SyncStoppingError("The previous sync is still stopping. Try again in a moment.")`. Handlers already convert thrown errors to `{ ok: false, error }`.
  - Any entry exists and origin is `scheduled`: return `{ status: "skipped", reason }`.
- **Outcome type:** `SyncOutcome<T>` is one of
  - `{ status: "completed", value: T, progress }`
  - `{ status: "cancelled", value: T | undefined, progress }`
  - `{ status: "skipped", reason }`
- **Cancelled rule:** a run is cancelled if `signal.aborted` when `fn` settles, unless `progress.total > 0 && processed >= total`.
  - `fn` resolving with a partial value, or throwing while `signal.aborted`, both count as cancelled. A cancel is never an error and is not logged as a failure.
  - Sources must return partial values on cancel rather than throw.
  - `progress.completed` counts committed units. An internal `processed` counter counts finished units, committed or failed. This keeps "N of M updated" honest when a unit fails.
- **`cancel(key)`:** if the entry is `running`, set `stopping`, `abort(new DOMException("Sync cancelled","AbortError"))`, broadcast, and return true. Otherwise return false. `cancelMany(keys)` and `abortAll()` are also exported.
- **Cleanup ordering:** the entry is removed and idle is broadcast only after `fn` has fully settled (cleanup, cursor writes and notifications done). Only then does the outcome promise resolve. This guarantees "no new sync until cleanup finished", and a renderer that restarts on result always sees idle.
- **State:** `getSnapshot(): { seq, runs: SyncRunState[] }` and `subscribe(listener)`. `seq` increments on every change. `SyncRunState = { key, status: "running"|"stopping", origin, startedAt }`.
- **Abort helpers** exported from the same file: `isAbortError`, `throwIfAborted`, `abortableDelay(ms, signal)` and `raceWithAbort(promise, signal)`.
- **`src/main/sync/electron-bridge.ts`:** `initSyncBridge()` subscribes to the registry and sends `IPC.SYNC_STATE_CHANGED` with the snapshot to all non-destroyed BrowserWindows. It also registers `app.on("before-quit", () => abortAll())`.
  - Quit abort uses no wait. Per-unit transactions are atomic, so a process exit mid-run rolls back only the unit in flight.
  - `initSyncBridge()` is called from `registerIpcHandlers()`.

#### IPC contracts (`src/shared/ipc-types.ts`)

- New channels: `SYNC_CANCEL: "sync:cancel"`, `SYNC_GET_STATE: "sync:getState"` (both renderer to main), `SYNC_STATE_CHANGED: "sync:stateChanged"` (main to renderer, payload is the full snapshot).
- New types:
  - `SyncKey`
  - `SyncProgress { completed, total }`
  - `SyncCancelFields { cancelled?: boolean; progress?: SyncProgress }`
  - `SyncRunState`
  - `SyncStateSnapshot { seq, runs }`
  - `SyncCancelRequest { keys: SyncKey[] }`
  - `SyncCancelResult { ok, error, cancelledKeys }`
- Result types gain `SyncCancelFields`: `IpcMutationResult` consumers for YouTube, Weather and Sports, `AstronomyRefreshResult`, and `NtfyPollResult`.
- A cancelled result is `{ ok: true, error: null, cancelled: true, progress }`. Legacy `!result.ok` checks do not show an error. Every migrated caller checks `cancelled` before reporting success.
- **Cancel handler:** `sync:cancel` validates `keys` as an array of at most 16 valid `SyncKey`s. It cancels the running ones and returns immediately. The original pending request resolves later with the cancelled outcome.
- **Snapshot ordering:** the renderer subscribes first, then calls `sync:getState`, and applies the result only if `seq` is greater than the current seq.
- **Policy:** add `sync:` to the prefix regex and `SYNC_STATE_CHANGED` to `MAIN_TO_RENDERER_CHANNELS`.

#### Per-source unit definitions (what "N of M" means)

- **YouTube:** the unit is a committed batch. Total is thumbnail batches plus video API batches, set after the RSS and diff phase.
  - A cancel during the RSS phase (no commits yet) returns `{ completed: 0, total: 0 }`, and the note reads "Stopped.".
  - On cancel the loop breaks and falls through to the existing tail: debug snapshot, `emitYoutubeUpdated`, notifications. The tail only holds committed entries.
  - RSS and API fetch `catch` blocks must not record channel errors or `enqueueRetryBatch` when `signal.aborted`.
- **Weather:** the unit is a location (fetch, transaction, notify, astronomy enrichment).
  - Check the signal before each location and after the fetch, before the transaction.
  - Thread the signal into `fetchForecast` and `fetchAirQuality`. Air quality currently swallows errors and must rethrow when aborted.
  - Nested astronomy enrichment receives the weather run's context and does not register its own run.
  - `refreshedCount` is the number of committed locations.
- **Astronomy:** the unit is a location. Make the loop sequential with `await new Promise(setImmediate)` between units, and check the signal before each unit. A unit already running synchronously cannot be interrupted, so a cancel can only take effect between units.
- **Sports:** the unit is an enabled league, then a tracked team. Total is the number of enabled leagues plus the number of tracked teams.
  - Skip `upsertCacheMeta` and `scheduleLiveRefreshIfNeeded` on cancel, so a partial run is not marked fresh for the day.
  - Emit `emitSportsUpdated({ ok: true })` on cancel so the renderer reloads partial data.
  - Do not emit `emitSportsFetchWarning`, and do not count an aborted league as failed.
  - The queued forced-refresh chain in `refreshSportInternal` must not re-run after a cancelled predecessor.
  - Wrap the `syncLeagueCatalog` upsert loop in one `db.transaction`.
  - Badge refresh: the unit is a league.
- **Sports signal plumbing:** use an `AsyncLocalStorage<AbortSignal>` in `sports/api.ts`, exposed as `runWithSportsSignal(signal, fn)`, instead of adding a parameter to about 20 call sites. The alternative is explicit `signal` parameters. ALS is chosen because `backfillEventTeamBadges` and `searchTeamBadgeByName` are shared with non-sync paths (`addSportsTeam`), which then stay unchanged.
  - Inside `fetchText`: relay the ALS signal into the per-request controller.
  - Bypass `inFlightGets` sharing when an ALS signal is present, so aborting one run cannot reject another caller's request.
  - Make `scheduleSportsRequest` abort-aware: `await previous` and `delay(waitMs)` become abortable, and `releaseQueue()` must always run.
  - Never retry, back off or set the 429 cooldown when `signal.aborted`.
- **Saved Posts (ntfy):** the unit is one URL (metadata fetch, then the `persistSavedPost` transaction).
  - Thread the signal into the ntfy list `fetchBoundedText` and make the inter-item delay abortable.
  - Wrap each `fetchMetadataForUrl` in `raceWithAbort`. Do not thread the signal into `generic-link-metadata`, `x-oembed` and `bluesky`. They are best-effort, bounded to 5s or less, and only write caches. This is a deliberate shortcut, flagged in Risks.
  - On cancel, call `dedupeTracker.removeUrls` for all dropped pending URLs.
  - On cancel, write only `ntfy_last_message_id`. It becomes the earliest failed item's retry cursor if one exists, otherwise the first dropped item's cursor; skip it when the cursor is null. Do not write `ntfy_last_polled_at` or `ntfy_last_sync_summary`.
  - Do not record cancelled items in `failedEntries`.
  - `runNtfyPoll` still emits `emitNtfyIngestComplete` and `notifySavedPostsSync(ingested)` for committed items. It does not treat the cancel as an error.
  - Replace the `pollingInProgress` flag with the registry.
- **Reddit digest sync (`syncDigestSubreddits`): out of scope.** Verified: it ensures a bundled script and fire-and-forgets `runScriptById`, returning `{ ok: true }` immediately. Completion arrives through `SCRIPTS_RUN_COMPLETE`. It is a script-runner action, and the script system already has `SCRIPTS_CANCEL`. Follow-up (outside this plan): map its button to `scripts:cancel`.

#### Resolved cross-cutting questions

- **Weather 60s cooldown:** a cancelled refresh does not count against the cooldown.
  - `useWeatherRefresh` and `AstronomyWidget` restore `lastManualRefreshAt` to its prior value when the result is cancelled.
  - The click handler checks status first. If status is syncing, the click cancels and skips the cooldown check entirely.
- **One key covering several buttons or instances:** every instance and button subscribes to the same key set through `useSyncState(keys)`, so all show the same state. A click cancels whichever run is in flight, including a scheduled one.
  - Per-instance cooldown refs stay per-instance.
  - Sports widgets use the keys of their selected sports. Sports settings use two buttons with separate key sets (scores and badges).
- **Scheduled and system runs register too:** the registry is the only concurrency guard.
  - They are registered after the existing dev-test-data and harness early returns, so no state flicker occurs there.
  - Internal fire-and-forget calls (`onLocationSaved`, `addSportsLeague`) use origin `scheduled` semantics (skip when busy).
- **Live-score refresh timers** (`runLiveRefresh`) are not registered. They are a background ticker, not a sync. Clicking stop does not stop them (documented in Risks).
- **Quit:** abort all runs on `before-quit` (yes).
- **Widget removal:** do not abort. Runs are source-level, owned by main, and other instances or scheduled polls share them. This is flagged as an open question so you can overrule it.
- **Existing buttons:**
  - In scope: YouTube "Sync", Saved Posts "Sync", StaleWarning "Sync Now", Sports route "Refresh", Sports settings "Refresh scores" and "Refresh badges/logos", SportsWidget refresh, Weather widget refresh, Weather settings "Refresh Now", Astronomy widget refresh, Settings YouTube "Poll Now".
  - Out: ScriptManager "Refresh scripts" (a local script list rescan, no sync channel), ExpandedGameCard "Refresh details" (single on-demand event detail fetch, no registered channel), and the Weather "Retry" link (an error-state action only visible when not refreshing; the widget's SyncButton is the stop control).
  - The ntfy "Test" buttons (Settings and NtfyOnboardingWizard) share the `reddit:pollNtfy` channel. They stay non-cancellable text buttons, but must handle a `cancelled` result with a neutral "Test stopped." toast instead of "Connected".
  - `Dashboard.tsx` startup sports refresh needs no change (cancelled results have `ok: true`).

#### UI spec (for P7 to P10)

- **Source and guide:** there is no DESIGN.md. Decision: do not create one, and cite `docs/ui-ux.md` (shadcn on Radix, tokens, keyboard focus, WCAG AA) and `docs/widget-design-guidelines.md` (about lines 215-235: `role="status"`, clear in-progress state, visible focus) as the guides. This is a flagged proposal you can overrule. P10 appends a short "Manual sync button" section to `docs/widget-design-guidelines.md`.
- **Tokens and theme:** only existing CSS-variable utilities from `main.css`: `text-muted-foreground`, `hover:bg-accent`, `hover:text-foreground`, `ring-ring`, and the Button outline variant. No hard-coded colors. Both light and dark themes inherit from the tokens.
- **Components:**
  - Create `src/renderer/src/components/ui/sync-button.tsx`, which composes the existing `Button` and the shared `Tooltip`.
  - Icons from lucide-react: `RefreshCw` (idle), `LoaderCircle` (syncing and stopping), `X` (hover or focus while syncing). No new dependency.
  - Props: `status`, `onClick`, `idleLabel`, `variant: "icon" | "button"`, plus `Button` `variant`, `size` and `className` pass-through for the button variant, and `children` as the visible text.
  - `variant="icon"` reproduces the existing raw widget-header look: `rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground`, 16px icon, 24px hit area. This keeps all six widget headers visually unchanged.
  - Tooltip: always on the icon variant. On the button variant, only while syncing or stopping.
- **Layout and sizes:** the footprint is identical in all states. The icon variant stays 24px square. The text variant keeps its visible label constant (it does not change to "Syncing…" or "Polling…"), so there is no layout shift in narrow widgets. Spinner and X are both `h-4 w-4`, or the Button's `[&_svg]:size-4`. The two glyphs are stacked in a `group/sync` container so the swap does not move anything. The Settings "Poll Now" label no longer changes to "Polling..."; this is a proposal, alternative: keep the old label text.
- **States per component:**
  - Idle: `RefreshCw`, name is `idleLabel`.
  - Hover: the existing `hover:bg-accent hover:text-foreground`.
  - Focus: `focus-visible:ring-2 ring-ring` (matches Button; the raw widget buttons gain a visible ring, which is a small improvement).
  - Pressed: no extra style, matching Button.
  - Syncing: `LoaderCircle` with `animate-spin motion-reduce:animate-none`. On `group-hover/sync` and `group-focus-visible/sync` the spinner is hidden and `X` is shown. Accessible name and tooltip are "Stop sync".
  - Stopping: spinner stays with no X swap, `opacity-60`, `cursor-wait`, `aria-disabled="true"` (not `disabled`, so focus stays), click is a no-op, name "Stopping sync", tooltip "Stopping…".
  - Disabled: no new disabled state. Features that are disabled keep their existing behaviour.
  - Error: not a button state. Existing toasts and the widget error text remain.
  - Post-cancel note: a neutral sonner toast `toast("Stopped, 3 of 8 updated.")`, not success or error.
- **Interaction:**
  - Keyboard: Enter or Space activates. When syncing it cancels.
  - The same `<button>` element is rendered in every state, with only attributes and children changing, so focus is retained.
  - Radix Tooltip opens on keyboard focus.
  - The X shows on `:hover` and on `:focus-visible`.
- **Accessibility:**
  - `aria-label` is "Stop sync" while syncing and "Stopping sync" while stopping, otherwise `idleLabel`.
  - The syncing glyph differs from the idle glyph, so state is not conveyed by motion alone. This also holds under reduced motion.
  - A permanent `<span role="status" className="sr-only">` inside the button, or adjacent to it, announces "Syncing" or "Stopping sync". The post-cancel toast is announced through sonner's polite live region.
  - Contrast reuses existing tokens (4.5:1 text, 3:1 icon).
  - "Stop sync" contains the visible text "Sync", which satisfies label-in-name (WCAG 2.5.3) for the text variant.
- **Content:**
  - Idle labels stay the user's established ones: "Sync", "Sync Now", "Refresh", "Refresh scores", "Refresh badges/logos", "Refresh Now", "Poll Now", and the widget aria-labels "Refresh weather data", "Refresh astronomy data", "Refresh sports data".
  - Note text from `formatStoppedNote(progress)` in `src/shared/sync.ts`: `total > 0` gives "Stopped, N of M updated." and `total === 0` gives "Stopped.".
  - Sports aggregates by summing progress across sports.
  - Icon-first buttons keep their existing icon-only or text form. Text buttons stay text (flagged assumption; the user's established labels are not dropped).

### Phases

#### P1: Shared contracts, registry, bridge, policy

- **depends_on:** none. **parallel_safe:** no. **effort:** medium. **ui:** no.
- **Files:**
  - Modify `src/shared/ipc-types.ts`
  - Create `src/shared/sync.ts`
  - Create `src/shared/__tests__/sync.test.ts`
  - Create `src/main/sync/registry.ts`
  - Create `src/main/sync/electron-bridge.ts`
  - Create `src/main/sync/__tests__/registry.test.ts`
  - Modify `src/main/security/ipc-policy.ts`
  - Modify `src/main/security/__tests__/ipc-policy.test.ts`
- **Steps:**
  1. In `ipc-types.ts`, add the three channels and the types listed above. Add optional `SyncCancelFields` to `NtfyPollResult` and `AstronomyRefreshResult`, and export type aliases for IPC results with cancel fields.
  2. In `src/shared/sync.ts`, add `isSyncKey`, `syncKeysForSports(sports)`, `sportsBadgeKey` and `sportsKey` builders, and `formatStoppedNote`, plus tests.
  3. In `registry.ts`, implement `runSync`, `cancel`, `cancelMany`, `abortAll`, `getSnapshot`, `subscribe`, `SyncStoppingError` and the abort helpers, per the Registry design. Export a singleton. Export `cancelFields(outcome)` mapping an outcome to `{ cancelled?, progress? }`.
  4. In `electron-bridge.ts`, implement `initSyncBridge()` for broadcast and the quit hook. Guard `win.isDestroyed()`.
  5. In `ipc-policy.ts`, add `sync:` to `rendererChannelPrefixes` and `SYNC_STATE_CHANGED` to `MAIN_TO_RENDERER_CHANNELS`.
  6. In `ipc-policy.test.ts`, assert `SYNC_CANCEL` and `SYNC_GET_STATE` are renderer-to-main only, and `SYNC_STATE_CHANGED` is main-to-renderer only.
  7. In `registry.test.ts`, fake timers or controllable promises cover:
     - start broadcasts running;
     - a manual start while running joins the same outcome;
     - a manual start while stopping throws `SyncStoppingError`;
     - a scheduled start is skipped in both states;
     - cancel flips to stopping and aborts the signal;
     - the entry is removed only after `fn` settles, with idle broadcast before the outcome resolves;
     - cancel with partial progress gives `cancelled`;
     - cancel after all units gives `completed`;
     - throwing while aborted gives `cancelled`;
     - a non-abort throw rethrows and clears the entry;
     - `seq` is monotonic;
     - `abortAll` aborts everything;
     - an invalid key is rejected by `isSyncKey`.
  8. In `sync.test.ts`, cover key validation (including "Ice Hockey") and `formatStoppedNote`.
  9. Run the checks.
- **Acceptance criteria:**
  - Registry unit tests pass.
  - The ipc-policy test passes.
  - `npm run typecheck` is clean.
  - No existing behaviour changes.
- **Checks:** `npm run typecheck`, `npm test -- src/main/sync src/shared/__tests__/sync src/main/security`.

#### P2: Wrap sources, add `sync:*` handlers, map outcomes

- **depends_on:** P1. **parallel_safe:** no. **effort:** medium. **ui:** no.
- **Files:**
  - Modify `src/main/ipc/index.ts`
  - Modify `src/main/sources/youtube/index.ts`
  - Modify `src/main/sources/weather/index.ts`
  - Modify `src/main/sources/astronomy/index.ts`
  - Modify `src/main/sources/reddit/index.ts`
  - Modify `src/main/sources/sports/index.ts`
  - Modify `src/main/sources/sports/ipc.ts`
  - Modify `src/main/security/__tests__/ipc-policy.test.ts` (P1 file, dependent)
- **Steps:**
  1. In `ipc/index.ts`, register `SYNC_CANCEL` (validate keys, call `cancelMany`) and `SYNC_GET_STATE` (return `getSnapshot()`). Call `initSyncBridge()` from `registerIpcHandlers`.
  2. YouTube: wrap `pollAllEnabledChannels` so `triggerYouTubePollNow` and the scheduled paths call `runSync("youtube", origin, ctx => pollInner(trigger, ctx))` after the existing feature and dev-test-data early returns. `triggerYouTubePollNow` returns `SyncOutcome<void>`. The inner function gains an optional trailing `ctx` parameter that is unused for now. The IPC handler returns `{ ok: true, error: null, ...cancelFields(outcome) }`.
  3. Weather: wrap `triggerWeatherRefresh(locationId, trigger)` the same way with key `"weather"`. It returns `SyncOutcome<number>`. Remove the `refreshPromises` map, since registry joining replaces it. The handler maps `refreshedCount` from `value ?? progress.completed`, plus cancel fields.
  4. Astronomy: `triggerAstronomyRefresh(locationId?, weatherTimestamp?, trigger?, parent?: SyncRunContext)`. When `parent` is given, run inline without registering. Otherwise wrap it in `runSync("astronomy", …)`. Keep the `inFlight` map. Return `AstronomyRefreshResult` with cancel fields. Add try/catch in the handlers that currently lack it.
  5. ntfy: wrap `runNtfyPoll` with key `"saved_posts"`. `triggerNtfyPoll` returns the result with cancel fields, and the `reddit:pollNtfy` handler passes them through. Remove `pollingInProgress`. A scheduled start while busy returns zeros.
  6. Sports: in `refreshSportInternal` and `refreshSportsBadgesInternal`, wrap the task creation in `runSync(\`sports:${sport}\`, …)` or `sports-badges:`. Keep the existing `refreshPromises` and queue logic. Origin is `scheduled` when `trigger === "automatic"`, else `manual`. `refreshSportsData` and `refreshSportsBadges` return the outcome, and `sports/ipc.ts` maps it with cancel fields. Sports errors still go through the existing catch.
  7. Add a source-level assertion in `ipc-policy.test.ts` that `ipc/index.ts` registers both `sync:` handlers.
  8. Verify the behaviour is unchanged when nothing is cancelled: existing tests pass.
  9. Run the checks.
- **Acceptance criteria:**
  - The app typechecks. Starting any sync broadcasts running then idle. `sync:getState` returns the active runs.
  - Existing source tests pass (youtube, reddit, weather, sports and astronomy feature-gating and ntfy tests).
  - With no cancel, behaviour is identical.
- **Checks:** `npm run typecheck`, `npm test`, `npm run test:local-test-data -- --widget weather`.

#### P3: YouTube cancel

- **depends_on:** P2. **parallel_safe:** yes (disjoint files). **effort:** medium (complex single function). **ui:** no.
- **Files:** modify `src/main/sources/youtube/index.ts`; create `src/main/sources/youtube/__tests__/cancel.test.ts`.
- **Steps:**
  1. Thread `ctx.signal` into `fetchRssCandidatesForChannel`, `refreshChannelThumbnailsFromApi` and the videos.list `fetchBoundedText` call.
  2. Check `signal.aborted` before each channel fetch, thumbnail batch, video batch, and before `writeDebugArtifact` calls. Break out of the loops on cancel.
  3. In all three catch blocks, if `signal.aborted`, do not push `channelErrors` or `failedChannelIds`, do not count `failedBatches`, and do not call `enqueueRetryBatch`. Break instead.
  4. After the RSS and diff phase, call `ctx.setTotal(thumbBatches + videoBatches)`. Call `ctx.unitDone()` after each `applyBatchUpdates` and `ingestTx` commit.
  5. Cancel during the RSS phase: return immediately with `{ 0, 0 }` before any DB write, skipping the API phase.
  6. Fall through to the existing tail on a cancelled API phase. Use `status: "ok"` with `cancelled: true` in the debug snapshot (avoids unknown status values). The tail's notifications carry committed entries only.
  7. Tests (mock `fetchBoundedText` in `../../../security/network`, in-memory DB with `yt_channels`, `yt_videos` and `yt_sync_retry_batches` mirroring migrations, `isDevTestDataActive` false, and the notification service; mock whatever `writeDebugArtifact` needs):
     - 120 new videos make 3 batches. Calling `cancel("youtube")` from inside the mocked fetch for batch 2 gives `cancelled` with `completed: 1, total: 3`. `yt_videos` contains only batch 1 rows, no retry rows exist, and notifications contain only batch 1 entries.
     - A cancel during RSS leaves no rows, and the outcome is `{ 0, 0 }`.
     - A manual start while stopping rejects, and a new run succeeds after settle.
     - A normal run is unchanged.
  8. Run the checks.
- **Acceptance criteria:** the test cases above pass. Existing YouTube tests pass. No retry batch is enqueued on cancel.
- **Checks:** `npm test -- src/main/sources/youtube`, `npm run typecheck`.

#### P4: Weather and Astronomy cancel

- **depends_on:** P2. **parallel_safe:** yes. **effort:** medium. **ui:** no.
- **Files:** modify `src/main/sources/weather/index.ts` and `src/main/sources/astronomy/index.ts`; create `src/main/sources/weather/__tests__/cancel.test.ts` and `src/main/sources/astronomy/__tests__/cancel.test.ts`.
- **Steps:**
  1. Weather: thread `ctx.signal` into `fetchForecast` and `fetchAirQuality`. Air quality rethrows when `signal.aborted`.
  2. In `doRefresh`, `ctx.setTotal(locations.length)`. Check the signal before each location and again after the fetch, before the transaction.
  3. Call `unitDone()` after the commit, and fire the notification only after the commit as before.
  4. Skip the astronomy enrichment if aborted. When it runs, call `triggerAstronomyRefresh(location.id, time, trigger, ctx)` so it runs inline.
  5. On cancel, return the committed count and still `emitWeatherUpdated()` if `completed > 0`.
  6. Astronomy: replace the concurrent start-all loop with sequential units. `await new Promise(r => setImmediate(r))` between units, and check the signal before each. Keep the `inFlight` coalescing map.
  7. Call `setTotal(targets.length)` and `unitDone()` after each location's upsert. Return `{ ok: true, error: null, refreshedCount, cancelled?, progress? }`.
  8. Weather tests (mock `fetchBoundedText`, in-memory DB with `weather_cache` and `weather_alert_state` pre-seeded with an old row for every location; mock notifications):
     - Three locations, with `cancel("weather")` triggered inside location 2's fetch. Location 1 has a new row and a notification. Locations 2 and 3 keep their old rows untouched. The outcome is `{ 1, 3 }`.
     - A cancel during air quality is not swallowed as null.
     - Astronomy calls are skipped after cancel.
  9. Astronomy test: mock `calculateGroupsForLocation` so `cancel("astronomy")` fires on its first call. The outcome is `{ 1, N }`, and the cache holds only location 1.
- **Acceptance criteria:** tests pass. A cancelled weather run leaves every dropped location's cached data byte-identical.
- **Checks:** `npm test -- src/main/sources/weather src/main/sources/astronomy`, `npm run typecheck`.

#### P5: Sports cancel

- **depends_on:** P2. **parallel_safe:** yes. **effort:** medium. **ui:** no.
- **Files:** modify `src/main/sources/sports/index.ts` and `src/main/sources/sports/api.ts`; create `src/main/sources/sports/__tests__/cancel.test.ts` and `src/main/sources/sports/__tests__/api.cancel.test.ts`.
- **Steps:**
  1. In `api.ts`, add the `AsyncLocalStorage<AbortSignal>` with `runWithSportsSignal`. Update `fetchText` and `scheduleSportsRequest` as described in the Sports signal plumbing decision.
  2. In `index.ts`, wrap the run bodies in `runWithSportsSignal(ctx.signal, …)`.
  3. In `doRefreshSport`, compute enabled leagues and tracked teams up front and `setTotal`. Check the signal before each league and team. In the per-league `try/catch`, classify `signal.aborted` as dropped rather than failed. Call `unitDone` only after the `upsertEvents` commit.
  4. On cancel, skip `upsertCacheMeta`, `scheduleLiveRefreshIfNeeded` and the failed-all error. Emit `ok: true` data-updated.
  5. In `refreshSportInternal`, the queued forced chain resolves with the cancelled outcome and does not start a new refresh. The `.catch` path does not emit an error for cancelled runs.
  6. Wrap the `syncLeagueCatalog` loop in `db.transaction`.
  7. Badge refresh follows the same pattern. The unit is a league, and `upsertBadgeCacheMeta` is skipped for a dropped league. Opponent badge upserts that already committed are kept.
  8. `api.cancel.test.ts`: an aborted signal means a single fetch call, no retry, no cooldown set, and the queue is released promptly. A relayed abort mid-request rejects quickly.
  9. `cancel.test.ts` (follow the mocking style of `refresh.team-identity.test.ts`): three enabled leagues, `cancel("sports:Basketball")` fires during league 2's fetch. League 1 events are committed, league 2 keeps old events, the cache meta is not updated, no warning is emitted, and the outcome is `{ 1, 3 }`.
- **Acceptance criteria:** tests pass. Existing sports tests, including `api.resilience`, pass.
- **Checks:** `npm test -- src/main/sources/sports`, `npm run typecheck`.

#### P6: Saved Posts (ntfy) cancel

- **depends_on:** P2. **parallel_safe:** yes. **effort:** medium. **ui:** no.
- **Files:** modify `src/main/sources/reddit/ntfy.ts`, `src/main/sources/reddit/index.ts` and `src/main/sources/link-sources.ts`; create `src/main/sources/reddit/__tests__/ntfy.cancel.test.ts`.
- **Steps:**
  1. `pollNtfy(db, trigger, ctx?)` takes an optional trailing context, so existing tests still work. Thread `ctx.signal` into the list fetch. The `catch` for "ntfy unreachable" must not write a summary or throw when `signal.aborted`.
  2. `processItemsWithDelay` takes an optional `signal` in its options. Check it before each item, and make the delay `abortableDelay`.
  3. `fetchMetadataForUrl(url, note, signal?)` is wrapped with `raceWithAbort` at the call site in `ntfy.ts`. Add the optional parameter in `link-sources.ts` only if needed to keep the call tidy.
  4. `ctx.setTotal(pendingUrls.length)`. Call `unitDone()` after a committed `persistSavedPost`. Failed items count as processed but not committed.
  5. On cancel:
     - `removeUrls` for every dropped pending URL;
     - compute the cursor (earliest failed `retryCursor`, else the first dropped item's cursor);
     - write only `ntfy_last_message_id` through the existing transaction helper, skipping it when null;
     - do not touch `ntfy_last_polled_at` or the summary;
     - return partial counts.
  6. In `runNtfyPoll`, on a cancelled outcome still call `emitNtfyIngestComplete(postsIngested)` and `notifySavedPostsSync(postsIngested)`. Do not log it as a failure. The `reddit:pollNtfy` handler returns the partial counts with cancel fields.
  7. Tests (reuse the DB helper from `ntfy.test.ts`): three URLs, and `cancel("saved_posts")` fires inside the 1st item's `fetchMetadataForUrl` mock.
     - One `saved_posts` row, and `ingested_links` contains only the first URL.
     - The cursor equals the id before the first dropped message.
     - No failure summary is written.
     - The notification is called with 1.
     - A cancel during the 5s delay returns promptly.
     - An existing-behaviour test confirms an uncancelled run is unchanged.
  8. Run the checks.
- **Acceptance criteria:** tests pass. A dropped URL is picked up again by the next poll and not duplicated.
- **Checks:** `npm test -- src/main/sources/reddit`, `npm run typecheck`.

#### P7: Renderer foundation (ui: yes)

- **depends_on:** P1. **parallel_safe:** yes (renderer plus one script, disjoint from P2-P6). **effort:** medium.
- **Files:**
  - Create `src/renderer/src/hooks/useSyncState.ts`
  - Create `src/renderer/src/hooks/useSyncState.test.ts`
  - Create `src/renderer/src/components/ui/sync-button.tsx`
  - Create `src/renderer/src/components/__tests__/SyncButton.test.tsx`
  - Modify `scripts/renderer-browser-api.mjs` (baseline: `sync:getState` returns `{ seq: 0, runs: [] }`, `sync:cancel` returns `{ ok: true, error: null, cancelledKeys: [] }`, add `"sync:stateChanged"` to `supportedEvents`)
- **Steps:**
  1. `useSyncState.ts` has a module-level store like `youtube-updated-subscription.ts`: one IPC subscription while any subscriber exists, subscribe first then `getState`, apply a snapshot only if its `seq` is newer, keep the last snapshot. Export `deriveSyncStatus(runs, keys, local)` as a pure function.
  2. Export `useSyncState(keys)` built on `useSyncExternalStore`, returning `"idle" | "syncing" | "stopping"`. Stopping beats syncing across keys.
  3. Export `cancelSync(keys)` calling `sync:cancel`.
  4. Export `useSyncButton({ keys, start, onSettled })`. The hook holds local `pending` and `stopRequested`.
     - `status` comes from main state; local `pending` bridges the gap before the first broadcast.
     - Clear `pending` as soon as the `start` invoke settles, then call `onSettled` (so post-run refetch does not keep the button spinning).
     - Click: idle starts `start`; syncing sets `stopRequested` and calls `cancelSync`; stopping is a no-op.
     - Reset `stopRequested` when back to idle.
     - Keep `keys` stable by memoizing on a joined string.
  5. `sync-button.tsx` implements the UI spec: a single `<button>`, the `group/sync` icon stack, the `role="status"` sr-only text, and the tooltip rules.
  6. Tests: `deriveSyncStatus` tables (multi-key, stopping precedence, local pending); store snapshot ordering (a stale `getState` seq is ignored); `renderToStaticMarkup` of `SyncButton` for every status and both variants (inside `TooltipProvider`), asserting aria-label, `aria-disabled`, both icon nodes and their group classes, and `motion-reduce:animate-none`.
  7. Add the mock baseline as described above.
  8. Run the checks.
- **Acceptance criteria:**
  - Unit tests pass and `npm run test:renderer-browser` stays green (nothing renders the component yet).
  - The accessible name is "Stop sync" while syncing and "Stopping sync" while stopping.
  - The same `<button>` markup is produced in every state.
- **UI acceptance criteria:** the component can be rendered in all three states with a visible X on hover or focus (verified in P10).
- **UI check:** visual check not run in P7; no screen consumes the component yet. It is verified in P8-P10 with `npm run dev:renderer-browser`.
- **Checks:** `npm run typecheck`, `npm test -- src/renderer/src/hooks/useSyncState src/renderer/src/components/__tests__/SyncButton`, `npm run test:renderer-browser`.

#### P8: Migrate route and Settings buttons (ui: yes)

- **depends_on:** P2, P7. **parallel_safe:** yes (disjoint from P9). **effort:** medium.
- **Files:** modify `src/renderer/src/routes/YouTube.tsx`, `src/renderer/src/routes/SavedPosts.tsx`, `src/renderer/src/modules/saved-posts/StaleWarning.tsx`, `src/renderer/src/routes/Sports.tsx`, `src/renderer/src/routes/Settings.tsx`, `src/renderer/src/modules/saved-posts/NtfyOnboardingWizard.tsx`.
- **Steps:**
  1. YouTube route: replace the `syncing` state and Button with `useSyncButton({ keys: ["youtube"], start: invoke(YOUTUBE_POLL_NOW) })` plus `SyncButton variant="button"`. Visible label "Sync". In `onSettled`: a cancelled result shows `toast(formatStoppedNote(progress))` and still `refetch()` (partial data). A completed result keeps the existing success and error toasts, and also handles `!result.ok`.
  2. SavedPosts route and StaleWarning: both use keys `["saved_posts"]` and the same hook. StaleWarning keeps `stopPropagation`. Replace its `loading` prop with a `syncStatus` and `onSyncClick`, or let it call the hook directly. A cancelled result calls `refetch()` and `staleness.refetch()`, but does not dismiss the stale warning or clear `setDismissedNtfyWarningKey`, since the sync was incomplete. It shows the stopped note.
  3. Sports route: `refreshAll` uses `syncKeysForSports(SUPPORTED_SPORTS)`. Aggregate cancelled results across the `Promise.all` by summing progress, show one toast, and do not report an error. The `RefreshCcw` icon is replaced by SyncButton's icons.
  4. Settings.tsx: the YouTube "Poll Now" button migrates to `SyncButton` (label "Poll Now", keys `["youtube"]`). Its `pollingNow` state is removed. Handle cancelled results with the stopped toast. The ntfy `handleTest` stays a plain button but treats `result.cancelled` as a neutral toast "Test stopped.", never "Connected.".
  5. NtfyOnboardingWizard `handleTest`: same cancelled handling.
  6. Accessible names are "Stop sync" and "Stopping sync" per the UI spec. Idle labels stay as listed in the Content section.
  7. Do not touch the ScriptManager button or ExpandedGameCard.
  8. Run the checks.
- **Acceptance criteria:** each migrated button shows idle, syncing (X on hover and focus), and stopping states. Clicking while syncing sends `sync:cancel`. The post-cancel note is the neutral "Stopped, N of M updated." toast. Two buttons for the same key (Saved Posts Sync and StaleWarning Sync Now) always show the same state.
- **UI acceptance criteria:**
  - No layout shift when the state changes.
  - The button stays focused across state changes.
  - The X is visible on hover and keyboard focus.
  - Reduced motion shows no spin.
- **UI check:** run `npm run dev:renderer-browser`, open the YouTube, Saved Posts, Sports and Settings routes. Check at the typical width and a narrow width (the 1-column or 4-column window), in light and dark. If not performed, report "visual check not run".
- **Checks:** `npm run typecheck`, `npm run test:renderer-browser`.

#### P9: Migrate widget and widget-settings buttons (ui: yes)

- **depends_on:** P2, P7. **parallel_safe:** yes (disjoint from P8). **effort:** medium.
- **Files:** modify `src/renderer/src/modules/weather/WeatherWidget.tsx`, `src/renderer/src/modules/weather/useWeatherRefresh.ts`, `src/renderer/src/modules/weather/WeatherSettingsTab.tsx`, `src/renderer/src/modules/astronomy/AstronomyWidget.tsx`, `src/renderer/src/modules/sports/SportsWidget.tsx`, `src/renderer/src/modules/sports/useSportsWidgetData.ts`, `src/renderer/src/modules/sports/SportsSettingsTab.tsx`.
- **Steps:**
  1. `useWeatherRefresh(locationId)` returns `{ status, onSyncClick, error, refreshNow }` built on `useSyncButton({ keys: ["weather"], … })`.
     - The cooldown check runs only in the start path, never in the cancel path.
     - On a cancelled result, restore `lastManualRefreshAt` to its previous value, so a cancel does not count against the 60s cooldown.
     - On a cancelled result, show the stopped toast, with no error state and no "Weather data refreshed.".
     - `refreshNow` (start only) stays for the Retry link.
  2. WeatherWidget: replace the raw refresh `<button>` with `SyncButton variant="icon"` (`idleLabel` "Refresh weather data"). Status comes from the hook. Keep `snapshotRefreshing` only for the status text. WeatherRefreshStatus is unchanged.
  3. WeatherSettingsTab "Refresh Now" uses the shared hook with `SyncButton variant="button"` and a constant label.
  4. AstronomyWidget: same pattern with keys `["astronomy"]`. Apply the same cooldown handling as weather. Idle label "Refresh astronomy data".
  5. SportsWidget and `useSportsWidgetData.refreshNow`: keys are the widget's `selectedSports`. A cancelled aggregate gives the stopped toast and no error state. The raw button is replaced by an icon `SyncButton` (label "Refresh sports data").
  6. SportsSettingsTab: two `SyncButton variant="button"` instances. Scores use `sports:<selectedSport>` ("Refresh scores") and badges use `sports-badges:<selectedSport>` ("Refresh badges/logos"). Handle cancelled results with the stopped toast.
  7. Verify that two instances of the same widget on a dashboard show identical state, and that the state survives navigation to another route and back (the store remains).
  8. Do not change the "Restore defaults" `RefreshCcw` icons in widgets.
  9. Run the checks.
- **Acceptance criteria:** same as P8, plus the weather cooldown behaviour above, and a run started by a scheduled poll shows the syncing state on the button.
- **UI acceptance criteria and UI check:** same as P8, additionally on the dashboard weather, astronomy and sports pages at small, medium and large widget sizes. The header icon button stays 24px.
- **Checks:** `npm run typecheck`, `npm run test:renderer-browser`, `node scripts/test-widget-refresh-browser.mjs`, `node scripts/test-sports-refresh-browser.mjs`.

#### P10: Browser scenario, mock hold/cancel, docs (ui: yes)

- **depends_on:** P2-P9. **parallel_safe:** no. **effort:** medium.
- **Files:** create `scripts/test-sync-cancel-browser.mjs`; modify `scripts/renderer-browser-api.mjs` (P7 file, dependent); modify `package.json` (add `"test:sync-cancel-browser": "node scripts/test-sync-cancel-browser.mjs"`); modify `docs/widget-design-guidelines.md`.
- **Steps:**
  1. Extend the mock: handlers for `weather:refresh`, `astronomy:refresh`, `astronomy:refreshAll`, `youtube:pollNow`, `sports:refresh`, `sports:refreshBadges`, `reddit:pollNtfy`. A scenario flag `holdSync` makes them return a promise held until `sync:cancel` resolves it with `{ ok: true, error: null, cancelled: true, progress: { completed: 1, total: 3 } }`. The mock emits `sync:stateChanged` through `__rendererBrowserEmit` with an increasing `seq`, and supports an externally-injected run to simulate a scheduled poll.
  2. Scenario script, with semantic Playwright locators:
     - Click the YouTube "Sync" button. The name becomes "Stop sync". Hover and keyboard focus show the X. Click again, and the name becomes "Stopping sync" then returns to "Sync". The toast text "Stopped, 1 of 3 updated." appears. Focus stays on the button.
     - Weather widget at the 12-column and 1-column projections.
     - Two instances of a widget show the same state.
     - Navigate away and back mid-run, and the button is still "Stop sync".
     - An injected scheduled run puts the button in syncing, and a click cancels it.
     - A click during stopping does not start a new sync.
     - The weather cooldown: cancel then refresh immediately starts without a "Please wait" toast.
     - `prefers-reduced-motion: reduce` shows no animation (the spinner has `animation-name: none`).
  3. Append a short "Manual sync button" section to `docs/widget-design-guidelines.md`: the SyncButton contract, state names, copy and the key conventions.
  4. Run the full check list.
- **Acceptance criteria:** the scenario passes headless. `npm run test:renderer-browser` stays green.
- **UI acceptance criteria:** state names, labels, X on hover and on focus, and toast text match the UI spec.
- **UI check:** run `npm run dev:renderer-browser` and view the sync buttons on the YouTube, Saved Posts, Sports and Settings routes and on the dashboard widgets, at a typical and a narrow widget size, in light and dark. If not performed, report "visual check not run".
- **Checks:** `npm run test:sync-cancel-browser`, `npm run test:renderer-browser`.

### Acceptance criteria (overall, mapped to scope)

- **Click while syncing cancels; hover shows "x"; label "Stop sync"; "x" also on focus:** P7, P8, P9, P10.
- **After cancel no further units start and it stops promptly:** the between-unit checks plus the aborted fetch, delay and queue in P3-P6.
- **Finished units updated, dropped units' data unchanged, never half-written:** a transaction per unit, with cancel checks only outside transactions (P3-P6 tests assert dropped rows are untouched).
- **No error, retry or backoff on cancel; "Stopped, N of M updated." note:** the registry classification, the `enqueueRetryBatch` guard, the sports fetch no-retry rule, and the renderer toast.
- **New sync blocked until the cancelled run has stopped:** the registry removes the entry only after cleanup, and a manual start while stopping throws `SyncStoppingError` (P1 and P2 tests).
- **Button correct after navigation, with a scheduled poll running, and with two instances:** the main-owned state and the shared store (P7), verified in P10.
- **Notifications fire for committed items only:** the weather per-location commit, the YouTube and ntfy tails with committed entries only (P3, P4, P6 tests).
- **Tests cover mid-run cancel for each multi-unit sync and the renderer button states:** P3-P6 for each source, P7 and P10 for the button states.

### Checks (overall)

1. `npm run typecheck`: must be clean for both the node and web projects.
2. `npm test`: full Vitest suite passes, including the new registry, source cancel and renderer tests.
3. `npm test -- sync` (or file filters per phase): focused runs.
4. `npm run test:renderer-browser`: all routes, widgets and Settings tabs pass with no unhandled shim IPC.
5. `npm run test:sync-cancel-browser`: the new scenario passes.
6. `npm run test:local-test-data -- --widget weather` (and `sports`, `youtube`, `saved_posts`, `astronomy`): focused Electron regressions confirm IPC policy and preload accept the new channels, and each widget still renders at all sizes.
7. `npm run build`: typecheck plus the production build succeed.

### Risks and open questions

**Risks**

- **Highest risk:** the YouTube poll function is about 800 lines with many catch blocks that record errors. Each `catch` needs an `aborted` guard. Missing one would silently write a retry batch or error row.
- **Cancel during a long step:** `writeDebugArtifact` and similar file writes are not abortable. A cancel is observed at the next check, so promptness is bounded by the longest non-abortable step.
- **ntfy metadata shortcut:** the race wrapper stops waiting but does not abort the underlying `generic-link-metadata`, `x-oembed` and bluesky requests. They finish in the background (5s or less) and only touch caches. Fully threading the signal there is a possible follow-up.
- **Sports ALS and shared GET dedupe:** bypassing `inFlightGets` when a signal is present can cause a rare duplicate request. The alternative would let a cancel reject another caller's request.
- **YouTube "N of M" is batch-based:** a cancel during the RSS phase reports "Stopped." with no counts, because nothing is committed in that phase. The unit is the committed batch, not the channel.
- **Astronomy cancel granularity:** a location's calculation is synchronous, so a cancel lands only between locations.
- **Notification timing:** YouTube and ntfy notifications fire at the end of the run (committed items only), not per unit at commit time. This is intentional, because per-unit dispatch would defeat their batching and collapsing.
- **Live-score ticker not cancellable:** `runLiveRefresh` timers are not registered, so the stop button does not stop live updates.
- **Sports badge cache:** opponent badge upserts that already committed stay after a cancel. They are idempotent single-statement writes and cannot sit inside a unit transaction that spans awaits.
- **Weather join semantics:** a manual refresh for location B while a run for A is in flight joins A's run (existing coalescing behaviour, now explicit).
- **ntfy Test buttons share the channel:** a run started from a Test button can be cancelled from a Sync button, and the Test button then shows the neutral "Test stopped." toast.

**Open questions (flagged proposals; not guessed)**

1. Should removing a widget from the dashboard abort an in-flight sync? Default here is no, because runs are source-level and shared. Quit does abort.
2. Should the Reddit digest "add subreddit" sync button map to `scripts:cancel` in a follow-up? It is out of scope here.
3. Toast versus an inline note for "Stopped, N of M updated." Default is a neutral toast, matching every existing sync result and avoiding layout changes in narrow widgets.
4. Should the text buttons keep a constant visible label while syncing (for example "Poll Now" no longer becomes "Polling...")? The default is yes, for stable width and label-in-name.
5. Should the visible label on text buttons change to "Stop" while syncing? Default is no.
6. Creating a `DESIGN.md` is not proposed. Cite `docs/ui-ux.md` and `docs/widget-design-guidelines.md` instead.

### Out of scope / do not touch

- What each sync fetches, polling schedules, and all-or-nothing sync behaviour.
- Anything outside manual sync entry points, including the live-score ticker, the script runner, the ScriptManager "Refresh scripts" button and ExpandedGameCard "Refresh details".
- BrowserWindow security settings (`contextIsolation`, `nodeIntegration`, sandbox), CSP, and the renderer's lack of Node and SQLite access. The preload bridge file `src/preload/index.ts` is unchanged, since it derives from the policy sets.
- The "Restore defaults" `RefreshCcw` icons in widgets.
- `src/main/security/network.ts` (already supports `signal`).

## Run log

### 1. Planned (2026-11-19)
- Planner: sonnet/high (native subagent); scout: haiku (UI scout)
- plan_time: ~10m40s (planner ~9m35s + scout ~1m05s)
- plan_usage: +13% session, +2% weekly (approximate; also counts other sessions and review time)

### 2. Implementer started (2026-11-19)
- Requested: codex gpt-6.1-terra/medium, dispatch ctx_343196339a66, run run_61611baba8d6, --keep-open
- Pre-start usage: codex session 9%, weekly 62%

### 3. Implementer report (2026-11-19)
- STATUS: partial (all 10 phases done via luna subagents at medium; separate visual inspection of routes/widget sizes in light and dark not performed)
- FILES CHANGED: ~44 files (30 modified, new files for sync registry/bridge/shared, source cancel tests, useSyncState, SyncButton, browser scenario script, docs)
- CHECKS RUN: typecheck pass; npm test pass (93 files, 843 tests); renderer-browser pass; test:sync-cancel-browser pass; widget-refresh and sports-refresh browser scripts pass; local-test-data weather/sports/youtube/saved_posts/astronomy pass; build pass; git diff --check pass
- DEVIATIONS: scripts/test-widget-refresh-browser.mjs edited (coordinator-approved: assert idle refresh stays enabled during snapshot read); `buttonVariant` prop name to avoid collision
- OPEN ISSUES: visual check not run; an earlier Astronomy timezone browser matrix failure did not recur on rerun
- MODELS: launched codex gpt-6.1-terra/medium (matches requested); subagents gpt-6-luna per worker report (runtime unverified)
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=~1h23m (dispatchedAt 19:29:28 to completedAt 20:52:25Z, timezone offset unverified) usage=+44% session, +7% weekly (approximate, includes other sessions)

### 4. Review round 1 (2026-11-19)
- Reviewer: orc-phase-verifier subagent (claude sonnet, high effort); cost: stage=review harness=claude model=sonnet/high time=~4m08s usage=n/a
- Verdict: PARTIAL, no blockers; registry, data-integrity and cancel semantics verified sound. typecheck and npm test (843) rerun pass.
- Distilled findings (R1-R9): R1 addSportsLeague origin/sync throw (sports/index.ts:1416); R2 forced manual refresh joins scheduled non-forced run (sports/index.ts:1131-1146); R3 no-op assertion + missing queued-chain test (sports cancel.test.ts); R4 ntfy abort inside tx (ntfy.ts ~262); R5 weather settings gains cooldown, toast copy changed, flicker (useWeatherRefresh.ts, WeatherSettingsTab.tsx); R6 role=status span inside button + missing shrink-0 (sync-button.tsx); R7 getState without catch, stale snapshot (useSyncState.ts:34-36); R8 empty selectedSports gives invalid key [""] (useSportsWidgetData.ts); R9 sync-cancel scenario coverage thinner than planned.
- Dropped: toast.info vs toast (informational), weather count/emit change (low risk), withSportsSignal try/catch and ALS leak (low, harmless today). Flagged to user, not a fix: label-in-name mismatch for text buttons (plan-derived).

### 5. Fixes sent (2026-11-19)
- User chose: apply all (R1-R9). Sent to implementer as follow-up dispatch ctx_44d9728d73c4. Pre-send codex usage: session 55%, weekly 69%.

### 6. Fixes result (2026-11-19)
- STATUS: done. R1-R9 all fixed via 3 luna subagents (medium). No deviations or open issues.
- Checks: typecheck pass; npm test pass (93 files, 851 tests); test:sync-cancel-browser, test:renderer-browser, widget-refresh and sports-refresh browser scripts pass; git diff --check pass.
- cost: stage=fixes harness=codex model=gpt-6.1-terra/medium time=see worker-show usage=n/a (session 55% before)

### 7. Re-review and wrap-up (2026-11-19)
- Re-review (sonnet, low): VERDICT clean; R1-R8 verified, R9 (browser scenario) not run by reviewer but the implementer ran it green. typecheck and 123 focused tests pass.
- Built: sync registry, IPC channels, per-source cancel (YouTube, Weather, Astronomy, Sports, Saved Posts), useSyncState/SyncButton, all manual buttons migrated, browser scenario and docs. ~44 files changed.
- Final checks (implementer): typecheck, npm test 851 pass, renderer-browser, sync-cancel-browser, local-test-data per widget, build.
- Open issues: manual visual check (light/dark, narrow widths) not performed; label-in-name mismatch on text buttons (plan-derived).
- Cost summary: plan ~10m40s (sonnet/high, +13% session); implement codex terra/medium ~1h23m (+44% session, +7% weekly); review1 claude sonnet/high ~4m; fixes codex ~10m; review2 sonnet/low (n/a). Plan size XL.

### 8. Completed (2026-11-19)
Completion date recorded retrospectively on 2026-12-02 from the re-review and wrap-up above; recorded open issues remain unchanged.

<!-- run-log-end -->
