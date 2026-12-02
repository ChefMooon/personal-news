---
name: saved-posts-card-polish
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: gpt-6.1-terra/medium
implementer: codex gpt-6.1-terra medium
dispatch: ctx_04cef6494bbc
created: 2026-11-26
phases: 3/3
impl_time: n/a
impl_usage: +10% session (codex)
models: [codex/gpt-6.1-terra, codex/gpt-6-luna]
size: M
files: 6
plan_time: 1m47s
plan_usage: +0% session (approx.)
---
# Plan: saved-posts-card-polish

## Plan (approved)

### Summary
Polish Saved Posts route cards with accessible selection, safe display-only body links, inline notes, viewed styling, and shared action tooltips. Preserve stored content, existing menu editing, metadata, tags, and the dashboard widget.

### Overview
| ID | Goal | Files | Steps | parallel_safe | Effort | Size |
| --- | --- | ---: | ---: | --- | --- | --- |
| P1 | Shared tooltips on card actions | 1 | 2 | no | low | S |
| P2 | Route card interactions and display | 3 | 4 | no | medium | M |
| P3 | Focused browser coverage and guide | 2 | 2 | no | medium | S |

Size M · 3 phases · 6 files · 0 parallel_safe · longest chain P1 → P2 → P3 · risk medium (interactive note persistence and external-link boundaries).

### Design decisions
- Keep the native checkbox, styled with semantic tokens and a larger label hit area; its native keyboard and checked semantics avoid a new shared component.
- **UI spec — Source:** `docs/ui-ux.md`, desktop Electron, Tailwind v4 and theme variables in `src/renderer/src/assets/main.css`. The guide says “color is never the only status signal” and normal text maintains “WCAG AA contrast of at least 4.5:1”; it requires graceful reflow at window widths.
- **Tokens and theme:** Use existing background, card, muted, foreground, border, primary, accent, input and ring tokens in both light and dark. No hard-coded colors. **Proposal:** viewed cards use `bg-muted/20`, with selected `bg-primary/10` taking precedence; keep existing dimmed title and green checked icon, which provide non-color semantics via `aria-pressed` and accessible name. Alternative: attenuate the border; surface is more visible without changing separator structure.
- **Components:** reuse `Tooltip`, `TooltipTrigger`, `TooltipContent` from `components/ui/tooltip.tsx`, provider in App, Button and lucide-react icons. The three existing card actions and note edit are icon buttons with tooltips and accessible names; “Add note”, “Save note”, and “Cancel” are text actions. Existing menu editor remains separate. No dependency. **Proposal:** note callout uses `border-l-2 border-primary/50 bg-muted/30` and a PencilLine edit icon; alternative is a plain tinted block, but the border makes its purpose clearer.
- **Layout and sizes:** preserve card layout and tag/metadata placement. At minimum 900×600 and typical 1280×800, allow body and note text to wrap, `min-w-0` on text, and controls to remain reachable; no new breakpoint or mobile layout. Use an approximately 24×24 checkbox hit area with a 16×16 input, without a new fixed color.
- **States:** unchecked checkbox uses input/background and border; checked uses primary and visible check; hover uses accent where supported; focus-visible gets ring-2 ring-ring with offset. Viewed state retains title and icon. Note read state displays `Note: ` plus full selectable text; absent note displays Add note. Editing presents a labeled multiline field initialized from the current note, Save note and Cancel. While saving, disable both actions and field and show “Saving…”; on error retain draft, show an accessible field-associated error with retry instruction, and leave edit mode open. Empty or whitespace-only save sends null. Successful save refreshes route data and returns to read state; Cancel or Escape discards draft and returns focus to the initiating control. Do not let incoming refresh overwrite an active draft.
- **Interaction:** Tab follows checkbox, title, body links, note trigger/editor, tags, card action icons; native Enter/Space activate controls. Body link buttons invoke the shell directly and do not mark the post viewed. Tooltips show on hover and keyboard focus. Preserve existing menu/dialog behavior and focus handling; no new overlay, search, or destructive confirmation.
- **Accessibility:** target WCAG AA: normal text 4.5:1; large text, controls and focus boundaries 3:1; visible keyboard focus, explicit labels for all controls, semantic input and buttons, field-associated errors announced with alert, status announced, no color-only status, reflow/zoom and reduced motion respected. Avoid motion or use existing named-property transitions; restrict hover-only decoration to hover-capable pointers.
- **Content:** “Add note”, “Edit note”, “Save note”, “Cancel”, “Saving…”, and “Could not save note. Try again.” Match existing toast handling for shell errors. Preserve the `Note: <text>` exact accessible/text content used by the browser route check, with the edit button outside that text element.
- **Body parsing:** render plain text as React text, preserve whitespace/newlines and punctuation; hide standalone `pic.twitter.com/...` tokens (including protocol-prefixed versions) only in display. Recognize only valid `http:`/`https:` URL tokens, trim trailing sentence punctuation from the clickable part and retain it as text; malformed tokens remain text. No HTML injection, no anchor href, no persisted change. A pure route-local module enables focused deterministic parsing tests.

