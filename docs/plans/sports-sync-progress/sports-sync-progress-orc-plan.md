---
name: sports-sync-progress
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: sonnet/medium
implementer: codex gpt-6.1-terra medium
dispatch: ctx_aa6cebf7a78a
created: 2026-12-03
phases: 6/7
size: L
files: 26
plan_time: 4m50s
plan_usage: +7% session, +1% weekly (approx.)
impl_time: n/a
impl_usage: +9% session, +1% weekly (approx.)
models: [codex/gpt-6.1-terra, codex/gpt-6-luna]
---
# Plan: Sports startup sync diagnosis, stale-minutes fix, and in-icon progress

## Plan (approved)

**Summary.** Phase 1 adds temporary, env-gated per-request timing to the sports request queue, which the owner reads in a dev run. Phase 2 makes the non-forced sports refresh honor `getStartupRefreshStaleMinutes`, and a partial league failure no longer forces a re-sync on every launch. Phases 3 to 6 publish `{completed,total}` per run through the existing sync-state snapshot and draw it as a ring in the shared `SyncButton`, wired only into the Sports buttons. P7 removes the trace code and writes up the findings once the owner has reported.

**Alignment.** Aligned with VISION.md ("Frugal with outside services", "Honest about its limits", local-first). No server, account, telemetry or third party, and the 2.5 s throttle is untouched. STRATEGY.md was not read for this plan.

### Overview

| id | goal | files | steps | parallel_safe | effort | size |
|---|---|---|---|---|---|---|
| P1 | Temporary env-gated request tracing | 3 | 5 | yes | medium | M |
| P2 | Honor startup stale minutes; partial failure writes cache meta | 4 | 6 | yes | medium | M |
| P3 | Publish per-run progress in the sync snapshot | 4 | 5 | yes | low | M |
| P4 | `SyncButton` ring, tooltip text, throttled announcement, progress derivation (ui) | 4 | 7 | no | medium | M |
| P5 | Wire the 4 Sports call sites and the browser harness fixture (ui) | 5 | 6 | no | medium | M |
| P6 | Browser test for the ring, plus docs and CHANGELOG | 5 | 6 | no | medium | M |
| P7 | Remove trace code and write up findings; blocked on the owner's check | 4 | 4 | no | low | M |

Size L · 7 phases · 26 files · 3 parallel_safe · longest chain P3 → P4 → P5 → P6 · risk medium (real timings unverified, the ring is aggregated across several runs, and a UI change touches a shared component).

### Verified facts that shape the design

- **The registry already tracks progress.** `SyncContext` has `setTotal` and `unitDone(committed)`, and `broadcast()` fires on each. Only the `SyncRunState` payload omits progress. Sports already calls them: leagues plus tracked teams at index.ts:992, and `refreshEnabledLeagueBadges` at ~512 for the `sports-badges:` key. Astronomy and the saved-posts ntfy sync also call them, but they stay visually unchanged because `SyncButton` only draws a ring when a call site passes `progress`.
- **The unit counts differ from the scope's "leagues × 3 dates".** The units are one per league (its 3 date fetches plus badge backfill) and one per tracked team, with `unitDone(false)` on failure. The cancel note "Stopped, N of M updated" and `cancel.test.ts` (`total: 3, completed: 1`) depend on this, so the plan keeps these units.
- **The total is unknown for a while at the start.** `setTotal` is only called at index.ts:992, after the catalog sync and `refreshEnabledLeagueBadges`. Until then the spinner remains.
- **The ring shows attempted units.** It uses the registry's `processed`, not the committed `completed`, so it doesn't stall on failed leagues.
- **Three sports share one queue.** Startup starts three concurrent runs (index.ts:1518-1522), all sharing the single `thesportsdb.com` queue with a 2.5 s gap (api.ts:29, 324-412). Each spinner therefore lasts roughly the combined request count × 2.5 s. This is a hypothesis for P1 to confirm.
- **The poll timer forces a refresh every 5 minutes.** `startPollTimer` (index.ts:208-223) calls `refreshSportInternal(sport, true, "automatic")`, which forces a full run of all three sports regardless of the stale setting.
- **Why a failed league re-syncs on every launch.** `upsertCacheMeta` is skipped when `failedLeagues.length > 0` (index.ts:1079), so the next non-forced launch finds no meta for today.
- **Existing browser tests depend on SVG order.** `scripts/test-sync-cancel-browser.mjs` addresses the X as `svg` index 1. The ring must be svg #0 and the X stays svg #1.
- **A doc already admits the stale setting is unused** (`docs/dashboard-sports-data-sources.md` lines 84-86).
- **ARCHITECTURE.md disagreement.** Line 67 says the registry has "progress", but it isn't in the broadcast payload. Line 187 gains a sentence once it is.

