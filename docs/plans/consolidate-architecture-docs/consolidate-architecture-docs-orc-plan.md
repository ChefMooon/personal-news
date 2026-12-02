---
name: consolidate-architecture-docs
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: sonnet/high (planned inline by the dispatched worker, no subagent)
implementer: claude sonnet medium
dispatch: ctx_e46e99f72890
created: 2026-11-30
phases: 6/6
size: L
files: 12
plan_time: n/a
plan_usage: n/a
---

# Plan: consolidate-architecture-docs

## Plan (approved)

### Summary
Replace the 7-file `docs/architecture/` set (2,695 lines) with one `docs/ARCHITECTURE.md` (about 250 lines) plus four linked topic docs that stay in `docs/architecture/` (`ipc.md`, `data-model.md`, `frontend.md`, `ntfy-module.md`). `overview.md` and `data-sources.md` are folded into `ARCHITECTURE.md` and deleted, and `prototype-brief.md` is archived to `docs/archive/`. Every retained claim is re-verified against the code, because the grounding pass found heavy drift. Docs only; no source, test, or config changes.

**Alignment:** aligned with VISION.md ("Honest about its limits", and the process boundaries the doc must state); not a current STRATEGY bet (advisory only).

### Grounding facts found (these drive the plan)
- `ipc.md` documents 48 channels (rev 3, 2026-03-24). `src/shared/ipc-types.ts` `IPC` has about 149 constants. Weather, astronomy, sports, sync, window, updates, shell, dialog and dev-test-data channels are undocumented.
- The renderer gate is `src/main/security/ipc-policy.ts`: `MAIN_TO_RENDERER_CHANNELS`, a prefix allowlist for renderer-to-main channels, and a harness-only channel. `guardedIpcMain` in `src/main/ipc/index.ts` rejects untrusted senders. Two sync channels exist (`SETTINGS_GET_THEME_SYNC`, `SETTINGS_GET_SIDEBAR_CONFIG_SYNC`) and the preload uses `ipcRenderer.sendSync` for them. `overview.md` still says "single `window.api` with invoke/on/off" and says nothing of this gate.
- `overview.md` lists 4 renderer routes and 2 modules in the component map. Reality: 6 registered main modules (`youtube, reddit, scripts, weather, astronomy, sports`, `src/main/index.ts:774-779`), 8 routes in `App.tsx`, and extra main dirs (`features/`, `onboarding/`, `security/`, `sync/`, `updates/`, `dev-test-data/`, `harness-mode.ts`). `frontend.md`'s route table lacks `/sports` and `/astronomy/details`.
- Migrations: 12 files (`001`..`012`). `database.ts` tracks `meta.schema_version` and a JS file map; `overview.md` says "baseline `001_initial.sql` only". There are also `onboarding-baseline.ts`, `database-profile.ts` and `schema.ts`.
- `ntfy-module.md` file table omits `reddit/ntfy-message.mjs` (the shared parser) and `reddit/dedupe.ts`, and the `ingested_links` table (migration 009) must be checked. `docs/ntfy-ingestion.md` (46 lines) is the one-off testing guide and stays as is.
- `docs/data-sources.md` (418 lines, top level) is a separate spec. It is out of scope, but `ARCHITECTURE.md` links to it and does not duplicate it.
- `DataSourceModule` has an optional `start()`; `initializeAll` initializes all, then starts all (`registry.ts`). `overview.md` omits `start`.
- BrowserWindow `sandbox: false`, `contextIsolation: true`, `nodeIntegration: false` (`src/main/index.ts:628-630`). The doc must state the sandbox is disabled (VISION "honest about limits", `docs/SECURITY.md`).
- No `docs/decisions/` and no `docs/DESIGN.md`, so no ADR phase. `CHANGELOG.md` exists, but a docs-only change needs no entry (decision below).

