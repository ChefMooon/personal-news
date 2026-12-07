---
name: sync-ring-activity-cue
type: orc-plan
status: COMPLETED
impl_time: 7m47s
impl_usage: +2% session
models: [codex/gpt-6.1-terra, codex/gpt-6-luna, antigravity/gemini-4-neon]
source_brainstorm: none
planner: gemini-4-neon/low
implementer: codex gpt-6.1-terra
dispatch: ctx_ddc1533c5b2a
created: 2026-12-07
phases: 2/2
size: M
files: 5
plan_time: 4m24s
plan_usage: +2% session, +1% weekly (approx.)
---

# Plan: sync-ring-activity-cue

## Plan (approved)

### Summary
Add a subtle, continuously orbiting activity segment painted on top of the shared `ProgressRing` in `SyncButton` so known-total syncs (currently Sports) visibly look active even when progress pauses at `0 of N`, at high progress, or at `N of N`. The real `text-primary` progress arc stays anchored at 12 o'clock underneath the cue, both fade out on hover/focus so only the stop X appears, and reduced motion hides the cue completely. Aligned with `VISION.md` (improves a widget, stays local, keeps process boundaries).

### Overview

| Phase | Goal | Files | Steps | `parallel_safe` | Effort | Size |
| --- | --- | --- | --- | --- | --- | --- |
| P1 | Add the orbiting activity segment to `ProgressRing` and cover it in `SyncButton` unit tests | 2 | 4 | no | low | S |
| P2 | Update the browser sync-progress regression test for the new ring layer, document the cue in widget guidelines, and add a `CHANGELOG.md` entry | 3 | 4 | no | low | M |

Size M · 2 phases · 5 files · 0 parallel_safe · longest chain P1 → P2 · risk low (renderer-only change to one shared SVG component with unit and Playwright browser coverage)

### Design decisions

- **Shared `ProgressRing` scope:** Implement the cue inside `ProgressRing` in `src/renderer/src/components/ui/sync-button.tsx` so any current or future caller passing `progress` with `total > 0` gets it automatically without per-widget duplication.
- **SVG paint order (over the progress arc):** Render the three `<circle>` elements in order: (1) background track, (2) `text-primary` progress arc, (3) activity cue on top. Painting the activity cue on top ensures continuous visible motion at every progress value—including `0 of N`, high progress, and `N of N`—without being occluded by the filled arc, while the `text-primary` arc remains anchored at 12 o'clock and readable underneath.
- **Spin transform origin and parent `-rotate-90`:** The parent `<svg>` applies `-rotate-90` so SVG `0deg` starts at 12 o'clock. Applying `motion-safe:animate-[spin_1.8s_linear_infinite]` and `origin-[12px_12px]` directly on the child `<circle>` rotates it clockwise from `0deg` to `360deg` around `(12, 12)` in the `24x24` viewBox coordinate space; the parent's `-rotate-90` only shifts the starting angle to 12 o'clock and does not conflict with the child's `transform`. Reuses Tailwind v4's built-in `spin` keyframes with no new `@keyframes` in `src/renderer/src/assets/main.css`.
- **Explicit ring-part attributes:** Add `data-sync-ring-part="progress"` and `data-sync-ring-part="activity"` to the progress and activity `<circle>` elements so browser tests target them semantically instead of brittle `nth()` indices.
- **Documentation scope:** Update `docs/widget-design-guidelines.md` ("Manual sync button") and add an Unreleased bullet to `CHANGELOG.md`. `docs/ARCHITECTURE.md` line 187 remains accurate as written; `docs/DESIGN.md` has no motion section and needs no change.

#### UI spec

