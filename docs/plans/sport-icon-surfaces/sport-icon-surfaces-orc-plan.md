---
name: sport-icon-surfaces
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: session/n/a
implementer: codex gpt-6.1-terra medium
dispatch: ctx_c02f833adb8e
created: 2026-11-26
phases: 0/1
size: L
files: 14
plan_time: n/a
plan_usage: n/a
impl_time: 14m02s
impl_usage: n/a
models: [codex/gpt-6.1-terra, codex/gpt-6-luna, claude/sonnet]
---
# Plan: sport-icon-surfaces

## Plan (approved)
## Summary
Finish the remaining surfaces in `docs/sport-icons.md` (steps 2-4). Use the custom `SportIcon` and `SportLabel` everywhere a sport is shown, and replace the remaining raw sport IDs ("Ice Hockey") with `getSportLabel(...)`. The session does the visual verification afterwards, not the worker.

## Overview
| Phase | Files | Steps | parallel_safe | Effort | Size |
|---|---|---|---|---|---|
| P1 | ~14 | 9 | no | medium | L |

Overall size: L · 1 phase · ~14 files · risk low

## Design decisions
- **Reuse the existing components.** Use `SportIcon` and `SportLabel` from `src/renderer/src/modules/sports/SportLabel.tsx` (added in the previous commit). Don't create new icon components.
- **Icon sizes** follow the doc: `h-3 w-3` for compact pills and metadata, `h-3.5 w-3.5` or `h-4 w-4` for default pills and settings items, and `h-5 w-5` for the Sports page section headers.
- **"All Sports" has no sport icon.** It uses no icon or Lucide `Trophy` in selectors. The Sports page header and sidebar keep `Trophy`.
- **Optional surfaces are included at the user's request:** the sport order pills, the settings dropdown items, and the My Teams view.
- **My Teams meta text:** when `showSportLabels` is true, prepend `<SportIcon className="h-3 w-3" />` to the compact "Hockey · NHL" text, and keep the text.