### Design decisions
1. **Topic docs stay in `docs/architecture/`** (`ipc.md`, `data-model.md`, `frontend.md`, `ntfy-module.md`). This avoids moving files and breaking links in `docs/widget-settings-spec.md` and the historical plans. Only `overview.md` and `data-sources.md` are removed.
2. **`data-sources.md` folds into `ARCHITECTURE.md`**: the module table and provider endpoints become a compact "Sources" section. The detail already lives in `docs/data-sources.md` and `docs/dashboard-sports-data-sources.md`, which are linked.
3. **`ntfy-module.md` stays a topic doc** (a real subsystem with its own flow), trimmed and corrected. The `ARCHITECTURE.md` ntfy section is a 6-line summary plus link. The testing guide `docs/ntfy-ingestion.md` is linked, not merged.
4. **`ipc.md` stops being a per-channel catalog.** Hand-listing about 149 channels will drift again. Rewrite it as: conventions, the trust model (preload, `ipc-policy.ts` allowlists, `guardedIpcMain` sender check, sync channels, harness-only channel), channel groups by prefix with an owning-file column and representative payloads, and "`src/shared/ipc-types.ts` (`IPC` const) is the source of truth for names and types". Target about 250-300 lines. Keep detailed payload tables only for channels whose shape the code confirms. (Open question 1 covers the alternative.)
5. **`data-model.md`**: drop the "Migration 001" SQL dump (duplicates `001_initial.sql`). Rewrite migration strategy to match `database.ts`. Cover every table from migrations 001-012 (weather, sports, sports team cache, astronomy cache, `ingested_links`, YouTube lifecycle columns, saved-post subreddit/tags and metadata status). Verify column lists against the SQL files, not the old doc.
6. **`prototype-brief.md` is archived with `git mv` to `docs/archive/prototype-brief.md`.** Its status banner stays, its relative links are fixed to the new location, and its "Current maintained docs" line points to `../ARCHITECTURE.md`.
7. **No CHANGELOG entry** (not user-visible). No references to private notes or wikilinks anywhere in the written docs (owner rule). The implementer must not edit `docs/data-sources.md`.
8. **Do not touch `docs/PRD.md`, `docs/TODO.md` or any reference to them** (another worker owns that). If a doc being rewritten links to them, leave the link untouched and report it.
9. Verification method: for each claim, cite the code file (path only, no line numbers except where stable) and confirm it with Grep or Read. Remove any claim that cannot be verified. Record removed or corrected claims in the final report.

### Overview
| Phase | Goal | Files | parallel_safe | Effort | Size |
|---|---|---|---|---|---|
| P1 | Rewrite `ipc.md` | 1 | yes | medium | M |
| P2 | Verify/rewrite `data-model.md` | 1 | yes | medium | M |
| P3 | Verify/update `frontend.md` | 1 | yes | medium | M |
| P4 | Verify/trim `ntfy-module.md` | 1 | yes | medium | S |
| P5 | Write `ARCHITECTURE.md`; delete `overview.md`, `data-sources.md` | 3 | no | medium | M |
| P6 | Archive prototype brief; fix links repo-wide | about 8 | no | low | M |

Size L · 6 phases · 12 files · 4 parallel_safe · longest chain P1 → P5 → P6 · risk low (docs only; main risk is stale claims slipping through).

### Phases

**P1: ipc.md.** depends_on: none. Owns `docs/architecture/ipc.md`.
Steps:
1. Read `src/shared/ipc-types.ts` (`IPC` const), `src/main/security/ipc-policy.ts`, `src/preload/index.ts`, and `src/main/ipc/index.ts` (`guardedIpcMain`, `isTrustedIpcSender`, handler registration).
2. Rewrite per decision 4. Include: the preload surface as it actually is (invoke/on/off plus the sync bootstrap calls, confirmed in preload), the `MAIN_TO_RENDERER_CHANNELS` list, the renderer-to-main prefix allowlist, harness-only `updates:simulateStatus`, and `sync:` cancel/state channels.
3. Group tables by prefix (`window, updates, settings, themes, youtube, reddit, scripts, weather, astronomy, sports, sync, shell, dialog, devTestData, app`), each with the owning handler location.
4. Remove the stale "Last Updated rev 3" header and set a "Last verified" date.
Acceptance: every prefix in `ipc-policy.ts` appears; a spot check of 10 listed channel names against `IPC` finds all present; the doc never claims a channel absent from `IPC`; no claim of a "single `window.api`" gap. Checks: `grep -c` each documented channel name in `ipc-types.ts`; `npx prettier --check docs/architecture/ipc.md`.
docs: none (this is the doc).

