---
name: astronomy-details-header-button
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: sonnet/medium
implementer: codex gpt-6.1-terra/medium
dispatch: ctx_4d7f77e24baf
created: 2026-11-19
phases: 4/4
size: M
files: 8
plan_time: n/a
plan_usage: n/a
impl_time: 20m36s
impl_usage: +3% codex session (41%→44%)
models: [codex/gpt-6.1-terra, codex/gpt-6-luna (unverified)]
---
# Plan: astronomy-details-header-button

## Plan (approved)

**Summary:** Delete the bottom "Details" overlay and its gradient on the Small and Medium Astronomy widgets. Add one shared `AstronomyDetailsLink` header icon button with an `icon` prop. Astronomy shows it at all three sizes, and Weather uses it too. Remove the now-dead `detailsAvailable`, `astronomyHasOmittedDetail` and `disclosed` code. Update the renderer-browser script, the unit test and one docs sentence. Widgets live under `src/renderer/src/modules/<module>/`.

### Overview

| id | goal | files | steps | parallel_safe | effort | size |
|---|---|---|---|---|---|---|
| P1 | Create the shared link and switch Weather to it | 3 | 4 | no | low | S |
| P2 | Astronomy widget: header button, remove overlay and `disclosed`, fix header fit | 1 | 6 | no | medium | S |
| P3 | Remove `detailsAvailable` and `astronomyHasOmittedDetail`, and update the unit test | 2 | 4 | yes | low | S |
| P4 | Update the renderer-browser script and docs | 2 | 7 | no | medium | S |

`Size M · 4 phases · 8 files · 1 parallel_safe · longest chain P1→P2→P4 · risk low (small UI change; main risk is the many exact-name locators in the browser script)`

### Design decisions
1. **Location:** `src/renderer/src/components/AstronomyDetailsLink.tsx`. Two modules use it, and `components/` already holds cross-module widget parts. Keeping it in Weather would make Astronomy import from Weather.
2. **Props:** `{ locationId, icon: LucideIcon, label }`. `label` feeds both `aria-label` and `title`. Weather passes `MoonStar` and "Astronomy" (name unchanged). Astronomy passes `ArrowUpRight` and "Astronomy details".
3. **Astronomy icon: `ArrowUpRight` (proposal).** Reads as "open" and differs from the title's `MoonStar`. `Telescope` is the fallback.
4. **Tooltip (proposal):** keep `aria-label` + `title`, as the other header buttons do. The Radix `Tooltip` is used only in `AstronomyStrip`.
5. **Order:** Calculated label, Refresh, Details, Settings (matches Weather).
6. **Conditions:** `!isEditing && featureEnabled && effectiveLocationId`. Hidden while the location is unresolved.
7. **`disclosed` state: remove.** It only swapped label text.
8. **`detailsAvailable`: remove** the field and its three test assertions. Large now shows the button anyway.
9. **`astronomyHasOmittedDetail`: delete** it and `groupHasData` (no production caller).
10. **`isCapped`:** left alone (out of scope; note for later cleanup).
11. **Header fit (verified gap):** Weather's header has `min-w-0` / `shrink-0` guards; Astronomy's has none. Mirror them: `min-w-0` on the outer row; drop the title wrapper `<div>` or give it `min-w-0`; `min-w-0` on `CardTitle` and `shrink-0` on the `MoonStar`; `shrink-0` on the cluster; `whitespace-nowrap` on the "Calculated:" label. If it still overflows at 1 column, truncate the title; a further fallback is hiding the label at narrow widths (open question, not in the base plan).
12. **No `docs/DESIGN.md`** is created (one-button change). `docs/widget-design-guidelines.md` and `docs/ui-ux.md` govern.

**UI spec**
- **Source:** the two docs above, plus the Weather link as visual reference.
- **Tokens:** no new tokens or hard-coded colors. Classes: `rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`.
- **Components:** new react-router `Link`; lucide-react icon, `aria-hidden`, `h-4 w-4`; no new dependency.
- **Layout:** 24px square button like Refresh and Settings, in a `gap-2` cluster. The "Calculated" label is the crowding risk. No overflow at 12, 8, 4 or 1 columns.
- **States:** default, hover, focus ring. No disabled state (hidden when unusable).
- **Interaction:** Tab order Refresh, Details, Settings. Enter or click navigates to `/astronomy/details?locationId=<encoded>`.
- **Accessibility:** link with `aria-label` and `title`; hidden in edit mode.
- **Content:** "Astronomy details" (proposal). Weather stays "Astronomy". Old "Details" / "Open full details" text goes away.

### Phases

**P1: Shared component and Weather switch** (`ui: yes`, depends_on none, parallel_safe no, effort low)
- Files: `src/renderer/src/components/AstronomyDetailsLink.tsx` (new); `src/renderer/src/modules/weather/WeatherAstronomy.tsx`; `src/renderer/src/modules/weather/WeatherWidget.tsx`.
- Steps:
  1. Create the component, keeping the URL builder and class string from the old Weather link.
  2. Delete `WeatherAstronomyDetailsLink` from `WeatherAstronomy.tsx`; drop imports that become unused.
  3. In `WeatherWidget.tsx` (import line 36, usage lines 210-215) use the shared component with `MoonStar` and "Astronomy".
  4. Run the typecheck.
