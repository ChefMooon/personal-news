---
name: feature-screenshots
type: orc-plan
status: COMPLETE
source_brainstorm: none
planner: owner-approved/n-a
implementer: none
dispatch: none
created: 2026-12-02
phases: 1/1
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

### 2. Implemented and reviewed (2026-12-02)

The capture mode uses synthetic browser fixtures and a frozen clock. The five feature PNGs are 1680 × 1300; the existing Dashboard image is reused. The implementer reported page readiness, light theme, image inspection, link and dimension checks, a passing renderer browser matrix and typecheck, repeatable Sports and Astronomy captures, and capture process cleanup with port 4175 free. The final Astronomy capture was also reported byte-identical on repeat, with syntax and diff checks passing; it uses the normal empty Planets state and one synthetic event.

One independent reviewer made three passes:

1. `ctx_f34f2dd5509e` — fixes needed: capture-only DOM changes and zoom, a clipped Sports game card, and an undocumented capture command. The reviewer inspected the eight product paths and five PNGs and independently passed typecheck; readiness, repeatability, browser checks and cleanup had not been independently verified. The implementer replaced the layout manipulation with synthetic fixtures, documented the command and recaptured Sports and Astronomy, reporting those checks passed.
2. `ctx_c65b0aeaf645` — fixes needed: the previous issues were resolved, but Astronomy omitted its heading and clipped snapshot metadata. The reviewer independently passed `git diff --check`; the owner approved a targeted correction, and the implementer recaptured at the top at native scale and reported readiness, dimensions, repeatability, syntax and diff checks, and cleanup.
3. `ctx_2fd3c89f5d2d` — clean: the reviewer inspected the final Astronomy image, capture diff, renderer empty state and scope, and independently passed `git diff --check`. Capture reruns, readiness, browser matrix, typecheck and cleanup for the revised capture remain implementer-reported rather than independently rerun by this reviewer.

The coordinator inspected the PNGs and the owner accepted all five. Automatic finalization was ineligible because the checkout resolves `core.hooksPath` to `C:/Users/justi/.config/git/hooks`, and the pilot does not establish candidate staging effects with a custom hooks path; no automatic finalization command was run and no commit failure is implied. The owner approved a scoped manual local commit on main with existing hooks enabled, followed by coordinator verification and worker release.

<!-- run-log-end -->