**P2: data-model.md.** depends_on: none. Owns `docs/architecture/data-model.md`.
Steps: read `src/main/db/database.ts`, `schema.ts`, `onboarding-baseline.ts`, `database-profile.ts`, and `migrations/001`..`012`. Rewrite per decision 5. Keep the ER section but correct it. Update any mention of settings keys by checking `settings/store.ts` defaults.
Acceptance: every `CREATE TABLE` in the 12 migration files has a section; each documented column exists in SQL; schema-version mechanism matches `database.ts`; no pasted SQL dump of 001.
Checks: `grep -n "CREATE TABLE" src/main/db/migrations/*.sql` compared with the doc's table list; prettier check.

**P3: frontend.md.** depends_on: none. Owns `docs/architecture/frontend.md`.
Steps: read `App.tsx`, `modules/registry.ts`, `routes/`, `providers/`, `contexts/`, `hooks/`, `components/` listing, `src/shared/dashboard-grid.ts`, `Dashboard.tsx`. Update the route table (8 routes, including the feature-gated ones, confirmed in `App.tsx`), the component tree, state/contexts, the widget-instance/layout/RGL sections, and the folder structure. Fix the duplicate "5.3" heading numbering. Keep the existing correct RGL/breakpoint content only after confirming it against `dashboard-grid.ts`.
Acceptance: route table matches `App.tsx`; every named hook/context/component exists (`Glob` check); versions of React/Router/RGL, if mentioned, match `package.json` (or are removed in favor of "see package.json").
Checks: Glob each named file; prettier check.

**P4: ntfy-module.md.** depends_on: none. Owns `docs/architecture/ntfy-module.md`.
Steps: read `reddit/ntfy.ts`, `ntfy-message.mjs`, `dedupe.ts`, `validation.ts`, `metadata.ts`, `reddit/index.ts`, `sources/link-sources.ts`, `saved-post-persistence.ts`, `generic-link-metadata.ts`, `x-*.ts`, `bluesky.ts`, plus the `ingested_links` migration and the `ntfy` settings keys. Correct the file table (add parser and dedupe), polling triggers, cursor semantics, and source detection. Trim to about 150-180 lines. Link `../ntfy-ingestion.md` for manual testing.
Acceptance: every listed file exists; settings keys exist in code; cursor and failure behavior matches `ntfy.ts`; the doc and the `ARCHITECTURE.md` summary agree.
Checks: Glob and Grep each named symbol; prettier check.