## Phases
### P1. Apply sport icons and labels on the remaining surfaces
- depends_on: none
- files:
  - `src/renderer/src/modules/sports/TodayGamesStrip.tsx`
  - `ExpandedGameCard.tsx`
  - `TeamStatCard.tsx`
  - `AllGamesView.tsx`
  - `SportOrderControl.tsx`
  - `SportsSettingsTab.tsx`
  - `SportsSettingsPanel.tsx`
  - `TodayTeamsView.tsx`
  - `TeamCards.tsx`
  - `league-display.ts` (only if it's the right place for the My Teams meta change)
  - `src/renderer/src/routes/Sports.tsx`
  - `src/renderer/src/components/onboarding/SportsStep.tsx`
  - `docs/sport-icons.md`
  - ripple tests: unknown, such as tests for `league-display` and widgets that assert sport text (search before finishing)
- steps:
  1. **`TodayGamesStrip.tsx`:**
     - The collapsed bar (~L256) shows the raw `selectedEvent.sport` in a `<Badge>`. Replace it with `<SportLabel sport={selectedEvent.sport} size="compact" />`.
     - The expanded cards (~L351) show a plain uppercase `<p>{event.sport}</p>`. Replace it with `<SportLabel sport={event.sport} size="compact" />`.
  2. **`ExpandedGameCard.tsx` (~L222):** replace the plain `<span>{resolvedDetail.sport}</span>` with `<SportLabel sport={resolvedDetail.sport} size="default" />`.
  3. **`TeamStatCard.tsx` (~L219):** change `{team.sport}` to `{getSportLabel(team.sport)}`.
  4. **`SportsStep.tsx` (~L191):** change `({team.sport})` to `({getSportLabel(team.sport)})`.
  5. **`AllGamesView.tsx`:**
     - The "Next up" fallback card (~L173) shows a text sport label. Replace it with `<SportLabel size="compact" />` when `showSportLabels` is true.
     - The league headers (~L217) show a text-only `<Badge variant="outline">`. Replace it with `<SportLabel size="compact" />` under the same condition.
  6. **`Sports.tsx` (~L439):** add `<SportIcon sport={sport} className="h-5 w-5 text-muted-foreground" />` beside each section `<h2>{getSportLabel(sport)}</h2>`.
  7. **`SportOrderControl.tsx` (~L50):** add `<SportIcon sport={sport} className="h-3.5 w-3.5 text-muted-foreground" />` next to the label inside each draggable pill. Keep the accessible name `Reorder <label>`.
  8. **Settings dropdown items:**
     - In `SportsSettingsTab.tsx` (~L533) and `SportsSettingsPanel.tsx` (~L35-50), add `<SportIcon />` inside each sport `SelectItem` and in the selected value.
     - "All Sports" gets no sport icon.
  9. **My Teams view:** in `TodayTeamsView.tsx`, `TeamCards.tsx` and `league-display.ts`, prepend `<SportIcon className="h-3 w-3" />` to the compact meta text when `showSportLabels` is true.
  10. **Docs:** in `docs/sport-icons.md`, tick the checklist boxes for every surface completed and leave the verification boxes unchecked. The session will tick those after the visual check.
- docs: `docs/sport-icons.md` (checklist)
- acceptance:
  - No sport chip, badge or label shows the raw "Ice Hockey". They show "Hockey", with the icon where the checklist says so.
  - `SportLabel` and `SportIcon` are the only sport icon sources. There are no inline copies.
  - Existing layouts are not broken. Chips still truncate rather than overflow.
  - Typecheck and the sports tests pass.
- checks:
  - `npm run typecheck`
  - `npm test -- src/renderer/src/modules/sports`
  - a focused test for any file that has an existing test
- parallel_safe: no
- effort hint: medium

## Acceptance criteria
Every surface listed in `docs/sport-icons.md` steps 2-4 uses the custom icons and labels, and typecheck and the sports tests are clean.

## Checks
`npm run typecheck`, then `npm test -- src/renderer/src/modules/sports`.

## Risks
- Chips could overflow in narrow widgets (Small view).
- Select items with an icon may misalign.
- There could be ripple tests that assert sport text.

## Assumptions to confirm
- `SportIcon` accepts `className` and a `sport` prop. It was exported in the previous commit, so the worker should confirm this before using it.
- The `league-display.ts` change may belong in the `TodayTeamsView.tsx` / `TeamCards.tsx` meta rather than the helper.

## Out of scope
- Visual verification: the session does it.
- The Playwright tests and screenshots, `npm run test:renderer-browser`.
- Changes to the SVG files and `SportIcons.tsx`, except an unavoidable prop tweak.
- Any commits.

## Run log
### 1. Delegated (2026-11-26)
Brief captured from the session by /orc-delegate; no planner. Approved on the delegate card.
### 2. Implementer started (2026-11-26)
Harness codex, requested gpt-6.1-terra medium (from your instruction `implementer=codex`; model and effort from orc-config). Dispatch ctx_c02f833adb8e, run run_dd24c93173b3. Usage before start: codex session 47%, weekly 39%.
### 3. Implementer report (2026-11-26)
STATUS done. P1: luna_phase_1 (gpt-6-luna medium). FILES: `SportsStep.tsx`, `Sports.tsx`, `AllGamesView.tsx`, `ExpandedGameCard.tsx`, `SportOrderControl.tsx`, `SportsSettingsPanel.tsx`, `SportsSettingsTab.tsx`, `TeamCardViews.tsx`, `TeamStatCard.tsx`, `TodayGamesStrip.tsx`, `TodayTeamsView.tsx`, `league-display.ts`, `league-display.test.ts`, `docs/sport-icons.md` (checklist). CHECKS: typecheck pass; sports tests pass (74); `league-display.test.ts` pass (5, red check confirmed); full `npm test` pass (860); ESLint on touched files pass (37 existing formatting warnings); git diff --check pass. DEVIATIONS: `TeamCardViews.tsx` is the real My Teams implementation, not `TeamCards.tsx`. OPEN: visual verification (session, as planned).
cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=10m20s usage=n/a (session window reset during the run; weekly unchanged)
### 4. Review round 1 (2026-11-26)
Reviewer: claude orc-phase-verifier (sonnet, medium), subagent. Verdict: partial (no blockers; all criteria met; typecheck and sports tests pass; layouts verified by the session's own browser check). Distilled:
- R1 minor `team-display-utils.ts:242`: `getTeamMeta` has no callers left; delete it or delegate to `getTrackedTeamMeta`.
- R2 minor `league-display.ts:62`: `TrackedTeamMeta` is a React component built with `React.createElement` in a `.ts` file; move it to a `.tsx` file.
- R3 minor `SportsSettingsPanel.tsx:43,54` and `SportsSettingsTab.tsx:532,543`: add `shrink-0` to the `h-4 w-4` select icons.
Dropped: reviewer problem 4 (the "Hockey" and icon tests in `game-card-utils.test.ts` already exist from the previous commit, 3b16c48).
### 5. Fixes chosen and sent (2026-11-26)
User chose all three: R1, R2, R3. Sent to the implementer (dispatch ctx_c02f833adb8e) as a follow-up. Usage before send: codex session 3%, weekly 39%.
### 6. Fixes result and completion (2026-11-26)
Fix round (dispatch ctx_be40be29457f): R1 removed the unused `getTeamMeta`; R2 moved `TrackedTeamMeta` to `TrackedTeamMeta.tsx` (JSX), imports updated in `TodayTeamsView.tsx` and `TeamCardViews.tsx`, test kept; R3 added `shrink-0` to the select icons. Checks: typecheck pass; sports tests pass (74); ESLint pass; git diff --check pass. No deviations.
cost: stage=fixes harness=codex model=gpt-6.1-terra/medium time=3m42s usage=n/a (session 3%, weekly 39% unchanged)

Built: icons and labels on every remaining surface in `docs/sport-icons.md` steps 2-4 (today games strip, expanded card, team stat card, onboarding, all games view, Sports page headers, sport order pills, settings dropdowns, My Teams view). Checks: typecheck, sports tests, full `npm test` (860, implementer), `npm run test:renderer-browser` (session, passed). Visual check by the session: `/sports` light and dark, `/settings?tab=sports` light, dashboard Sports widgets Small/Medium/Large at 12/8/4/1 columns; no overflow. Not verified: settings page in the dark theme. Review: one round, 3 minor items, all fixed. Open: hockey icon is a thin slash at 12 px.

Cost summary
- plan: n/a (delegated brief, no planner)
- implement: codex gpt-6.1-terra/medium, 10m20s, usage n/a (window reset mid-run)
- review: claude orc-phase-verifier sonnet/medium (subagent), usage n/a
- fixes: codex gpt-6.1-terra/medium, 3m42s, usage n/a
- total worker time: 14m02s · plan size L, 15 files
### 7. Completed (2026-11-26)
Completion date recorded retrospectively on 2026-12-02 from the fixes and completion summary above; recorded open issues remain unchanged.

<!-- run-log-end -->