- **Source:** `docs/DESIGN.md` (existing design guide; cites semantic tokens, compact icon buttons with accessible names and focus-reachable tooltips, and conveying status through more than color) and `docs/widget-design-guidelines.md` ("Manual sync button", lines 213–230); Electron desktop app; Tailwind v4 with HSL CSS custom properties in `src/renderer/src/assets/main.css` (`@theme inline`).
- **Tokens and theme:** Reuse existing semantic tokens only—no hard-coded colors.
  - Track: `stroke="currentColor"` with `text-current opacity-25` (existing).
  - **Proposal — activity cue color/opacity (visible over both track and `text-primary`):** `stroke="currentColor"` with `text-foreground opacity-65`.
    - *Token values verified in `src/renderer/src/assets/main.css`:*
      - Light (`:root`): `--card` `0 0% 100%`, `--muted-foreground` `215.4 16.3% 36.9%` (track at 25% opacity), `--primary` `221.2 83.2% 53.3%`, `--foreground` `222.2 84% 4.9%`. At 65% opacity, `--foreground` is much darker than both `--card`/track and `--primary`, reading as a neutral dark sweep over the track and a deeper navy highlight over the blue arc without obscuring the filled fraction.
      - Dark (`[data-theme="dark"]`): `--card` `0 0% 9%`, `--muted-foreground` `0 0% 55%` (track at 25% opacity), `--primary` `239 84% 66%`, `--foreground` `0 0% 91%`. At 65% opacity, `--foreground` is much lighter than both `--card`/track and `--primary`, reading as a neutral light sweep over the track and a brighter pale highlight over the indigo arc without obscuring the filled fraction.
    - *Alternative:* `text-foreground opacity-50` (subtler over the track, slightly lower contrast over `--primary`) or `text-current opacity-75` (uses `--muted-foreground`, which has lower contrast against `--primary` in light mode because 36.9% lightness sits closer to 53.3% than 4.9% does).
  - Progress arc: `stroke="currentColor"` with `text-primary` (existing).
  - Focus ring: `focus-visible:ring-2 focus-visible:ring-ring` (existing).
- **Components:** Reuse `SyncButton` (`src/renderer/src/components/ui/sync-button.tsx`), `Button` (`src/renderer/src/components/ui/button.tsx`), `Tooltip` / `TooltipTrigger` / `TooltipContent` (`src/renderer/src/components/ui/tooltip.tsx`), and `lucide-react` icons (`RefreshCw`, `LoaderCircle`, `X`). No new component or dependency. Icon-only (`variant="icon"`) and button (`variant="button"`) modes keep their existing icon/text contract.
- **Layout and sizes:** `ProgressRing` stays `h-4 w-4` (`16x16` px) inside the existing `relative inline-flex h-4 w-4 shrink-0 items-center justify-center` slot in `SyncButton`. No layout or bounding-box change across idle, syncing (`0 of N` through `N of N`), and stopping states, or across 12-, 8-, 4-, and 1-column dashboard projections and the 900 × 600 minimum window size.
  - **Proposal — activity cue geometry & speed:** `r="10"`, `strokeWidth="2"`, `strokeLinecap="round"`, `strokeDasharray={`${circumference * 0.2} ${circumference * 0.8}`}` (20% of the circumference ≈ 72°), rotating at `1.8s` linear infinite (`motion-safe:animate-[spin_1.8s_linear_infinite]`) around `origin-[12px_12px]` (why: short enough to read as a motion cue rather than progress, and calm within the 1.5–2s range; alternative: 15%–25% arc length or 1.5s–2.0s duration, tunable by eye).