### Design decisions

1. **Trace is env-gated and temporary.** `PERSONAL_NEWS_SPORTS_TRACE=1`, a no-op by default. Single-line JSON prefixed `[SportsTrace]`. P7 removes it.
2. **Tracing hooks in at the request level** (the `scheduleSportsRequest` slot and the `fetchText` attempt loop), with no phase markers in `index.ts`, so P1's files stay disjoint from P2 and P3.
3. **Stale rule.** `doRefreshSport` skips a non-forced refresh only when today's meta exists and `now - fetchedAt < getStartupRefreshStaleMinutes() * 60`. Forced refreshes always run. The rule applies to every non-forced call, not only startup.
4. **Partial league failure.** When at least one league succeeded, the cache meta is written even if others failed. Failed leagues keep their cached rows and the warning toast still reports them, and they are retried after the stale window or on the next poll. If all leagues fail, the run still throws and writes no meta. A tracked-team failure still throws before the meta write. Trade-off: the "Updated" label can read slightly newer than a failed league's data.
5. **Published progress.** `SyncRunState` gains optional `progress?: SyncProgress` from `{completed: processed, total}`. It is absent until `setTotal`, preserved on `stopping`, and deep-copied in `getSnapshot`. It rides the existing `sync:stateChanged` / `sync:getState`; no new IPC channel.
6. **Renderer aggregation.** `deriveSyncProgress(runs, keys)` returns null unless at least one matching run exists and every matching run has `progress.total > 0`. Otherwise it returns the summed `{completed,total}`. Any matching run without a known total keeps the whole button on the spinner. The widget ring can move backwards when a finished run leaves the registry; this is accepted and documented in a comment.
7. **Which buttons get progress.** `SportsWidget.tsx:174`, `routes/Sports.tsx:375`, and both Sports settings buttons (`SportsSettingsTab.tsx:624` scores, `:632` badges). Weather, Astronomy, YouTube, Saved Posts, Settings and `StaleWarning` are unchanged.
8. **Announcement throttling.** The `role="status"` text is "Syncing" until the total is known, then "Syncing, N of M" only when `floor(completed/total*4)` changes (quartile buckets). It is a pure function `progressAnnouncement`. The tooltip shows the exact count.
9. **No ADR candidates.**

### UI spec (SyncButton progress ring)