**P5: ARCHITECTURE.md.** depends_on: P1-P4 (link targets and agreed facts). Owns create `docs/ARCHITECTURE.md`; delete `docs/architecture/overview.md` and `docs/architecture/data-sources.md` (`git rm`).
Target about 250 lines (hard range 220-280). Sections and line budgets:
1. Purpose and constraints (about 15): one-paragraph summary, plus the vision constraints that shape the design (local-first, user-chosen sources, contained untrusted content), referencing `VISION.md`.
2. Process model and boundaries (about 35): diagram (renderer / preload / main), the rules: renderer has no Node, SQLite or filesystem access; all calls go through typed IPC; main owns DB, sources, scheduler, notifications, tray, updates. BrowserWindow settings, stating `sandbox: false` and why it is documented as a known limit (`docs/SECURITY.md`). The IPC trust model in 5 lines, linking `architecture/ipc.md`.
3. Repository map (about 35): `src/main` subdirs (`db, ipc, security, settings, sources, sync, features, onboarding, notifications, updates, dev-test-data`), `src/preload`, `src/shared`, `src/renderer/src` (`routes, modules, providers, contexts, hooks, components`), verified by `ls`.
4. Startup and lifecycle (about 25): the real order from `src/main/index.ts` (DB open and migrate, settings, `registerModule` x6, `initializeAll`, `start`, window, tray, updates). Read the file; do not copy the old list.
5. Source modules (about 55): the module contract (`id, displayName, initialize, start?, shutdown`); the six-module table; providers per module (endpoints from the old `data-sources.md`, re-verified in `src/main/sources/*` for URLs); how a new source plugs in (main module plus renderer `modules/<id>/` registry entry); bounded-request helper (`security/network.ts`, confirm); link to `docs/data-sources.md` and `docs/dashboard-sports-data-sources.md`.
6. Key data flows (about 35): YouTube poll, ntfy ingest (link to `ntfy-module.md`), script run, renderer hydration and push events, each as 4-6 verified lines.
7. Storage and profiles (about 25): production, development, harness paths, `PERSONAL_NEWS_DB_PATH` rule, secrets via `safeStorage` (confirm in `settings/store.ts`), link to `scripts/PLAYWRIGHT-HARNESS.md`.
8. Security summary and known limits (about 15): inert remote content, key never returned to the renderer, unsandboxed scripts, unencrypted SQLite, `sandbox: false`.
9. Topic docs and related docs index (about 15): links to the four topic docs, `ui-ux.md`, `tech-notes.md`, `SECURITY.md`, `HOW-TO-RUN.md`, and `archive/prototype-brief.md`.
Header: "Last verified: <date>". No private-note or wikilink references. Links to `PRD.md` and `TODO.md` are not added.
Acceptance: line count 220-280; every file path, channel, table, and module named exists; the six modules match `registerModule` calls; the startup order matches `index.ts`; both deleted files are gone; no relative link is broken (run the link check in P6, or the same script here for this file).
Checks: `wc -l docs/ARCHITECTURE.md`; link check script (below); prettier check.

**P6: archive and link fixes.** depends_on: P5. Owns: `git mv docs/architecture/prototype-brief.md docs/archive/prototype-brief.md` (create `docs/archive/`); edit `README.md` (line 98 → `docs/ARCHITECTURE.md`, label "Architecture"); `docs/initial-brainstorm.md` (line 5: `./architecture/overview.md` → `./ARCHITECTURE.md`); the archived brief's banner (line 5) and its `docs/architecture/data-model.md` reference at line 67 (to `../architecture/data-model.md`); the historical plan headers in `docs/plans/plan-02.md`, `plan-savedPostsNtfyFullImplementation.md`, `script-manager-implementation.md`, `script-manager-polish.md`, `script-manager-polish-02.md`, and `youtube-channel-sync-strategy.md` (replace only the "Current maintained docs" links to `architecture/data-sources.md` and `architecture/overview.md` with `../ARCHITECTURE.md`; do not edit their body `§` references or any other text); `docs/widget-settings-spec.md:6` (`architecture/frontend.md` link still valid; verify only).
Leave unchanged, as historical records: `docs/plans/**/*-plan.md` and `docs/plans/dev-production-database-electron-harness/*`, `docs/reports/2026-09-23-*` (they name `docs/architecture/overview.md` as past work), and `docs/plans/dashboard-rgl/*`. Report that these were intentionally left.
Acceptance: `Grep "architecture/(overview|data-sources|prototype-brief)"` over the repo (excluding `node_modules`, `.git`, and the historical files above) returns nothing; every relative markdown link in `docs/ARCHITECTURE.md`, the four topic docs, the archived brief, `README.md`, and the edited plan headers resolves to an existing file. No file named `PRD.md` or `TODO.md` is edited or deleted by this plan.
Checks: a throwaway link-check script written to the scratchpad (not the repo) that resolves each `](relative)` link in those files; `git status --short` shows only the planned files; `npx prettier --check` on edited docs.