- Acceptance: Weather renders an identical link (name, href, classes, icon); nothing else imports the removed export.
- Checks: `npm run typecheck`; `grep WeatherAstronomyDetailsLink src scripts` returns nothing.

**P2: Astronomy widget** (`ui: yes`, depends_on P1, parallel_safe no, effort medium)
- File: `src/renderer/src/modules/astronomy/AstronomyWidget.tsx`.
- Steps:
  1. Remove the `Link` import; import `ArrowUpRight` and the shared component.
  2. Remove the `disclosed` state (line 85) and its effect dependency (line 142).
  3. Delete the overlay (lines 432-445).
  4. After the Refresh button add `{featureEnabled && effectiveLocationId && <AstronomyDetailsLink locationId={effectiveLocationId} icon={ArrowUpRight} label="Astronomy details" />}` inside the `!isEditing` fragment.
  5. Apply the header fit classes from decision 11.
  6. Remove the `detailsAvailable` read.
- Acceptance: no gradient or bottom link at Small or Medium; button visible at S, M, L between Refresh and Settings; absent in edit mode, feature off, no location; no overflow at 1 column.
- Checks: typecheck; visual check with `npm run dev:renderer-browser` (all sizes, narrow columns, focus ring, hover title).

**P3: Policy cleanup** (depends_on P2, parallel_safe yes, effort low)
- Files: `src/renderer/src/modules/astronomy/astronomy-content-policy.ts`; `src/renderer/src/modules/astronomy/__tests__/astronomy-content-policy.test.ts`.
- Steps:
  1. Remove `detailsAvailable` from the interface (line 28), the local const (line 49) and four return objects (lines 60, 82, 105, 119).
  2. Delete `astronomyHasOmittedDetail` and `groupHasData`.
  3. In the test, drop the import and the assertions at lines 32, 55, 56, 93.
  4. Run the focused test.
- Checks: `npm test -- astronomy-content-policy`; grep for `detailsAvailable|astronomyHasOmittedDetail` in `src` returns nothing.

**P4: Browser script and docs** (`ui: yes`, depends_on P2 and P3, parallel_safe no, effort medium)
- Files: `scripts/test-renderer-browser.mjs`; `docs/widget-design-guidelines.md`.
- Steps in the script:
  1. Lines 282-284 and 1687-1689: `actionName` is "Astronomy" for weather, "Astronomy details" otherwise.
  2. Lines ~283-292: remove the branch asserting Large has no link.
  3. Lines 651 and 729: rename the Medium locator to "Astronomy details".
  4. Lines ~1837-1860: include `large` in the Small/Medium loop; change the Large `count() === 0` assertion to expect 1.
  5. Lines ~1890-1896: Large asserts link count 1 and keeps the planet-content check.
  6. Line 1970: rename to "Astronomy details"; the count-0 assertion for Astronomy turned off globally stays valid.
  7. Add a header assertion that the button sits inside the header and does not overflow.
- Also: leave the `region` / `section` "Astronomy" locators alone (they target `AstronomyStrip`). Update `docs/widget-design-guidelines.md` line 276 to describe the header icon button. Leave `docs/widget-settings-spec.md` and `docs/architecture/frontend.md` untouched.
- Checks: `npm run test:renderer-browser`.

### Overall acceptance criteria
- No bottom fade at Small or Medium.
- Details icon button at all three sizes next to Refresh and Settings, navigating to the details page.
- Astronomy and Weather render the same component.
- Accessible name, tooltip and focus ring; no overflow at 12, 8, 4 or 1 columns.
- Hidden in edit mode, feature off, and no location.
- No dead state remains (`disclosed`, `detailsAvailable`, `astronomyHasOmittedDetail`).
- Unit test and renderer-browser matrix pass.

### Overall checks
- `npm run typecheck`
- `npm test -- astronomy-content-policy`
- `npm run test:renderer-browser`
- Optional: `npm run test:local-test-data -- --widget astronomy` and `-- --widget weather` (only `section[aria-label="Astronomy"]` appears in `scripts/test-local-test-data.mjs`, so likely unnecessary).

### Risks and open questions
- 1-column overflow: the fix is unverified until the matrix runs.
- About 8 exact-name locators change; grep `name: "Details"` afterwards.
- `ArrowUpRight` is a proposal and is one line to swap.
- Lucide export names are confirmed by the typecheck; no visual check has been run.
- `isCapped` left in place; open question for a follow-up.
- `title` tooltips don't show on keyboard focus in some browsers; acceptable in Electron.

### Out of scope / do not touch
- The Weather link's placement or behavior beyond using the shared component.
- The details route.
- Row limits.
- A footer row.
- `AstronomyStrip` region labels.
- `docs/DESIGN.md`.

## Run log

### 1. Planned (2026-11-19)
- Planner: sonnet, medium effort (native Plan agent); scouts: haiku (UI, repo)
- plan_time: n/a
- plan_usage: n/a