- **Source.** `docs/DESIGN.md` and `docs/widget-design-guidelines.md` "Manual sync button". Desktop Electron. Tailwind v4 tokens in `src/renderer/src/assets/main.css`. No new dependency.
- **Tokens and theme.** The track uses `stroke-current` at `opacity-25`, following the button's `text-muted-foreground`. The arc uses `stroke-primary` (a proposal; the alternative is `text-foreground` if `primary` is low-contrast in a theme). The focus ring (`focus-visible:ring-ring`) is unchanged. No hard-coded colors. Verify in light, dark and a custom theme, with the arc at 3:1 against the hover `bg-accent`.
- **Components.** A small non-exported `SyncProgressRing` inside `components/ui/sync-button.tsx`, an inline SVG (24-unit viewBox like lucide, `r=10`, stroke 2, rotated -90°, round caps, `stroke-dashoffset` transition 300 ms with `motion-reduce:transition-none`, `aria-hidden`). It sits in the same `relative inline-flex h-4 w-4` span as `LoaderCircle`, so button size is stable. New prop: `progress?: SyncProgress | null`. Icons come from lucide-react, and the tooltip is the shared `components/ui/tooltip.tsx`.
- **Layout and sizes.** Icon mode stays `h-6 w-6` ghost with a 16 px glyph. `variant="button"` call sites get the ring in the same slot, with the label unchanged. No layout shift.
- **States.** Idle: `RefreshCw`, unchanged. Syncing with unknown total: the `LoaderCircle` spinner, unchanged. Syncing with known total: the ring at `completed/total`, clamped 0..1. Stopping: the existing spinner at `opacity-60`, `cursor-wait`; the ring is not shown. Hover/focus: the ring gets the same opacity-swap classes as the spinner, and the X (svg #1) fades in. Reduced motion: spin and fill transition are suppressed; the ring is static.
- **Interaction.** Unchanged: keyboard activation, the visible focus ring, tooltip on hover and focus, click-to-stop, and clicks ignored while stopping.
- **Accessibility.** `aria-label` stays "Stop sync" / "Stopping sync". The sr-only polite `role="status"` span carries the quantized announcement. Progress is also visible as text in the tooltip, never by color or motion alone.
- **Content.** The tooltip's first line is "Stop sync". When progress is known, a second line "Syncing 3 of 8" in `text-muted-foreground`. Unknown total: tooltip exactly as today.
- **Avoid.** Side stripes, gradients, glow, a second spinner, and a numeric overlay in the 16 px glyph.

### Phases

**P1. Temporary request tracing** · depends_on: none · parallel_safe: yes · effort: medium · ui: no
- **Files:** `src/main/sources/sports/trace.ts` (create), `src/main/sources/sports/api.ts` (modify), `src/main/sources/sports/__tests__/trace.test.ts` (create)
- **Ripple tests:** `api.resilience.test.ts`, `api.cancel.test.ts` (tracing is a no-op without the env var)
- **Steps:**
  1. Create `trace.ts` with `isTraceEnabled()`, `trace(event)` (prints `[SportsTrace] {json}` with `t` in ms since the first event), `redactUrl(url)` (keeps pathname, redacts the TheSportsDB key segment, keeps the query string), a counter and a `summary()` helper.
  2. In `scheduleSportsRequest` (api.ts:324), record enqueue time, queue wait behind other callers, throttle wait (including 429 cooldown) and `task()` duration. Log `{kind:"slot", id, host, path, queueMs, throttleMs, taskMs, queueDepth, status}`. The aborted path logs `outcome:"abort"`.
  3. In the `fetchText` attempt loop (api.ts:432-505), log per attempt `{kind:"attempt", id, attempt, outcome: "ok"|"http-<n>"|"timeout"|"abort"|"error", status, retryAfterHeader, retryDelayMs, bytes}`.
  4. Emit `{kind:"summary"}` (request count, sums of queueMs/throttleMs/taskMs, counts of 429s, timeouts, retries) when a host queue drains.
  5. Unit-test `redactUrl`, the disabled path, and the summary arithmetic.
- **Acceptance:** env var unset gives identical behavior and silence. With it set, one startup prints per-request lines and summaries per host. The free key string `123` never appears in the logs.
- **Checks:** `npm test -- sports/__tests__/trace`, `npm test -- sports/__tests__/api`, `npm run typecheck`
- **docs:** none (temporary)

**P2. Honor `startupRefreshStaleMinutes`; partial failure writes cache meta** · depends_on: none · parallel_safe: yes · effort: medium · ui: no
- **Files:** `src/main/sources/sports/cache.ts`, `src/main/sources/sports/index.ts`, `src/main/sources/sports/__tests__/startup-stale.test.ts` (create), `docs/dashboard-sports-data-sources.md`
- **Ripple tests:** `feature-gating.test.ts`, `refresh.team-identity.test.ts`, `cancel.test.ts`, `src/main/__tests__/dev-test-data-polling.test.ts`
- **Steps:**
  1. In `cache.ts`, add a pure exported `isCacheFresh(meta, nowMs, staleMinutes)`. `fetchedAt` is in seconds.
  2. Replace the check at index.ts:978 with `!force && isCacheFresh(getCacheMeta(db, sport, fetchDate), Date.now(), getStartupRefreshStaleMinutes())`.
  3. At index.ts:1079, write `upsertCacheMeta` whenever `successfulLeagues > 0`, with a short comment saying why a partial failure still records the attempt.
  4. Leave the forced path, the poll timer and tracked-team error behavior alone.
  5. Tests in `startup-stale.test.ts` (in-memory sqlite pattern of `cancel.test.ts`, mocked fetchers): (a) meta newer than the window: no fetches; (b) older than the window: fetches; (c) one league failed and one succeeded: no re-sync inside the window, a re-sync after it; (d) all leagues failed: no meta, the next non-forced call refetches; (e) `force:true` ignores freshness; (f) a new local date ignores yesterday's meta. Plus `isCacheFresh` boundary tests.
  6. Update "Startup refresh" in `docs/dashboard-sports-data-sources.md` (~lines 75-86).
- **Acceptance:** a restart inside the window with no failed leagues makes no network calls. A failed league is retried after the window instead of on every launch. Both are documented.
- **Checks:** `npm test -- sports/__tests__/startup-stale`, `npm test -- sports`, `npm test -- dev-test-data-polling`, `npm run typecheck`
- **docs:** `docs/dashboard-sports-data-sources.md` "Startup refresh"; CHANGELOG in P6

**P3. Publish per-run progress in the sync snapshot** · depends_on: none · parallel_safe: yes · effort: low · ui: no
- **Files:** `src/shared/sync.ts`, `src/main/sync/registry.ts`, `src/main/sync/__tests__/registry.test.ts`, `docs/architecture/ipc.md`
- **Ripple tests:** `useSyncState.test.ts`, `dev-test-data-polling.test.ts`, `src/shared/__tests__/sync.test.ts`, `sports/__tests__/cancel.test.ts`
- **Steps:**
  1. Add `progress?: SyncProgress` to `SyncRunState`, with a comment saying `completed` counts attempted units.
  2. In the registry's `setTotal` and `unitDone`, set `entry.state = {...entry.state, progress: {completed: entry.processed, total: entry.total ?? 0}}` before `broadcast()`.
  3. In `getSnapshot`, copy `progress` as well.
  4. Confirm `cancel()` keeps `progress`.
  5. Tests: no `progress` before `setTotal`; present after; `unitDone(false)` advances the snapshot's `completed` while the final outcome's committed `completed` is unchanged; the snapshot is a copy; `stopping` keeps `progress`. Add a note to `docs/architecture/ipc.md` near the `sync:stateChanged` row (~line 96).
- **Acceptance:** `SyncStateSnapshot.runs[].progress` appears once a total is set, and outcome progress is unchanged.
- **Checks:** `npm test -- registry`, `npm test -- sync`, `npm test -- cancel`, `npm run typecheck`
- **docs:** `docs/architecture/ipc.md`

**P4. SyncButton ring, tooltip, announcement, progress derivation** · depends_on: P3 · parallel_safe: no · effort: medium · ui: yes
- **Files:** `src/renderer/src/hooks/useSyncState.ts`, `src/renderer/src/hooks/useSyncState.test.ts`, `src/renderer/src/components/ui/sync-button.tsx`, `src/renderer/src/components/__tests__/SyncButton.test.tsx`
- **Ripple tests:** `SyncButton.test.tsx` asserts the child tree shape and `motion-reduce:animate-none` for the no-progress case, and both must stay true. Also run `scripts/test-sync-cancel-browser.mjs` (svg index 1 is the X).
- **Steps:**
  1. In `useSyncState.ts`, add and export `deriveSyncProgress(runs, keys)` per decision 6. `useSyncState` and `useSyncButton` return `progress`, which is null while `status !== "syncing"`.
  2. In `sync-button.tsx`, add the `progress` prop. `stateLabels` takes progress and adds a `secondary` "Syncing N of M".
  3. Add and export the pure `progressAnnouncement(progress)` for the quartile rule.
  4. Render `SyncProgressRing` only when `status === "syncing"` and progress is known with `total>0`. Otherwise render `LoaderCircle` as before. The ring is svg #0 and the X stays svg #1. Apply the hover/focus opacity-swap classes to the ring.
  5. Tooltip: when `secondary` exists, add a second line in `text-muted-foreground`. Idle and no-progress tooltips are unchanged.
  6. Keep `aria-label`, `aria-disabled`, and the stopping behavior.
  7. Tests: `deriveSyncProgress` (no runs, unknown total, aggregated sum, one unknown run means null, total change); `progressAnnouncement` (quartile boundaries); markup with `progress` contains the ring, `motion-reduce:transition-none`, the "Syncing 3 of 8" tooltip and `aria-label="Stop sync"`; markup without `progress` is identical to today's.
- **Acceptance (UI):** the ring fill matches the fraction; unknown total shows the spinner; the X still appears on hover and focus; announcements change at most once per quartile; the button box size is identical in all states.
- **Checks:** `npm test -- SyncButton`, `npm test -- useSyncState`, `npm run typecheck`, `npm run test:sync-cancel-browser`
- **docs:** none here (see P6)

**P5. Wire Sports call sites and harness fixture** · depends_on: P4 · parallel_safe: no · effort: medium · ui: yes
- **Files:** `src/renderer/src/modules/sports/useSportsWidgetData.ts`, `src/renderer/src/modules/sports/SportsWidget.tsx`, `src/renderer/src/routes/Sports.tsx`, `src/renderer/src/modules/sports/SportsSettingsTab.tsx`, `scripts/renderer-browser-api.mjs`
- **Ripple tests:** `scripts/test-sports-refresh-browser.mjs`, `test-widget-refresh-browser.mjs`, `test-sync-cancel-browser.mjs`
- **Steps:**
  1. `useSportsWidgetData.ts` returns `progress` from `useSyncButton` (~line 277) as `syncProgress`, and `SportsWidget.tsx` passes it to `SyncButton` (line 174).
  2. `routes/Sports.tsx:375` passes `syncButton.progress`.
  3. `SportsSettingsTab.tsx:624` passes `scoresSync.progress`, and `:632` passes `badgesSync.progress`.
  4. Do not touch any non-Sports call site. Verify the claim: the 4 above are the only Sports ones among the 11.
  5. In `renderer-browser-api.mjs`, extend the `holdSync` scenario with an optional `syncProgress: {completed,total}`. Held runs created in `invoke` (~line 241) carry `progress`. Add a helper `window.__rendererBrowserSetSyncProgress(key, completed, total)` that re-emits `sync:stateChanged`.
  6. Preview with `npm run dev:renderer-browser` at `http://127.0.0.1:4175/`, setting `sessionStorage.__rendererBrowserScenario` to `{"holdSync":true,"syncProgress":{"completed":3,"total":8}}`.
- **Acceptance (UI):** the Sports widget, route and both settings buttons show the ring with "Syncing 3 of 8" in the tooltip when progress exists, and the spinner otherwise. Weather, YouTube, Astronomy and Saved Posts stay spinners. The `variant="button"` ring sits in the glyph slot with no size change.
- **UI check:** the preview above at a wide and a narrow widget, light and dark. Hover and keyboard focus show the X. Screenshot if a tool is available.
- **Checks:** `npm run typecheck`, `npm run test:renderer-browser`, `npm run test:sync-cancel-browser`
- **docs:** none here (see P6)

**P6. Browser test for the ring, plus docs and CHANGELOG** · depends_on: P5 (docs also cover P2, P3) · parallel_safe: no · effort: medium · ui: yes
- **Files:** `scripts/test-sync-progress-browser.mjs` (create), `package.json`, `docs/widget-design-guidelines.md`, `docs/ARCHITECTURE.md`, `CHANGELOG.md`
- **Steps:**
  1. Create `test-sync-progress-browser.mjs` modeled on `test-sync-cancel-browser.mjs`, with the `holdSync` scenario plus progress. Assert: the Sports `button[aria-label="Stop sync"]` has a ring `circle` whose `stroke-dashoffset` matches 3 of 8; the tooltip contains "Stop sync" and "Syncing 3 of 8"; the sr-only status text changes only across quartiles; the X still appears on hover and focus; a YouTube sync has no ring; under `emulateMedia({reducedMotion:"reduce"})` the spinner has no animation and the ring has no transition; the button's bounding box is identical idle vs syncing.
  2. Add `"test:sync-progress-browser"` to `package.json` next to `test:sync-cancel-browser`.
  3. `docs/widget-design-guidelines.md` "Manual sync button" (~line 213): describe the ring once the total is known, the spinner before it, the tooltip's secondary "Syncing N of M", the quartile-throttled polite announcement, that other sources keep the spinner, and the reduced-motion handling.
  4. `docs/ARCHITECTURE.md` ~line 187: note that the registry publishes `progress` in `SyncRunState`, and fix the line 67 mention.
  5. `CHANGELOG.md`, under `## [Unreleased]`: Fixed (startup refresh honors the stale-minutes setting; a failed league no longer forces a full re-sync every launch). Added (Sports sync button shows progress "Syncing 3 of 8").
  6. `docs/DESIGN.md` needs no change.
- **Acceptance:** the new browser test passes in headless Chromium and the guideline text matches behavior.
- **Checks:** `npm run test:sync-progress-browser`, `npm run test:sync-cancel-browser`, `npm run test:renderer-browser`

**P7. Remove tracing and write up the findings** · depends_on: P1 and the owner's Manual check 1 (blocked until the owner supplies trace output) · parallel_safe: no · effort: low · ui: no
- **Files:** `src/main/sources/sports/trace.ts` (delete), `src/main/sources/sports/__tests__/trace.test.ts` (delete), `src/main/sources/sports/api.ts` (modify), `docs/reports/<yyyy-mm-dd>-sports-startup-sync-timing-report.md` (create)
- **Steps:**
  1. Remove all `trace` imports and calls from `api.ts`, and delete `trace.ts` and its test.
  2. Write the report from the owner's output: request counts by host, total queue and throttle wait, request time, 429 and timeout counts, retries, elapsed time from first to last request, and a conclusion separating slow-by-design (one 2.5 s host queue shared by three sports) from any anomaly. One table per sport.
  3. Note any follow-up the numbers suggest (e.g. the 5-minute forced poll). Do not change the throttle.
  4. Re-run the sports tests.
- **Acceptance:** `rg SportsTrace src` is empty and the report exists with real numbers. Without the owner's logs, the phase does not run.
- **Checks:** `npm test -- sports`, `npm run typecheck`

### Whether the order depends on timings
P2, P3 and P4–P6 don't depend on the owner's findings, so P1–P3 can be implemented before timings are collected. Only P7 waits on the owner. If timings show slow-by-design work, the progress ring is what the scope wants. If they show an anomaly (repeated 429s or timeouts), that is a follow-up, since the throttle is fenced.

### Acceptance criteria (overall)
- A per-request breakdown for one real startup exists in the findings report (P7).
- A restart inside the stale window with no failed leagues doesn't re-sync. A failed league no longer forces a re-sync on every launch (decision 4, documented).
- During a Sports sync the symbol shows a ring once the total is known, with "Syncing N of M" in the tooltip. An unknown total keeps the spinner. Hover and focus still show the X, and reduced-motion and screen-reader behavior still work.
- Other sources' buttons are unchanged. Registry, `SyncButton`, `useSyncState` and sports tests are updated or added. Docs are updated in the same change.

### Checks (overall)
- `npm run typecheck` passes for both projects.
- `npm test` passes the full Vitest suite.
- `npm run test:renderer-browser`, `npm run test:sync-cancel-browser` and `npm run test:sync-progress-browser` pass.
- `npm run test:local-test-data -- --widget sports` runs the sports regression in the isolated Electron harness. It disables startup polling, so it does not exercise the stale rule.
- The stale rule and the ring are verified against fixtures and mocks only, not against the real thesportsdb.com.

### Manual checks (owner)
1. **Collect timings (needs P1 in this worktree).** Enable Sports with a few leagues in the Development profile, with dev test data off (it suppresses automatic refresh). Stop any other instance, since dev and start share a lock. In PowerShell from the repo, run `$env:PERSONAL_NEWS_SPORTS_TRACE = "1"; npm run dev *>&1 | Tee-Object -FilePath $env:TEMP\sports-trace.log`. Let it run until the button stops spinning, then wait about 6 minutes to capture the first forced poll. Quit, then run `Select-String -Path $env:TEMP\sports-trace.log -Pattern '\[SportsTrace\]'` and paste the `summary` lines, plus any `http-429` and `timeout` lines, for P7.
2. **Stale rule.** Quit and relaunch within 10 minutes (the default stale setting) after a clean run. Expect no `[SportsTrace]` request lines at startup and no sync spinner on the Sports buttons. Then force a failure (disconnect the network for one league run) and relaunch within the window. Expect no full re-sync.
3. **Ring in the real app.** Run `npm run dev` normally. At startup, the Sports widget should show the spinner while the total is unknown, then the ring and "Syncing N of M" in the tooltip. Hover or Tab to see the X. Check light and dark themes and Windows "reduce animations".

### Risks and open questions
- **Open, not blocking:** the 5-minute forced poll (index.ts:208-223) forces a full refresh of all three sports regardless of the stale setting. It probably contributes to the long spin after startup. The scope doesn't cover it, so the P7 report should say whether the timings show it matters.
- Unit granularity (per league and tracked team) deliberately deviates from "leagues × 3 dates" so stop notes and `cancel.test.ts` stay truthful. Counting each date fetch would need a second counter.
- Real timings, and whether 429s or timeouts occur, are unknown until the owner's check.
- The aggregated widget ring can move backwards when one of several sports finishes. This is accepted.
- The ring's `primary` stroke needs a contrast check in custom themes. The fallback is `text-foreground`.
- ARCHITECTURE.md was only partially read (lines 12, 50, 67, 164-187). Other sections weren't checked against the code.

### ADR candidates
None.

### Out of scope / do not touch
The 2.5 s per-host throttle; the 5-minute forced poll and its interval setting; hiding the spinner for automatic syncs; progress for other sources; new settings, servers, telemetry or renderer isolation changes; the production database; committing anything.

## Run log

### 1. Planned (2026-12-03)
- Planner: Claude sonnet, effort medium (native Plan subagent)
- plan_time: 4m50s (planner 4m17s, UI scout 33s)
- plan_usage: +7% session, +1% weekly (approximate; also counts other sessions and review time)
- Scouts: haiku Explore (UI digest)

### 2. Implementer started (2026-12-03)
- Harness: codex, requested gpt-6.1-terra / medium (configured default, confirmed on card)
- Dispatch: ctx_aa6cebf7a78a (run_965effb1b7e2), kept open
- Scope: P1 to P6 only; P7 is blocked on the owner's trace output
- Pre-start usage: codex session 13%, weekly 3%

### 3. Implementer report (2026-12-03)
- STATUS: done (P1 to P6; P7 not run by scope override)
- PHASES: luna subagents per phase, medium (P3 low); P1, P4 one correction round each; P5 combined review fixes
- FILES CHANGED: 27 files (sports trace/cache/index/api, sync registry + shared type, SyncButton/useSyncState, 4 Sports call sites, browser fixture + new test script, package.json, 5 docs, CHANGELOG)
- CHECKS RUN: full npm test 887 pass (before last review fixes); typecheck, lint:check pass; renderer-browser, sync-cancel, sync-progress browser tests pass; test:local-test-data --widget sports pass; after final fixes only SyncButton focused tests, typecheck, lint
- DEVIATIONS: extra api.trace.test.ts; dev-test-data-polling assertion updated for partial-success meta; P3 subagent read VISION/STRATEGY; P5 lint autofix caused some formatting churn in the diff
- OPEN ISSUES: P7 pending owner trace output; manual checks 1-3 pending; wide/narrow light/dark preview and custom-theme arc contrast unverified
- MODELS: requested terra medium / luna medium (P3 low); runtime values unverified by the worker
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=n/a usage=+9% session, +1% weekly (approx.)

### 4. Review round 1 (2026-12-03)
- Reviewer: claude sonnet (orc-phase-verifier subagent), effort medium. Verdict: fixes-needed (all P1-P6 criteria met in code; typecheck and 93 focused tests pass; browser/Electron runs not run by reviewer).
- F1 major `src/main/sources/sports/index.ts:1106`: meta write requires `successfulLeagues > 0`; a sport with zero enabled leagues (tracked teams only) never writes meta, so it refetches every non-forced call. Fix: write when `enabledLeagues.length === 0 || successfulLeagues > 0`, add test.
- F2 major, whole change: unrelated formatter churn (registry.ts about 90%, cache.ts about 130 of 165 lines, index.ts, api.ts, sync.ts, useSyncState.ts, SportsSettingsTab, useSportsWidgetData, Sports.tsx, renderer-browser-api.mjs, dev-test-data-polling.test.ts, sync-button.tsx). Fix: restore original formatting, keep only functional edits.
- F3 minor `sync-button.tsx` `progressAnnouncement`: a total change within the same bucket keeps stale text. Fix: treat changed total as new announcement, add test.
- F4 minor CHANGELOG Fixed line is hard to read; reword.
- Dropped: untested zero-total case (nit, behavior correct).
- cost: stage=review harness=claude model=sonnet/medium time=1m22s usage=n/a

### 5. Fixes sent (2026-12-03)
- User chose: apply all (F1 to F4). Sent to the implementer as follow-up dispatch ctx_8a657db45f43. Codex usage before send: session 23%, weekly 4%.

### 6. Fixes result and wrap-up (2026-12-03)
- Fixes: F1 to F4 all applied by luna_fix_1 (plus one follow-up to finish F2 formatting cleanup). Focused tests, typecheck, lint:check (warnings only), sync-progress and sync-cancel browser tests and `test:local-test-data -- --widget sports` pass. No second review round was run.
- Built: P1 to P6 (request tracing, stale-minutes rule, partial-failure cache meta, published sync progress, SyncButton ring, Sports wiring, browser test, docs, CHANGELOG). About 22 modified plus 5 new files.
- Open: P7 (remove trace code, write the timing report) pending the owner's trace output; manual checks 1 to 3 pending; custom-theme arc contrast unverified. api.ts holds the temporary trace code until P7.
- Models: terra medium orchestrator, gpt-6-luna medium subagents (P3 low); runtime values unverified by the worker.
- cost: stage=fixes harness=codex model=gpt-6.1-terra/medium time=n/a usage=+1% session (approx.)
- Cost summary: plan 4m50s, +7% session (claude sonnet); implement time n/a, +9% session (codex); review 1m22s (claude sonnet, usage n/a); fixes time n/a. Size L.

<!-- run-log-end -->