### Phases

#### P1 — Action tooltips
Goal: replace only the three native card action titles with shared tooltips.  
depends_on: none  
files owned (modify): `src/renderer/src/modules/saved-posts/SavedPostItemActions.tsx`  
ripple tests: none identified (no title selectors found).  
Steps: (1) Wrap trigger, viewed toggle and peek button using TooltipTrigger asChild and TooltipContent, preserving button refs, existing aria-labels, pressed state, event behavior and dynamic viewed copy. (2) Remove those three `title` attributes and verify menu positioning/focus and tooltip focus behavior.  
Acceptance: all three tooltips appear on hover and keyboard focus in light/dark; labels and viewed state remain accessible; menu and peek behavior unchanged, visible focus retained.  
Checks: `npm run typecheck`; preview Saved Posts at 900×600 and 1280×800 in light/dark, exercise Tab, tooltips, menu and peek; record visual check not run if unavailable.  
parallel_safe: no; effort: low; docs: none; ui: yes.

#### P2 — Card display and note editing
Goal: implement the scoped route card changes.  
depends_on: P1  
files owned (modify): `src/renderer/src/routes/SavedPosts.tsx`; (create): `src/renderer/src/modules/saved-posts/body-display.ts`, `src/renderer/src/modules/saved-posts/body-display.test.ts`.  
ripple tests: `scripts/test-renderer-browser.mjs` route exact note text must remain selectable; owned by P3 for expanded behavior checks. `scripts/test-local-test-data.mjs` lines 1007–1027 target the dashboard widget, not this route; lines 1628–1633 check clearing globally, so preserve them unchanged and run the focused widget scenario.  
Steps: (1) Implement and unit-test pure body tokenization per design, including multiple URLs, punctuation, newlines, invalid schemes, hidden photo tokens, and unchanged input. Render as text and labeled buttons invoking `SHELL_OPEN_EXTERNAL` with caught errors. (2) Style native checkbox and viewed card per UI spec, preserving selected precedence and existing labels. (3) Add a per-card inline note editor, saving trimmed note or null via existing `REDDIT_UPDATE_SAVED_POST_NOTE`, checking `IpcMutationResult.ok`, refreshing with `handleSavedPostMutation`, retaining draft on failure, supporting cancel/Escape and focus return. Keep menu editor and tags untouched. (4) Ensure displayed note retains exact `Note: Synthetic note: revisit this example.` text in one element without truncating selectable content; do not modify DB, IPC contracts or source content.  
Acceptance: checkbox and viewed states are clear and accessible; body URLs open through shell only, photo tokens are hidden only visually, punctuation and line breaks survive; note add/edit/clear/cancel, pending and failure states work with keyboard, retain input on error and do not change tags. All controls have accessible names, visible focus and token-based light/dark styling. Metadata and tags retain their behavior.  
Checks: `npm test -- body-display.test.ts`; `npm run typecheck`; preview at 900×600 and 1280×800 light/dark, exercise checkbox, links, viewed, note add/edit/clear/cancel/failure and keyboard/focus; record visual or failure simulation gaps explicitly.  
parallel_safe: no; effort: medium; docs: `docs/ui-ux.md` section 6.2 (P3); ui: yes.

#### P3 — Browser regression and guide
Goal: cover the new route interactions and keep the existing guide accurate.  
depends_on: P2  
files owned (modify): `scripts/test-renderer-browser.mjs`, `docs/ui-ux.md` section 6.2.  
ripple tests: route exact-note selector in `scripts/test-renderer-browser.mjs`; dashboard note selectors in `scripts/test-local-test-data.mjs` remain unchanged as described in P2.  
Steps: (1) Add focused semantic browser scenario to the existing renderer browser harness for checkbox, viewed toggle, note edit/save/cancel and keyboard focus, links and hidden photo token, preserving the existing exact note assertion; use deterministic fixture/API behavior and verify mutation failure where the shim supports it, otherwise report the gap. (2) Update only section 6.2 with concise current route card behavior.  
Acceptance: tests verify user-visible behavior and no regressions to existing route note selector; guide accurately describes scoped changes; keyboard focus and accessible names are exercised.  
Checks: `npm run test:renderer-browser`; `npm run test:local-test-data -- --widget saved_posts`; preview at 900×600 and 1280×800 light/dark and record visual check not run if unavailable.  
parallel_safe: no; effort: medium; docs: `docs/ui-ux.md` section 6.2; ui: yes.