### Acceptance criteria (overall)
- `docs/ARCHITECTURE.md` exists at 220-280 lines and `docs/architecture/` holds exactly `ipc.md`, `data-model.md`, `frontend.md`, `ntfy-module.md`.
- `docs/archive/prototype-brief.md` exists; `docs/architecture/prototype-brief.md`, `overview.md` and `data-sources.md` are gone.
- No broken links to moved files in live (non-historical) docs.
- Every claim is verified against the code, and the report lists corrections made (at least: the 48-vs-149 channel gap, the 12 migrations, the 6 modules, the 8 routes, the `start()` lifecycle and `sandbox: false`).
- No private-note or wikilink references added. `PRD.md` and `TODO.md` untouched. Nothing committed.

### Checks (overall)
`npx prettier --check docs/ARCHITECTURE.md docs/architecture docs/archive README.md`, the link-check script, `git status --short`, and `npm run typecheck` is unnecessary (no code changed). Owner-run: none.

### Manual checks (owner)
Skim `docs/ARCHITECTURE.md` once for tone and for anything the owner wants moved between it and the topic docs.

### Risks and open questions
1. **`ipc.md` depth.** Decision 4 swaps the per-channel payload catalog for grouped tables, so it loses the exhaustive payload detail. Alternative: keep and regenerate the full catalog from `ipc-types.ts` (roughly 1,500+ lines, high drift). Recommended: grouped tables.
2. **Historical plans** under `docs/plans/` keep stale paths in their bodies. Only the "Current maintained docs" banners are retargeted.
3. `docs/data-sources.md` (top level) contained a pointer to private notes that violated the new rule (since fixed). It is out of this plan's scope; flag it to the owner or coordinator. The implementer must not copy it into any doc.
4. About 250 lines is tight for section 5; if it overflows, trim the provider endpoint lists and rely on the links.

### ADR candidates
None (`docs/decisions/` does not exist).

### Out of scope / do not touch
`docs/PRD.md`, `docs/TODO.md` and their references; source code; `docs/data-sources.md`; `docs/ntfy-ingestion.md`; `VISION.md`; `STRATEGY.md`; commits.

## Run log

### 1. Implementer started (2026-11-30)
claude sonnet/medium requested, dispatch ctx_e46e99f72890 (user-specified). Usage probe: n/a.

### 2. Implementer report (2026-11-30)
STATUS done, delegated (P1-P5 sonnet, P6 haiku). Files: ARCHITECTURE.md (238 lines), 4 topic docs rewritten, overview.md and data-sources.md removed, prototype-brief archived, README and initial-brainstorm links fixed. Checks: link check (40 links) and prettier pass on touched docs. Deviations: plan-header link edits in docs/plans/*.md skipped (worker rule forbids docs/plans edits); ntfy-module.md 197 lines vs 150-180; initial-brainstorm.md fails prettier at HEAD. cost: stage=implement harness=claude model=sonnet/medium time=n/a usage=n/a

### 3. Review (2026-11-30)
Reviewer: orc-phase-verifier (sonnet/medium). Verdict: passed. 20 claims spot-checked, all held; links and prettier ok. Open: 6 historical plan banners in docs/plans/*.md still link deleted overview.md/data-sources.md (decision for owner); ntfy-module.md 197 lines vs 150-180. No fixes sent. cost: stage=review harness=claude model=sonnet/medium time=~56s usage=n/a

### 4. Wrap-up (2026-11-30)
Nothing committed; commit decision handed to owner.

### 5. Completed (2026-11-30)
Completion date recorded retrospectively on 2026-12-02 from the implementation, review and wrap-up above; recorded open issues remain unchanged.

<!-- run-log-end -->
