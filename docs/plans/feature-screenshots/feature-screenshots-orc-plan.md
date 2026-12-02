---
name: feature-screenshots
type: orc-plan
status: APPROVED
source_brainstorm: none
planner: owner-approved/n-a
implementer: none
dispatch: none
created: 2026-12-02
phases: 0/1
size: M
files: 8
plan_time: n/a
plan_usage: n/a
---

# Plan: feature-screenshots

## Plan (approved)

### Personal News feature screenshot plan

**Overview:** M; 8 product files; 1 phase. Aligned with the vision; not listed in current strategy.

**Preparation.** Create and locally commit only the approved plan at `docs/plans/feature-screenshots/feature-screenshots-orc-plan.md` on `main`. The pilot needs this tracked plan and a clean baseline. The deployment registry does not list Personal News. Commits stay local.

### Phase 1: Feature screenshots

**One phase.** Reuse the checked-in Dashboard screenshot. Capture YouTube, Saved Posts, Sports, Astronomy details and Script Manager with existing browser fixtures, a mocked API, synthetic content, frozen time and a 1680 × 1300 light viewport. Use a separate feature capture mode and preserve existing Dashboard output. Exclude deprecated Reddit Digest. Settings is configuration, and Weather and Radio have no standalone pages.

**Approved product paths**

- `scripts/capture-readme-screenshots.mjs` (feature mode and any additional synthetic fixture data inline)
- `docs/images/youtube-light.png`
- `docs/images/saved-posts-light.png`
- `docs/images/sports-light.png`
- `docs/images/astronomy-light.png`
- `docs/images/scripts-light.png`
- `docs/screenshots.md` (all six pages, descriptive headings and alt text, relative paths)
- `README.md` (More screenshots immediately below the unchanged main image)

**Acceptance.** Check each page reached readiness in the browser. Inspect all captures for content, light theme, clipping and overlays. Verify links and PNG dimensions, run the focused browser checks and typecheck, and confirm the capture processes stopped. If additional product paths are needed, pause before changing them.

**Docs:** Update `docs/screenshots.md` and `README.md` as specified above.

**Wrap-up.** Show the images for inspection and obtain a clean independent final review covering the final product diff. Keep review and fix choices manual. Run opt-in automatic wrap-up only when all pilot checks pass. Commit the scoped changes locally, then release only settled workers from the run. No push.

## Run log

### 1. Planned (2026-12-02)

Owner-approved text; planner and effort n/a; plan_time n/a; plan_usage n/a; scouts n/a.

<!-- run-log-end -->