- **States:**
  - **Syncing with known progress (`total > 0`), default:** Track (25% opacity) + real progress arc (`text-primary`, anchored at 12 o'clock) + orbiting activity segment painted on top (`text-foreground opacity-65`, `1.8s` linear spin). Visible at every value from `0 of N` (over the track) through high progress and `N of N` (over the `text-primary` arc).
  - **Syncing with known progress, hover / keyboard focus (`group-hover/sync`, `group-focus-visible/sync`):** The parent `<svg>` fades to `opacity-0` (`transition-opacity`), hiding track, activity segment, and progress arc together so only the stop `X` (`opacity-100`) is visible. Tooltip shows `"Stop sync"` and `"Syncing N of M"`.
  - **Syncing with known progress, reduced motion (`prefers-reduced-motion: reduce`):** Activity segment is hidden (`motion-reduce:hidden`); progress arc keeps `motion-reduce:transition-none`; static track + progress arc and tooltip remain.
  - **Idle, syncing with unknown total (`progress` null or `total <= 0`), and stopping:** Unchanged.
- **Interaction:** Unchanged keyboard path (`Tab` focuses the button with `focus-visible:ring-2 focus-visible:ring-ring`, shows the stop `X` and tooltip; `Enter`/`Space` invokes `onClick` to stop sync; `stopping` keeps `aria-disabled="true"` and ignores clicks).
- **Accessibility:** Practical WCAG 2.2 AA per `docs/DESIGN.md`. SVG remains `aria-hidden="true"`; button keeps `aria-label="Stop sync"` and `role="status"` quartile announcements (`Syncing, N of M`); status is not communicated by color or motion alone (tooltip + live region remain); `prefers-reduced-motion: reduce` hides the orbiting segment and disables transitions.
- **Content:** No copy changes (tooltip, labels, and status announcements remain unchanged).
- **Avoid:** No side-tab accent borders, gradient text or purple-blue/neon gradient fills, glassmorphism, nested cards, emoji as icons, or decorative glows, blobs, or uniform heavy rounding. No exceptions needed.

### Phases

#### P1: Add the orbiting activity segment to `ProgressRing` and unit tests
- **Goal:** Render the orbiting activity segment inside `ProgressRing` in `SyncButton` and verify its markup, `0 of N` behavior, hover/focus fade, and reduced-motion classes in unit tests.
- **Depends on:** none
- **Files:**
  - Modify: `src/renderer/src/components/ui/sync-button.tsx`
  - Modify: `src/renderer/src/components/__tests__/SyncButton.test.tsx`
- **Steps:**
  1. In `ProgressRing` (`src/renderer/src/components/ui/sync-button.tsx`), add `data-sync-ring-part="progress"` to the existing progress arc `<circle>` (keeping all existing attributes and classes intact).
  2. Insert a third `<circle>` **after** the progress arc circle (so it paints on top of both the track and the `text-primary` arc):
     - `cx="12"`, `cy="12"`, `r="10"`, `fill="none"`, `stroke="currentColor"`, `strokeWidth="2"`, `strokeLinecap="round"`
     - `strokeDasharray={`${circumference * 0.2} ${circumference * 0.8}`}`
     - `data-sync-ring-part="activity"`
     - `className="origin-[12px_12px] text-foreground opacity-65 motion-safe:animate-[spin_1.8s_linear_infinite] motion-reduce:hidden"`
  3. In `src/renderer/src/components/__tests__/SyncButton.test.tsx`, extend the known-progress test (or add a focused test) to assert:
     - `data-sync-ring-part="progress"` appears before `data-sync-ring-part="activity"` in the SVG markup (so the activity cue paints on top) across `{ completed: 0, total: 8 }`, a high value (e.g., `{ completed: 7, total: 8 }`), and `{ completed: 8, total: 8 }` (and clamped `9 of 4`).
     - The activity circle includes `text-foreground`, `opacity-65`, `motion-safe:animate-[spin_1.8s_linear_infinite]`, `motion-reduce:hidden`, and `origin-[12px_12px]`.
     - The activity circle sits inside the `<svg>` that carries `-rotate-90` and `group-hover/sync:opacity-0 group-focus-visible/sync:opacity-0`.
     - Unknown-progress (`progress` omitted) still renders `lucide-loader-circle` and no `<circle cx="12" cy="12" r="10"`.
  4. Run focused unit tests and typecheck.
- **Acceptance criteria:**
  - `ProgressRing` renders three circles in order: track, progress arc (`data-sync-ring-part="progress"`), and activity cue on top (`data-sync-ring-part="activity"`).
  - At `0 of N`, high progress (e.g., `7 of 8`), and `N of N`, the activity cue circle is rendered on top with a non-zero dash array and `text-foreground opacity-65` while the progress arc remains anchored at 12 o'clock with the expected `stroke-dashoffset`.
  - Hover and keyboard focus fade the entire `<svg>` (track, activity cue, and progress arc) via `group-hover/sync:opacity-0 group-focus-visible/sync:opacity-0`, leaving only the stop `X`.
  - Under `prefers-reduced-motion: reduce`, the activity cue has `motion-reduce:hidden` and the progress arc keeps `motion-reduce:transition-none`.
  - No hard-coded colors (tokens/currentColor only), no patterns from the UI spec's **Avoid** line, and `SyncButton`'s bounding box and DOM ancestry stay anchored across `idle` → `syncing (0 of N)` → `syncing (k of N)` → `stopping`.
  - Affected screens (shared `SyncButton`): Sports dashboard widget (`SportsWidget.tsx`), Sports route (`Sports.tsx`), Sports settings tab (`SportsSettingsTab.tsx`); non-progress callers (`YouTube.tsx`, `SavedPosts.tsx`, `StaleWarning.tsx`, `WeatherWidget.tsx`, `WeatherSettingsTab.tsx`, `AstronomyWidget.tsx`, `Settings.tsx`) are unaffected.
- **Focused checks:**
  - `npm test -- SyncButton`
  - `npm run typecheck`
- **parallel_safe:** no
- **effort:** low
- **docs:** none
- **ui:** yes

#### P2: Update browser sync-progress test, widget design guidelines, and changelog
- **Goal:** Update the Playwright browser regression script to target the explicit progress/activity ring parts and verify the activity cue in normal motion (at `0 of N`, high progress, and `N of N`), on hover/focus, and under reduced motion; update `docs/widget-design-guidelines.md` and `CHANGELOG.md`.
- **Depends on:** P1
- **Files:**
  - Modify: `scripts/test-sync-progress-browser.mjs`
  - Modify: `docs/widget-design-guidelines.md`
  - Modify: `CHANGELOG.md`
- **Steps:**
  1. In `scripts/test-sync-progress-browser.mjs`, update `const ring = stop.locator("svg circle").nth(1);` to `const ring = stop.locator('svg circle[data-sync-ring-part="progress"]');` and add `const activity = stop.locator('svg circle[data-sync-ring-part="activity"]');`.
  2. Add browser assertions in `scripts/test-sync-progress-browser.mjs`:
     - Verify circle paint order in DOM: `activity` is the last `<circle>` inside the ring `<svg>` (painted over `ring`).
     - Verify at `{ completed: 0, total: 8 }`, a high value (e.g., `7 of 8`), and `{ completed: 8, total: 8 }` that `activity` is visible and has a computed `animationName` other than `"none"` while `ring` has the expected `stroke-dashoffset` (`circumference`, `circumference * (1 - 7/8)`, and `0`).
     - Verify on hover and keyboard focus that the ring `<svg>` has computed `opacity === "0"` (confirming the activity cue fades out with the ring) while `xIcon` has `opacity === "1"`.
     - Under `reducedMotion: "reduce"`, verify `activity` has computed `display === "none"` (hidden) in addition to `ring` having `transitionProperty === "none"`.
  3. In `docs/widget-design-guidelines.md` under `### Manual sync button` (around lines 225–230), add one concise sentence noting that the progress ring displays a subtle orbiting activity segment painted over the track and progress arc while syncing (visible at `0 of N` through `N of N`) and hides it under reduced motion.
  4. In `CHANGELOG.md` under `## [Unreleased]` → `### Added`, add one concise bullet noting the orbiting activity cue on the sync progress ring (hidden under reduced motion).
- **Acceptance criteria:**
  - `npm run test:sync-progress-browser` passes end-to-end, asserting DOM paint order (activity over progress), `0 of 8` / high (`7 of 8`) / `8 of 8` activity motion, progress arc offsets, hover/focus fade-out, reduced-motion hiding of the activity cue, and unchanged unknown-progress spinner.
  - `docs/widget-design-guidelines.md` accurately describes the orbiting activity segment and its reduced-motion behavior.
  - `CHANGELOG.md` has an Unreleased entry describing the activity cue.
  - No patterns from the UI spec's **Avoid** line appear.
- **Focused checks:**
  - `npm run test:sync-progress-browser`
- **parallel_safe:** no
- **effort:** low
- **docs:** `docs/widget-design-guidelines.md`, `CHANGELOG.md`
- **ui:** yes

### Acceptance criteria (overall)
- With progress stuck at any value—including `0 of N`, high progress, and `N of N`—the ring shows continuous motion (P1, P2).
- The completed fraction is still readable at a glance, anchored at 12 o'clock beneath the translucent cue (P1, P2).
- Hover or keyboard focus shows only the stop `X` (P1, P2).
- With reduced motion on, nothing on the ring animates and the orbiting segment is hidden (P1, P2).
- Existing `SyncButton` unit tests and browser sync-progress tests pass (P1, P2).

### Checks (overall)
- `npm test -- SyncButton` — all `SyncButton` unit tests pass.
- `npm run typecheck` — both Node and web TypeScript projects pass with zero errors.
- `npm run test:sync-progress-browser` — Playwright browser test prints `PASS sync progress: ...` and exits 0.

### Manual checks (owner)
1. Run `npm run dev:renderer-browser` and open `http://127.0.0.1:4175/` (both Light and Dark themes, at 900 × 600 minimum and typical desktop width).
2. Switch to the Sports fixture dashboard and trigger a Sports refresh (or hold sync at `0 of 8`, `7 of 8`, and `8 of 8` via the browser scenario) to visually confirm by eye:
   - The orbiting segment (`text-foreground opacity-65`, 20% arc, `1.8s` spin) is clearly visible both over the 25% track (at `0 of 8`) and passing over the `text-primary` arc (at `7 of 8` and `8 of 8`), in both Light and Dark themes, while the completed fraction stays readable at `16px`.
   - Hovering or tabbing to the button cleanly swaps the ring + cue for the stop `X`.
   - Enabling OS/DevTools reduced motion hides the orbiting segment completely.

### Risks and open questions
- **Risks:** None material. The `20%` arc length, `text-foreground opacity-65`, and `1.8s` rotation speed are visual proposals that can be tuned in one line if they look slightly too faint or strong over `--primary` at `16px` in light/dark themes.
- **Open questions:** None.

### ADR candidates
- None.

### Out of scope / do not touch
- Any "waiting on provider" or stall status, or any main-process, preload, shared-contract, or IPC change.
- Pulsing center or rotating the whole progress arc.
- Changes to the idle, unknown-total spinner (`LoaderCircle`), and stopping states.
- Changes to tooltip text, screen reader announcements, or cancel behavior.
- Adding any new dependency or custom `@keyframes` in `main.css`.

## Run log

### 1. Planned (2026-12-07)
- Planner: gemini-4-neon, effort low (Antigravity worker), one revision.
- plan_time: 4m24s · plan_usage: +2% session, +1% weekly (approx.)
- Scouts: one UI scout (Claude haiku); the planner used none.

### 2. Implementer started (2026-12-07)
- Requested: codex, gpt-6.1-terra, effort medium (user's pick). Run run_1a56ecfc977f, dispatch ctx_ddc1533c5b2a, kept open.
- Usage before start: session 8%, weekly 11%.

### 3. Implementer report (2026-12-07)
- STATUS: done.
- PHASES: P1 done (luna_phase_1); P2 done, including the orchestrator's review fixes (luna_phase_2).
- FILES CHANGED: `sync-button.tsx`, `SyncButton.test.tsx`, `test-sync-progress-browser.mjs`, `docs/widget-design-guidelines.md`, `CHANGELOG.md` (matches `git status`).
- CHECKS RUN: `npm test -- SyncButton` 7/7 pass; `npm run typecheck` pass; `npm run test:sync-progress-browser` pass (including an independent rerun); `npm test -- --maxWorkers=2` 100 files / 896 tests pass; `npm run lint:check` pass with 490 existing warnings (run before the test formatting cleanup); eslint on the browser script pass; `git diff --check` pass. The first browser run exposed transition timing; corrected and passed.
- DEVIATIONS: full unit suite run once at final integration rather than per phase; no ripple-test updates.
- OPEN ISSUES: manual checks pending (light/dark appearance at 900 x 600 and desktop widths, hover/focus swap, reduced motion); full e2e suite not run.
- MODELS (reported): orchestrator gpt-6.1-terra medium; subagents gpt-6-luna low; runtime identities unverified. Launched (Orca): gpt-6.1-terra medium, as requested.
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=7m47s usage=+2% session

### 4. Review round 1 (2026-12-07)
- Reviewer: antigravity gemini-4-neon high (dispatch ctx_6b758f92f87f), read-only.
- VERDICT: clean. No findings; nothing dropped.
- CHECKS RUN: `npm test -- SyncButton --maxWorkers=2` 7/7 pass; `npm run typecheck` pass; `npm run test:sync-progress-browser` pass; Chromium computed-style/geometry probe pass; `git diff --check` pass.
- NOT REVIEWED: appearance by eye (owner manual checks); full Vitest suite, renderer-browser matrix, Electron harness.
- cost: stage=review harness=antigravity model=gemini-4-neon/high time=4m29s usage=+0% session

### 5. Final summary (2026-12-07)
- Built: orbiting activity segment on the `SyncButton` progress ring, hidden under reduced motion, with unit and browser coverage.
- Files: `sync-button.tsx`, `SyncButton.test.tsx`, `test-sync-progress-browser.mjs`, `docs/widget-design-guidelines.md`, `CHANGELOG.md`.
- Checks: SyncButton tests, typecheck, sync progress browser test pass (implementer and reviewer); full unit suite 896 pass and lint pass with existing warnings (implementer).
- Review: one round, clean; no fixes.
- Open: owner manual visual checks; Electron harness and renderer-browser matrix not run.
- Models: gpt-6.1-terra medium; gpt-6-luna low (reported, unverified); gemini-4-neon high.
- Cost summary (size M):
  - plan: antigravity gemini-4-neon/low, 4m24s, +2% session, +1% weekly (approx.)
  - implement: codex gpt-6.1-terra/medium, 7m47s, +2% session
  - review: antigravity gemini-4-neon/high, 4m29s, +0% session
  - total time: 16m40s

<!-- run-log-end -->
