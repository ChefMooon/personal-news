---
name: saved-time-tooltip
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: sonnet/low
implementer: copilot mai-code-2 medium
dispatch: ctx_5d945e12ef75
created: 2026-11-26
phases: 2/2
size: S
files: 4
plan_time: 40s
plan_usage: n/a
impl_time: ~12m (fix round time n/a)
impl_usage: n/a
models: [copilot/mai-code-2, claude/sonnet]
---
# Plan: saved-time-tooltip

## Plan (approved)

**Summary:** Add one shared component, `SavedTimeLabel`, which renders the relative time inside the common Radix tooltip (`Tooltip`, `TooltipTrigger`, `TooltipContent`). The tooltip text comes from `formatAbsoluteTime(saved_at)`. Use it on the Saved Posts page and in the widget card, and remove the native `title` in the widget card. `RelativeTime` stays unchanged.

### Overview
| id | goal | files | steps | parallel_safe | effort | size |
|---|---|---|---|---|---|---|
| P1 | Create the shared `SavedTimeLabel` and a static-markup test | 2 | 3 | yes | low | S |
| P2 | Use it on the page and in the widget card, and drop the native `title` | 2 | 4 | no (needs P1) | low | S |

Size S · 2 phases · 4 files · 1 parallel_safe · longest chain P1→P2 · risk low (renderer-only; the one real risk is a nested interactive element inside the card's `<button>`)

### Verified facts
- `TooltipProvider` wraps the whole app at `src/renderer/src/App.tsx:44` (`delayDuration={120}`); the widget and the page are both covered, so no new provider is needed.
- `TooltipContent` in `src/renderer/src/components/ui/tooltip.tsx` renders through `TooltipPrimitive.Portal` with `z-[70]`, so the scrolling list (`SavedPostsList` uses `overflow-y-auto`) cannot clip it.
- Page usage: `SavedPosts.tsx:228-244` uses `Tooltip` + `TooltipTrigger asChild` + `TooltipContent`. The page time is at about line 932, in a `<span className="text-xs text-muted-foreground">`.
- Widget card: `SavedPostCard.tsx:~150-156` has a pill `div` with `title=` containing `<Clock/>` and `<span><RelativeTime/></span>`. The pill sits inside the card's main `<button>`, which closes at line ~157.
- `RelativeTime` is also used by `StaleWarning` and others. Do not change it.
- No existing test or fixture references `SavedPostCard`, the time pill or that `title`. Related: `SyncButton.test.tsx` (uses `renderToStaticMarkup` inside a `TooltipProvider`), `saved-posts/__tests__/tag-utils.test.ts`. Playwright is driven by `scripts/test-renderer-browser.mjs` (not checked for assertions on the time text).
- Docs: `CHANGELOG.md` exists (top entry 1.6.2; Unreleased convention not checked). `docs/ui-ux.md` mentions tooltips only for the toast close button (line 589). `docs/ARCHITECTURE.md` is absent. No DESIGN.md at the root or `docs/DESIGN.md`.

### Design decisions (UI spec)
- **Source:** No DESIGN.md. `docs/ui-ux.md` does not govern this change. No DESIGN.md phase is added because the change is too small (see Open questions). The source of truth is the existing `ui/tooltip.tsx` and the `PostTagEditor` usage.
- **Tokens:** No new tokens. The tooltip uses the existing styling in `TooltipContent`. The page keeps `text-xs text-muted-foreground`. The pill keeps its current classes.
- **Components:** Create `src/renderer/src/components/SavedTimeLabel.tsx`, next to `RelativeTime.tsx`. Props: `unixTimestamp: number`, `className?: string`, `focusable?: boolean` (default true). Reuse `RelativeTime`, `formatAbsoluteTime` and the common tooltip.
  ```tsx
  <Tooltip>
    <TooltipTrigger asChild>
      <span tabIndex={0} className={cn("cursor-default rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}>
        <RelativeTime unixTimestamp={unixTimestamp}/>
      </span>
    </TooltipTrigger>
    <TooltipContent>{formatAbsoluteTime(unixTimestamp)}</TooltipContent>
  </Tooltip>
  ```
  Check the focus-ring classes against `PostTagEditor` and the other ui components, and copy those.
- **Layout:** The trigger is an inline `span`, so layout does not change. In the card, keep `<Clock/>` and the pill container as they are; wrap only the text, and remove the pill's `title`.
- **States:** Hover opens the tooltip after 120 ms through the provider. Keyboard focus opens it on the page (Radix opens on focus), with a visible focus ring.
- **Interaction (card decision, proposal):** The trigger in the card lives inside the card `<button>`. A `tabIndex=0` span inside a button is nested-interactive content (axe failure, two tab stops, can swallow clicks). Choice: in the card use `focusable={false}` (hover only), and expose the full datetime to keyboard and screen-reader users through an `sr-only` span ("Saved <absolute time>") in the card. Put the `sr-only` span inside `SavedTimeLabel` when `focusable` is false so both phases stay consistent. Do not stop click propagation: the click must still bubble to the card button.
- **Accessibility:** Semantic elements first; add no `role`. Radix sets `aria-describedby`. Contrast comes from the existing tokens. No `title`, so there is no double tooltip.
- **Content:** The tooltip text is `formatAbsoluteTime(saved_at)`, the locale `toLocaleString()` output. The relative label is unchanged.

### P1: shared component
- depends_on: none
- Files: create `src/renderer/src/components/SavedTimeLabel.tsx` and `src/renderer/src/components/__tests__/SavedTimeLabel.test.tsx`
- Steps:
  1. Create the component per the spec, with the `focusable` prop. When `focusable` is false, the trigger span has no `tabIndex` and no ring.
  2. When `focusable` is false, render the `sr-only` absolute-time span.
  3. Write a test modeled on `SyncButton.test.tsx`: `renderToStaticMarkup` inside a `TooltipProvider`. Assert the markup contains the relative text, has no `title` attribute, and has `tabIndex="0"` only when `focusable` is true.
- Acceptance: The component renders the relative time. When `focusable` is true, the trigger is tabbable. The tooltip content is the output of `formatAbsoluteTime`. Static markup cannot show portal content, so test it by mocking or spying on `formatAbsoluteTime`, or by asserting the element tree.
- Checks: `npm test -- SavedTimeLabel`, `npm run typecheck`
- parallel_safe: yes · effort: low · docs: none
- ui: yes · UI check: In `npm run dev:renderer-browser`, tab to a time label and confirm the tooltip appears with a focus ring.

### P2: wire up both surfaces
- depends_on: P1
- Files: `src/renderer/src/routes/SavedPosts.tsx`, `src/renderer/src/modules/saved-posts/SavedPostCard.tsx`
- Steps:
  1. In `SavedPosts.tsx`, replace the `<RelativeTime unixTimestamp={post.saved_at} />` inside the span (about line 932) with `<SavedTimeLabel unixTimestamp={post.saved_at} className="text-xs text-muted-foreground" />`. Remove the wrapper span if it becomes redundant. Remove the `RelativeTime` import only if it is no longer used in that file.
  2. In `SavedPostCard.tsx`, delete `title={new Date(post.saved_at * 1000).toLocaleString()}` from the pill.
  3. Replace `<span><RelativeTime .../></span>` with `<SavedTimeLabel unixTimestamp={post.saved_at} focusable={false} />`. Remove the unused `RelativeTime` import.
  4. Add a CHANGELOG line under "Changed" only if an Unreleased section is the convention (check `CHANGELOG.md` first), for example "Saved Posts now shows the full date and time when you hover or focus the saved time."
- Acceptance: On the page, hovering or focusing the time shows the tooltip with the full local datetime. In the widget, hovering the pill shows the same tooltip and no native tooltip. Clicking the card still opens the post. The card has no nested focusable element, and the absolute time is available to screen readers.
- Checks: `npm run typecheck`, `npm test -- saved-posts`, `npm test -- SavedTimeLabel`
- parallel_safe: no · effort: low · docs: CHANGELOG.md (exists); no ARCHITECTURE.md or DESIGN.md to update
- ui: yes · UI check: In `dev:renderer-browser`, hover the page time and the widget pill. Hover a pill near the widget edge to confirm the tooltip is not clipped. Tab through the page and confirm the time is reachable.

### Acceptance criteria (overall)
- The page time and the widget pill both show the common tooltip with the full `toLocaleString()` datetime.
- No `title` remains on the saved-time pill.
- The page time is keyboard reachable. In the card, the absolute time is available to keyboard and screen-reader users without nesting a focusable element.
- `RelativeTime` and `StaleWarning` are unchanged.
- Typecheck, tests and the renderer-browser checks pass.

### Checks (overall)
- `npm run typecheck` passes with no errors.
- `npm test -- SavedTimeLabel` and `npm test -- saved-posts` pass.
- `npm run test:renderer-browser` passes. The Saved Posts route and the dashboard smoke checks must be green.
- Manual: `npm run dev:renderer-browser`, then hover and Tab as described in the UI checks.

### Risks and open questions
- Nested interactive in the card: the widget pill shows the tooltip on hover only, with `sr-only` text for assistive tech. The alternative is restructuring the card so the time is not inside the button, a larger change outside this scope. (User approved the plan with this choice.)
- `renderToStaticMarkup` cannot show portal tooltip content, so the P1 test asserts structure, not hover behavior.
- No DESIGN.md exists and `docs/ui-ux.md` does not cover non-toast tooltips. No DESIGN.md phase is added.
- `scripts/test-renderer-browser.mjs` was not read. It might assert on the time text or the pill `title`.
- Whether `CHANGELOG.md` uses an Unreleased section is unconfirmed.

### Out of scope / do not touch
- `RelativeTime.tsx`, `StaleWarning.tsx`, `lib/time.ts` and its date format.
- Other `title=` attributes, for example in `SavedPostItemActions.tsx` and `SavedPostsWidget.tsx`.
- Other widgets' timestamps.
- Main process and IPC code.
- Commits.

## Run log

### 1. Planned (2026-11-26)
- Planner: Claude sonnet, low effort (native subagent). No scouts.
- plan_time: 40s
- plan_usage: n/a (usage probe not run)

### 2. Implementer started (2026-11-26)
- Requested: copilot, model `mai-code-2`, reasoning effort medium (typed by the user on the harness card; settings default for simple plans is copilot `mai-code-2-flash`). Dispatch `ctx_5d945e12ef75`, terminal `term_ae4e8830-2032-48f4-a64c-e63d49dfe0d2`.
- Pre-start usage: n/a (Copilot has no usage entry).

### 3. Implementer report (2026-11-26)
- STATUS: done. PHASES: P1 and P2 passed via four `mai-code-2` low subagent tasks (two bounded fixes: cursor class, sr-only exact text).
- FILES CHANGED: `components/SavedTimeLabel.tsx` (new), `components/__tests__/SavedTimeLabel.test.tsx` (new), `routes/SavedPosts.tsx`, `modules/saved-posts/SavedPostCard.tsx`.
- CHECKS RUN: `npm run typecheck` pass; `npm test -- SavedTimeLabel` 3/3; `npm test -- saved-posts` 10/10; `npm run test:renderer-browser` pass (6 dashboards x 3 sizes x 4 projections).
- DEVIATIONS: no CHANGELOG entry (no Unreleased section); sr-only text is a sibling of the trigger.
- OPEN ISSUES: none.
- MODELS: orchestrator `mai-code-2` medium; subagents `mai-code-2` low.
- cost: stage=implement harness=copilot model=mai-code-2/medium time=~12m (Orca dispatch 16:17:44 to 16:29:43Z; timezone mix, approximate) usage=n/a. Orca's launch record shows no effective model, because Copilot was started in a terminal.

### 4. Review round 1 (2026-11-26)
- Reviewer: Claude sonnet `orc-phase-verifier` subagent, medium effort. VERDICT: clean. Both phases passed.
- Reviewer ran: `npm run typecheck` pass; `npm test -- SavedTimeLabel saved-posts` 13/13 pass. Not run by the reviewer: `test:renderer-browser` and a visual or hover check (relied on the implementer's report).
- Findings (all minor): M1 the sr-only "Saved <absolute>" text is announced after the relative text, so it reads redundantly (`SavedTimeLabel.tsx:42`); M2 `cursor-default` on both surfaces is harmless, so it was dropped from the list; M3 the tooltip-content test reads the element tree and is brittle (`SavedTimeLabel.test.tsx:44-47`).
- cost: stage=review harness=claude model=sonnet/medium time=~24s usage=n/a

### 5. Fixes chosen and sent (2026-11-26)
- User chose: apply all (M1, M2). M1 handled by dropping the "Saved " prefix from the sr-only text (my choice of the reviewer's two options). Sent to dispatch `ctx_5d945e12ef75`.

### 6. Fixes result (2026-11-26)
- STATUS: done. M1 fixed (sr-only prefix removed); M2 fixed (formatter spy and call assertion replace element-tree indexing). Files: `SavedTimeLabel.tsx`, `SavedTimeLabel.test.tsx`.
- CHECKS RUN: typecheck pass; `npm test -- SavedTimeLabel` 3/3; `npm test -- saved-posts` 10/10. DEVIATIONS: none. OPEN ISSUES: none. MODELS: `mai-code-2` medium, no subagents.
- cost: stage=fixes harness=copilot model=mai-code-2/medium time=n/a usage=n/a

### 7. Completed (2026-11-26)
- Built: shared `SavedTimeLabel` (common Radix tooltip with the full datetime), used on the Saved Posts page (keyboard-focusable) and in the widget card (hover-only, sr-only absolute time, native `title` removed).
- Files: `components/SavedTimeLabel.tsx` (new), `components/__tests__/SavedTimeLabel.test.tsx` (new), `routes/SavedPosts.tsx`, `modules/saved-posts/SavedPostCard.tsx`.
- Checks (implementer-reported): typecheck pass; `npm test -- SavedTimeLabel` 3/3; `npm test -- saved-posts` 10/10; `npm run test:renderer-browser` pass (before the fix round). The reviewer reran typecheck and tests (13/13) before the fixes.
- Review: one round, clean (3 minor findings). M1 and M2 applied; the third finding was dropped as harmless. No re-review of the fixes.
- Open issues: none. Docs: no CHANGELOG entry (no Unreleased section).
- Cost summary:
  - plan: sonnet/low native, 40s, usage n/a
  - implement: copilot mai-code-2/medium, ~12m, usage n/a
  - review: claude sonnet/medium subagent, ~24s, usage n/a
  - fixes: copilot mai-code-2/medium, time n/a, usage n/a
  - Total: about 13m of recorded time. Plan size S.

<!-- run-log-end -->