### 2. Implementer started (2026-11-19)
- Harness: codex, requested gpt-6.1-terra/medium, dispatch ctx_4d7f77e24baf, run run_95045a859fdc
- Pre-start usage (codex): session 41%, weekly 60%

### 3. Implementer report (2026-11-19)
- STATUS: done. PHASES: P1-P4 each by a gpt-6-luna subagent (low, medium, low, medium requested; runtime models unverified), all reviewed by the orchestrator.
- FILES CHANGED: components/AstronomyDetailsLink.tsx (new), weather/WeatherAstronomy.tsx, weather/WeatherWidget.tsx, astronomy/AstronomyWidget.tsx, astronomy-content-policy.ts and its test, scripts/test-renderer-browser.mjs, docs/widget-design-guidelines.md.
- CHECKS RUN: typecheck pass; `npm test -- astronomy-content-policy` pass (4 tests); `npm run test:renderer-browser` pass (6 dashboards, 3 sizes, 4 projections); obsolete-name grep pass; `git diff --check` pass; preview at all sizes at 620px and edit mode pass.
- DEVIATIONS: the visual preview used shell Playwright because the browser UI host was unavailable.
- OPEN ISSUES: hover and focus-ring visuals were not captured; a 266px card (below the tested 620px projection) crowded the title; Electron widget checks were not run.
- MODELS: orchestrator gpt-6.1-terra/medium (launched effective: codex gpt-6.1-terra/medium); Luna models unverified.
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=11m52s usage=+3% session (41%→44%), weekly unchanged (60%)

### 4. Review round 1 (2026-11-19)
- Reviewer: orc-phase-verifier subagent (claude sonnet, medium). Verdict: PARTIAL. P1 and P3 passed; typecheck and the 4 unit tests passed; browser matrix not rerun by the reviewer.
- Distilled findings: (F1, major) estimated overflow of the non-shrinking header cluster at ~266px card width, fix by letting the "Calculated" label truncate or hide, add `title` on the truncated heading and a header-overflow assertion; (F2, minor) redundant nested `moduleId` condition in the browser script ~335/340; (F3, minor) stale "Details action" wording in assertion messages ~329.
- Dropped: reviewer's note that `title` + `aria-label` is redundant and has no keyboard tooltip (accepted by the plan).
- cost: stage=review harness=claude model=sonnet/medium time=48s usage=n/a

### 5. Fixes chosen and sent (2026-11-19)
- User chose: apply all (F1, F2, F3). Sent to dispatch ctx_4d7f77e24baf.

### 6. Fixes result (2026-11-19)
- STATUS: done. F1, F2, F3 fixed by one gpt-6-luna subagent (medium requested; runtime unverified). Files: AstronomyWidget.tsx (shrinkable label, title tooltip), scripts/test-renderer-browser.mjs (cluster-bounds assertion, redundant condition removed, wording updated).
- CHECKS: typecheck pass; `npm test -- astronomy-content-policy` pass (4 tests); `npm run test:renderer-browser` pass; `git diff --check` pass.
- Measured in the browser preview: at a 266px card the cluster and header right edges coincide (x=465px) and the three buttons are 24px each, within the header; the "Calculated" label is truncated to 28.66px. At 620px both edges are x=819px.
- OPEN ISSUES: none reported. Hover and focus-ring visuals were still not independently captured.
- cost: stage=fixes harness=codex model=gpt-6.1-terra/medium time=8m44s usage=+1% session (45%→46%), weekly +1% (60%→61%)

### 7. Completed (2026-11-19)
- Built: shared `AstronomyDetailsLink` header icon button (Astronomy at all three sizes with `ArrowUpRight` and label "Astronomy details"; Weather keeps `MoonStar` and "Astronomy"); bottom fade overlay removed; dead `disclosed`, `detailsAvailable`, `astronomyHasOmittedDetail` removed; header made shrink-safe at narrow widths; browser matrix and docs updated.
- Files changed: src/renderer/src/components/AstronomyDetailsLink.tsx (new); weather/WeatherAstronomy.tsx; weather/WeatherWidget.tsx; astronomy/AstronomyWidget.tsx; astronomy/astronomy-content-policy.ts and its test; scripts/test-renderer-browser.mjs; docs/widget-design-guidelines.md.
- Checks (final): typecheck pass; `npm test -- astronomy-content-policy` pass; `npm run test:renderer-browser` pass. Electron widget checks and hover/focus visuals not run.
- Review: 1 round (claude sonnet subagent), 3 findings, all applied; no re-review.
- Open issues: none reported. At a 266px card the "Calculated" label truncates to about 29px.
- Cost summary:
  - plan: claude sonnet/medium, time n/a, usage n/a
  - implement: codex gpt-6.1-terra/medium, 11m52s, +3% session
  - review: claude sonnet/medium subagent, 48s, usage n/a
  - fixes: codex gpt-6.1-terra/medium, 8m44s, +1% session, +1% weekly
  - totals: implement+fixes 20m36s; planned size M (4 phases, 8 files), actual 9 files.

<!-- run-log-end -->
