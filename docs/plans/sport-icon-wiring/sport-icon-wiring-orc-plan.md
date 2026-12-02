---
name: sport-icon-wiring
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: session/n/a
implementer: codex gpt-6.1-terra medium
dispatch: ctx_55598fdff9e0
created: 2026-11-26
phases: 1/1
size: S
files: 4
plan_time: n/a
plan_usage: n/a
impl_time: 5m17s
impl_usage: +2% session
models: [codex/gpt-6.1-terra, codex/gpt-6-luna]
---
# Plan: sport-icon-wiring

## Plan (approved)
## Summary
Replace the Lucide stand-in sport icons with the three custom SVGs (baseball, basketball, hockey) from `src/renderer/src/components/icons/sports/`. Add reusable TSX icon components and a `<SportIcon />`. Make `SportLabel` show `getSportLabel(sport)`, so "Ice Hockey" displays as "Hockey". This is step 1 of `docs/sport-icons.md`.

## Overview
| Phase | Files | Steps | parallel_safe | Effort | Size |
|---|---|---|---|---|---|
| P1 | 3-4 | 5 | no | low | S |

Overall size: S · 1 phase · 3-4 files · risk low

## Design decisions
- **Inline TSX components, no SVG import loader.** The repo has no svgr or `?raw` setup, and the doc asks for components that accept `className` and standard SVG props.
- **Hockey is solid and the other two are outlined.** The hockey icon is a filled path in `currentColor`, and baseball and basketball are 2px outline strokes. This was approved in the session.
- **The built SVGs in `src/renderer/src/components/icons/sports/*.svg` are the source of truth.** The worker copies their path data and leaves the SVG files unchanged.
- **Unknown sports and general Sports navigation keep Lucide `Trophy`.**
- **Labels come from `getSportLabel`** in `src/shared/sports.ts`.

## Phases
### P1. Wire custom sport icons into `SportLabel`
- depends_on: none
- files:
  - new `src/renderer/src/components/icons/sports/SportIcons.tsx`
  - `src/renderer/src/modules/sports/SportLabel.tsx`
  - `src/renderer/src/modules/sports/__tests__/` (a new test file or an existing one, only if it fits)
  - ripple tests that assert raw "Ice Hockey" text from `SportLabel`: unknown, search first
- steps:
  1. Create `SportIcons.tsx`. Add `BaseballIcon`, `BasketballIcon` and `HockeyIcon`, each a React component taking `React.SVGProps<SVGSVGElement>`.
  2. Each component uses `viewBox="0 0 24 24"`, with `aria-hidden="true"` by default, overridable by props.
  3. Baseball and basketball use `fill="none"`, `stroke="currentColor"`, `strokeWidth="2"`, `strokeLinecap="round"` and `strokeLinejoin="round"`.
  4. Hockey uses `fill="currentColor"` and no stroke.
  5. In `SportLabel.tsx`, replace `CircleDot`, `Dribbble` and `Snowflake` in `SPORT_ICONS` with the new components. Keep `satisfies Record<SupportedSport, ...>` so TypeScript enforces coverage, and keep `Trophy` as the fallback.
  6. Export a `<SportIcon sport className />` component alongside `<SportLabel />`.
  7. Render `getSportLabel(sport)` for the visible text and the `title` attribute.
  8. Add a small unit test for the `getSportLabel` mapping and the `SportIcon` fallback, only if the existing Vitest setup allows it without a new framework. Otherwise skip it and say so.
- docs: update the status and mapping table in `docs/sport-icons.md` for the three icons (Pending SVG -> Done).
- acceptance:
  - `SportLabel` shows a custom SVG icon for each of the three supported sports.
  - "Ice Hockey" displays as "Hockey".
  - Unknown sports still show `Trophy` and their raw string.
  - Icons take their colour from the text colour.
  - Typecheck and the focused tests pass.
- checks:
  - `npm run typecheck`
  - `npm test -- src/renderer/src/modules/sports`
- parallel_safe: no
- effort hint: low

## Acceptance criteria
`SportLabel` and `<SportIcon />` use the custom icons. Labels use `getSportLabel`. Typecheck and the sports tests are clean.

## Checks
`npm run typecheck`, then `npm test -- src/renderer/src/modules/sports`.

## Risks
- A test elsewhere may assert the raw "Ice Hockey" text.
- Icon sizes in the pills (`h-3`/`h-3.5`) are unchanged, but the visual check isn't automated.

## Assumptions to confirm
- Wrapping the SVGs as inline TSX components is acceptable. This follows the doc's two suggested options.

## Out of scope
- The other checklist surfaces: AllGamesView, TodayGamesStrip, ExpandedGameCard, TeamStatCard, SportOrderControl, SportsSettingsTab, SportsSettingsPanel and the onboarding step.
- Visual verification in the browser.
- Changes to the SVG files in `components/icons/sports/`.
- Commits.

## Run log
### 1. Delegated (2026-11-26)
Brief captured from the session by /orc-delegate; no planner. Approved on the delegate card.
### 2. Implementer started (2026-11-26)
Harness codex, requested gpt-6.1-terra medium (from your instruction `implementer=codex`; model and effort from orc-config). Dispatch ctx_55598fdff9e0, run run_dd24c93173b3. Usage before start: codex session 41%, weekly 38%.
### 3. Implementer report (2026-11-26)
STATUS done. P1: luna_phase_1 (gpt-6-luna low), one review fix. FILES: new `components/icons/sports/SportIcons.tsx`; `SportLabel.tsx` (icon mapping, labels); `__tests__/game-card-utils.test.ts` (coverage); `docs/sport-icons.md` (status/mapping). CHECKS: typecheck pass; `npm test -- src/renderer/src/modules/sports` pass (8 files, 73 tests); focused lint pass; git diff --check pass. DEVIATIONS: existing SportLabel test updated for "Hockey" and custom icons. OPEN: no visual verification (out of scope); the step 1 checklist in docs/sport-icons.md is still unchecked.
cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=5m17s usage=+2% session (weekly unchanged)
### 4. Completed (2026-11-26)
Built: custom sport icon components, `SportLabel` wired to them with `getSportLabel` text, `SportIcon` export, test coverage, `docs/sport-icons.md` status. Files: `components/icons/sports/SportIcons.tsx` (new), `SportLabel.tsx`, `__tests__/game-card-utils.test.ts`, `docs/sport-icons.md`. Checks: typecheck pass; sports tests pass (8 files, 73 tests); lint and diff check pass. Review: skipped by the user (size S, low risk). Open: no visual verification; step 1 checklist boxes in `docs/sport-icons.md` still unchecked. Models: gpt-6.1-terra medium (launched), gpt-6-luna low (reported by the worker, unverified).

Cost summary
- plan: n/a (delegated brief, no planner)
- implement: codex gpt-6.1-terra/medium, 5m17s, +2% session (weekly unchanged)
- total: 5m17s · plan size S, 4 files
### 5. Review fix (2026-11-26)
/code-review (run by the session) found 4 nits; the user chose to fix only the fragile icon test. Sent to the implementer (dispatch ctx_98aa9e57b8f1): stable `data-sport-icon` attribute on each icon, test asserts it. Result: done; typecheck and sports tests pass (8 files, 73 tests). Skipped as intentional: solid hockey vs outlined balls, duplicate source SVGs, "Hockey" label change.
cost: stage=fixes harness=codex model=gpt-6.1-terra/medium time=n/a usage=n/a
### 6. Completed (2026-11-26)
Completion date recorded retrospectively on 2026-12-02 from the completed entry and subsequent review fix above; recorded open issues remain unchanged.

<!-- run-log-end -->