### Acceptance criteria (overall)
- Saved Posts route shows an accessible checkbox, shell-opened HTTP(S) body links, display-only hidden photo tokens, inline editable notes, stronger viewed surface and shared tooltips on the three card icon actions.
- Stored bodies are unchanged; note IPC is the existing one; the menu editor remains; tag pills, metadata, header controls, analytics, filters and dashboard widget are unchanged.
- Typecheck, focused tests and browser scenarios pass; card states are inspected in browser preview in both themes and at the stated sizes, with any unperformed checks reported.

### Checks (overall)
- `npm run typecheck` and `npm run lint:check`: both succeed.
- `npm test -- body-display.test.ts`: parser cases pass using Electron's test runtime.
- `npm run test:renderer-browser`: all existing matrix and new route scenarios pass.
- `npm run test:local-test-data -- --widget saved_posts`: focused Electron widget integration passes without production data.
- `npm run dev:renderer-browser`: inspect `http://127.0.0.1:4175/` for listed states, sizes, themes and keyboard paths. Report any unrun check and reason; no check was executed during planning.

### Risks and open questions
- Browser shim support for saving notes, observing shell calls and injecting failures was not verified; add deterministic support only if necessary and report any extra file as a scope/count adjustment. Real external browser launch and live data remain unverified by the synthetic preview; Electron focused test validates fixture integration, not a real external launch.
- Note editing in two surfaces can race if an external refresh changes a note during a draft; retain the draft, and report any unresolved concurrent edit issue rather than silently discarding input.
- No open design questions. Callout and viewed surfaces above are labeled proposals for review.

### Out of scope / do not touch
Header tooltips, filters, analytics, tags and metadata; IPC/shared contracts, main process, database, dashboard widget, unrelated files, dependencies, release and git operations.

## Run log
### 1. Planned (2026-11-26)
- Planner: gpt-6.1-terra/medium (Orca worker, no scouts; UI scout haiku in coordinator)
- plan_time: 1m47s
- plan_usage: +0% session on Codex (approximate)

### 2. Implementer started (2026-11-26)
- codex gpt-6.1-terra medium (user pick), dispatch ctx_04cef6494bbc; pre-start usage codex session 7%, weekly 33%

### 3. Implementer report (2026-11-26)
- STATUS partial: 3 phases done via Luna subagents (P1 low, P2/P3 medium); typecheck, lint, unit (857), renderer-browser, local-test-data saved_posts all pass. Not done: interactive preview checks for tooltips, menu, peek, all note states; real external link launch. Open: concurrent note edit can overwrite on save. Extra file scripts/renderer-browser-api.mjs (shim, allowed).
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=n/a usage=+10% session

### 4. Review round 1 (2026-11-26)
- Reviewer: orc-phase-verifier (claude sonnet, medium). Verdict: partial. typecheck and body-display test pass; visual checks unverified.
- Findings: F1 note editor not focused on open (SavedPosts.tsx ~116-160); F2 browser test presses Tab and masks F1, and lacks Escape/clear/Saving coverage; F3 no focus return to textarea after !ok failure; F4 body-display.ts:26-28 `http:foo` becomes a link (require https?://), add tests; F5 extra tests for parens/quotes/uppercase scheme.
- Dropped: double-space cosmetic, handleSavedPostMutation extra refetch (acceptable), known concurrent-edit limitation.

### 5. Fixes applied, final summary (2026-11-26)
- Fixes F1-F5 applied (dispatch ctx_7dc4f472ae2a, all done): editor focus on open and after failure, test coverage for Escape/clear/Saving, http(s):// prefix required, extra parser cases. typecheck, body-display test, test:renderer-browser pass; lint 0 errors.
- cost: stage=fixes harness=codex model=gpt-6.1-terra/medium time=n/a usage=+3% session
- Cost summary: plan 1m47s (gpt-6.1-terra/medium); implement codex +10% session, ~29m; review claude sonnet/medium subagent (usage n/a); fixes codex +3% session. Size M.
- Open: interactive preview checks (tooltip hover/focus, menu, peek, real external link launch) not performed.

### 6. Completed (2026-11-26)
Completion date recorded retrospectively on 2026-12-02 from the fixes and final summary, including the recorded preview gaps above; recorded open issues remain unchanged.

<!-- run-log-end -->
