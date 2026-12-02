---
name: themed-update-toast
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: sonnet/high
implementer: codex gpt-6.1-terra/medium
dispatch: ctx_da48837445bc
impl_time: ~32m38s
impl_usage: +7% session, +1% weekly (implement); fixes +1% session, +1% weekly
models: [codex/gpt-6.1-terra, codex/gpt-6-luna]
created: 2026-11-19
phases: 6/6
size: M
files: 10
plan_time: ~5m50s
plan_usage: n/a
---

# Plan: themed-update-toast

## Plan (approved)

Approved with the planner's defaults for all seven open decisions (dark `--primary` 66%, primary error tile, visible "Update error" title, only the install-requested toast converted in Settings, close tooltip kept with z-index override, no `docs/DESIGN.md` (cite `docs/ui-ux.md`), "available" toast included).

### Summary
Five update-toast call sites in `App.tsx` become one themed `UpdateToast` component shown through Sonner's `toast.custom`. It uses `Card`, `Button` and `Tooltip` with theme tokens and a primary icon tile; no green and no left accent. The `.update-toast` CSS is removed and the two browser test scripts are updated. A screenshot and contrast capture script and a short docs update are added.

### Overview

| id | goal | files | steps | parallel_safe | effort | size |
|---|---|---|---|---|---|---|
| P1 | `UpdateToast` component, `showUpdateToast` helper and unit test (ui) | 2 | 7 | yes | medium | S |
| P2 | Migrate the App and Settings call sites (ui) | 2 | 8 | no (needs P1) | medium | S |
| P3 | CSS: delete `.update-toast`, add stacking rule, tweak dark `--primary` (ui) | 1 | 4 | after P2 | low | S |
| P4 | Update notifications test, add capture script and npm script (ui) | 3 | 7 | after P2 | medium | M |
| P5 | Docs: `ui-ux.md` §10/§11 and `PLAYWRIGHT-HARNESS.md` | 2 | 3 | after P1 | low | S |
| P6 | Validation and screenshots (ui) | 0 | 6 | no | medium | S |

`Size M · 6 phases · 10 files · 3 parallel_safe (P1, P3, P5) · longest chain P1 → P2 → P4 → P6 · risk medium (stacked custom toasts, dark-theme contrast, tests tied to DOM shape)`

Note: P3 must not merge before P2 (deleting the CSS would break the old call sites).

### Design decisions

Sonner 2.0.7 behavior verified in `node_modules`:
- `toast.custom((id) => JSX, data)` returns the id; `duration`, `className`, `id` are honored.
- A custom toast is unstyled (`data-styled="false"`): no Sonner padding/background/width. It keeps its `<li>`, swipe handling and stack position.
- No built-in close button for custom toasts: the component renders its own, calling `toast.dismiss(id)`.
- Announcements come from the container's polite live region: add no `role="alert"`.
- `richColors` only affects typed toasts, so the green card cannot return and other toasts are unaffected.
- Sonner's collapsed-stack fade rule skips unstyled toasts, so P3 adds an equivalent.

Decisions:
1. **Component.** New `src/renderer/src/components/UpdateToast.tsx` exports `UpdateToast`, `showUpdateToast(opts): string|number` and `TOAST_CLOSE_LABEL = "Close notification"`. Shared by App and Settings. `showUpdateToast` calls `toast.custom((id) => <UpdateToast id={id} .../>, { duration, className: "w-[min(420px,calc(100vw-1.5rem))]" })`.
2. **Icons** (lucide-react, one library, no new dependency): available `Download`, ready `PackageCheck`, install-requested `RefreshCw`, up-to-date `CircleCheck`, error `TriangleAlert`.
3. **Design reference (proposal, approved).** No `docs/DESIGN.md`; cite `docs/ui-ux.md` §1, §9, §10, §11.
4. **Dark contrast (proposal, approved).** White on dark `--primary` (`239 84% 67%`) is 4.43:1 (fails). Change only dark `--primary` to `239 84% 66%` (4.66:1); leave `--ring`. "See what's new" link uses `text-card-foreground` underlined, never `text-primary`. Other pairs: `muted-foreground` on card 5.35 dark / 6.86 light; `card-foreground` on card 14.65 dark.
5. **Error accent (approved).** Same primary tile with `TriangleAlert`; no destructive tile (dark destructive on card is 1.79:1).
6. **Error title (approved).** Visible title "Update error"; message as body.
7. **Pending state.** "Install and restart" is disabled with a `Loader2` spinner (`motion-safe:animate-spin`) and `aria-busy` while the IPC call runs; accessible name unchanged. On success App dismisses the ready toast (unchanged). On failure the ready toast stays so the user can retry, and an error toast appears (small behavior change; note in PR).
8. **Tooltip.** `<Toaster>` renders outside `<TooltipProvider>`; the component wraps its close button in its own `<TooltipProvider delayDuration={120}>`. Sonner's list is `z-index: 999999999` and shared `TooltipContent` is `z-[70]`, so pass `className="z-[2147483647]"` with an explanatory comment. Tooltip text "Close". Fallback: drop the tooltip, keep `aria-label`.
9. **Settings.tsx:1674.** Convert only `toast.info("Install and restart requested.")` to `showUpdateToast({ kind: "install-requested", ... })`. Leave Settings' two plain `toast.error` calls.
10. **Test hook.** Card gets `data-update-toast="<kind>"` instead of the `update-toast` class. Keep accessible names/structure: Sonner `<li>` listitem, title text, button "Install and restart", button "See what's new".

#### UI spec
- **Source.** `docs/ui-ux.md` §1 (density, non-intrusive), §9 (shadcn Card/Button), §10 (non-blocking toasts), §11 (labeled container, close label, color not sole signal, 4.5:1, 14px body). Platform: desktop (Electron); Tailwind + shadcn.
- **Tokens and theme.** Card root `bg-card text-card-foreground border`, `rounded-lg`, `shadow-lg` (override `shadow-sm`). Body `text-muted-foreground`; link `text-card-foreground`; icon tile `bg-primary text-primary-foreground`; Install = `Button` default; close = ghost icon, `text-muted-foreground`, `hover:text-foreground`. No raw hex, no green/emerald classes; only literals are the z-index override and width expression.
- **Components.** Reuse `Card`, `Button` (default for Install; `link` variant overridden to `text-card-foreground h-auto p-0`; `ghost` icon for close), `Tooltip*`, `TooltipProvider`. Icons from lucide-react. Close is icon-first (X + tooltip + aria-label). "Install and restart" stays text (primary/ambiguous).
- **Layout and sizes.** `<li>` width `min(420px, 100vw − 1.5rem)`; Sonner's ≤600px rule gives ~328px at 360px (tests expect ≤336). Card `w-full p-4 flex items-start gap-3`; icon tile `size-8 rounded-md`, 16px glyph; text column `min-w-0 flex-1 break-words`; title `text-sm font-semibold leading-snug`; body `mt-1 text-sm leading-relaxed text-muted-foreground`; actions `mt-3 flex flex-wrap items-center gap-x-3 gap-y-2` (primary `Button size="sm"` first, then link); close `size-8`. Concentric radii (card 8px, tile/buttons 6px). Long text wraps with `[overflow-wrap:anywhere]`.
- **States.** Button hover `bg-primary/90`, focus `ring-2 ring-ring`, disabled/pending opacity 50 + spinner. Link hover underline, focus ring. Close hover `bg-accent`. Only named-property transitions (`transition-colors`), never `all`. Error state = icon + title, not color.
- **Interaction.** Tab order: `<li>` (tabindex 0), Install, link, close. Enter/Space activate. Tooltip opens on keyboard focus; Escape closes. Close calls `toast.dismiss(id)`. Swipe still works. Announced by the container's polite live region.
- **Accessibility.** Text ≥4.5:1 (asserted by pixel readback), icon/tile ≥3:1. Names: "Install and restart", "See what's new", "Close notification". Icons `aria-hidden`. Reduced motion via Sonner CSS; spinner `motion-safe:`.
- **Content.** Keep strings: "Update{ v} is available." / "Downloading in the background."; "Update{ v} is ready." / "Install now to restart on the latest version."; "Install and restart requested." + existing description; "You are already on the latest version." / "Current version: …"; errors: title "Update error" + message.
- **Polish.** One border, shadow for elevation, tokens only, one icon library.

### Phases

**P1: Component, helper, unit test** · `ui: yes` · depends_on: none · parallel_safe: yes · effort: medium
- Files (create): `src/renderer/src/components/UpdateToast.tsx`, `src/renderer/src/components/__tests__/UpdateToast.test.tsx`.
- Steps:
  1. Define `UpdateToastKind`, `UpdateToastOptions` (`{ kind, title, description?: ReactNode, action?: { label, onClick: () => void | Promise<void> }, link?: { label, onClick }, duration? }`) and `showUpdateToast` (decisions 1, 7). `UpdateToastProps` adds `id`.
  2. Render the layout from the UI spec; Card gets `data-update-toast={kind}`.
  3. Pending state: `try { await onClick() } finally { setPending(false) }`.
  4. Close button: `Button variant="ghost" size="icon"`, `aria-label={TOAST_CLOSE_LABEL}`, `onClick={() => toast.dismiss(id)}`, in a Tooltip with the z-index override.
  5. Link: `Button variant="link"` with class overrides, `type="button"`.
  6. Unit test: `vi.mock("sonner")`, `renderToStaticMarkup` per kind; assert title text, `aria-label="Close notification"`, `data-update-toast`, no `green`/`emerald` class, "See what's new" only when `link` given, "Install and restart" only when `action` given, error kind renders "Update error".
  7. Run typecheck and unit tests.
- Acceptance: compiles and renders standalone; only tokens and shared components; unit test passes.
- Checks: `npm run typecheck`; `npm test`.

**P2: Migrate call sites** · `ui: yes` · depends_on: P1 · parallel_safe: no · effort: medium
- Files (modify): `src/renderer/src/App.tsx`, `src/renderer/src/routes/Settings.tsx`.
- Steps (App.tsx):
  1. Import `showUpdateToast` and `TOAST_CLOSE_LABEL` (use for `closeButtonAriaLabel`). Keep `richColors` and `containerAriaLabel="Notifications"`.
  2. Available: `showUpdateToast({ kind: "available", title, description: "Downloading in the background." })`.
  3. Ready: keep `updateReadyToastVersionRef`, `readyNotes`/`readyVersion`/`hasReleaseNotesContent` logic. `updateReadyToastIdRef.current = showUpdateToast({ kind: "ready", title, description: readyText, duration: Infinity, action, link: hasNotes ? ... : undefined })`. Move the guarded `setWhatsNew` updater verbatim into `link.onClick`.
  4. Install `action.onClick` returns the promise chain; `.then` dismisses the ready toast and shows `kind: "install-requested"`; `.catch` shows `kind: "error"`; otherwise unchanged. Ready toast stays on failure.
  5. Convert up-to-date (`kind: "up-to-date"`) and error (`kind: "error"`).
  6. Remove every `className: "update-toast"` and the `classNames` entry.
  7. Do not change the dedupe key, `toast.dismiss` call sites or `UPDATES_*` IPC usage.
- Steps (Settings.tsx):
  8. Replace `toast.info("Install and restart requested.", ...)` at ~`:1674` with `showUpdateToast({ kind: "install-requested", ... })`, same description; add import.
- Acceptance: no `update-toast` string remains in `src/`; behavior unchanged apart from decision 7.
- Checks: `npm run typecheck`; `npm run lint:check`.

**P3: CSS** · `ui: yes` · depends_on: P2 · parallel_safe: yes (after P2) · effort: low
- Files (modify): `src/renderer/src/assets/main.css`.
- Steps:
  1. Delete the whole `.update-toast` block (~lines 78-140).
  2. Add a commented rule mirroring Sonner's styled stacking rule for custom toasts: `[data-sonner-toast][data-styled="false"][data-expanded="false"][data-front="false"] > * { opacity: 0; }` (confirm the exact selector in validation).
  3. Dark `--primary: 239 84% 66%`; leave `--ring` and everything else.
  4. Verify collapsed and expanded stacks in validation; if the rule misfires, move the card chrome onto the `<li>` and record it in the PR.
- Acceptance: no `.update-toast` CSS or new green; dark white-on-primary ≥4.5:1.
- Checks: build via preview; re-run P4's scripts.

**P4: Browser scripts and capture** · `ui: yes` · depends_on: P2 · parallel_safe: yes (after P2) · effort: medium
- Files: modify `scripts/test-update-notifications-browser.mjs`, `package.json`; create `scripts/capture-update-toasts.mjs`.
- Steps:
  1. In `test-update-notifications-browser.mjs`: replace `classList.contains("update-toast")` with a `[data-update-toast]` check; read the light-theme card-token and "not rich error background" (`rgb(255, 240, 240)`) checks from the Card via `getComputedStyle`, not the `li`; keep `initialWidth <= 420` and `narrowNoticeWidth <= 336` on the `li` and the `scrollWidth <= clientWidth` long-error check; add assertions that "Close notification" exists and dismisses a toast, and that Install can't be clicked twice while pending (`installCalls === 1`); keep the "Install and restart requested." text check.
  2. Create `scripts/capture-update-toasts.mjs` following the existing pattern (Vite `createServer` with `vite.renderer-browser.config.mts`, port 0, Playwright chromium, `window.api.invoke` override for `updates:installUpdate`/`updates:getStatus`, `__rendererBrowserEmit("updates:status", ...)`).
  3. For theme in `["dark","light"]` (fresh context with `colorScheme`, set `document.documentElement.dataset.theme`): show each kind alone (available `state:"available"`; ready `state:"downloaded"`, `downloadedReady:true` with release notes; install-requested via clicking Install through the overridden IPC; up-to-date `state:"not-available"`, `operationOrigin:"manual"`; error with a realistic message); wait for `data-mounted="true"` + ~600ms; screenshot the `li` clip padded 24px; dismiss via the close button. Also capture a 360px dark ready toast, a keyboard-focused state (Tab to Install) and a stacked ready + error toast.
  4. Contrast assertions via canvas pixel readback (1×1 canvas fill of the computed color, because Tailwind v4 may serialize `oklab()`/`color-mix()`): ≥4.5 for title, body, link and button text on their backgrounds; ≥3 for the icon on the tile.
  5. Output `artifacts/update-toasts/<timestamp>/{dark,light}-{available,ready,install-requested,up-to-date,error}.png` plus `dark-ready-narrow.png`, `dark-ready-focus.png`, `dark-stacked.png`; print absolute paths and the contrast table as JSON. `artifacts/` is gitignored.
  6. Add `"screenshot:update-toasts": "node scripts/capture-update-toasts.mjs"` to `package.json`.
  7. Run both scripts locally.
- Acceptance: `npm run test:update-notifications` passes; capture exits 0 and writes 13 PNGs.
- Checks: `npm run test:update-notifications`; `npm run screenshot:update-toasts`.

**P5: Docs** · `ui: no` · depends_on: P1 · parallel_safe: yes · effort: low
- Files (modify): `docs/ui-ux.md`, `scripts/PLAYWRIGHT-HARNESS.md`.
- Steps:
  1. §10: replace the auto-update bullet: toasts are a custom themed card via Sonner's `toast.custom`, using Card/Button tokens, a primary icon tile and title, muted 14px body; the ready toast persists with "See what's new" and "Install and restart".
  2. §11: update toasts add an accessible close button with the "Close notification" label and tooltip; color is never the only signal; text ≥14px and ≥4.5:1; Sonner container label unchanged.
  3. `PLAYWRIGHT-HARNESS.md`: add `npm run screenshot:update-toasts` and its output folder; update any mention of the old class.
- Do not touch `CHANGELOG.md` (release-managed).
- Acceptance: docs match implemented behavior; §10/§11 edited only where the pattern changed.

**P6: Validation and screenshots** · `ui: yes` · depends_on: P2, P3, P4, P5 · parallel_safe: no · effort: medium
- Steps:
  1. Run `npm run typecheck`, `npm run lint:check`, `npm test`.
  2. Run `npm run test:update-notifications`, `npm run test:whats-new-browser`, `npm run test:renderer-browser`, `npm run screenshot:update-toasts`.
  3. Run `npm run test:whats-new` (Electron harness, needs a built app) if feasible; otherwise mark not run.
  4. Open the screenshots and check: follows tokens in dark and light with no green; no left accent or accent edge; icon + title visible, muted body ≥14px, link/button laid out as designed; close tooltip visible above the toast; focus ring visible; 360px layout wraps cleanly; stacked toasts legible.
  5. Confirm no console errors in the scripts' output.
  6. List the absolute screenshot paths for the user (under `artifacts/update-toasts/<ts>/`).
- If a Playwright browser is missing, report as unverified (`npx playwright install chromium` is the likely remedy, not checked).

### Acceptance criteria (overall)
- All five update toasts render through `toast.custom` as the themed card in every built-in theme, with no green or `richColors` styling.
- No left accent. Primary icon tile + title, muted body ≥14px, "See what's new" link when notes exist, primary "Install and restart" button, labeled close control.
- Contrast ≥4.5:1 for text and ≥3:1 for non-text (asserted by the capture script).
- Ready toast persists (`duration: Infinity`) and keeps its id, so `toast.dismiss` and the version-change dismiss logic work.
- What's-new dialog logic and install IPC with its error handling unchanged; container label "Notifications" and close label "Close notification" preserved.
- `.update-toast` CSS removed and nothing refers to it; `docs/ui-ux.md` §10/§11 updated.
- Screenshots of all toast kinds in dark and light saved under `artifacts/` and paths reported.
- Nothing outside the in-scope files touched.

### Checks (overall)
```
npm run typecheck
npm run lint:check
npm test
npm run test:update-notifications
npm run test:whats-new-browser
npm run test:renderer-browser
npm run screenshot:update-toasts
npm run test:whats-new        # Electron; may not be runnable
```
All must exit 0 with no `pageerror` and no API errors. The planner ran none of these; contrast numbers are computed, not rendered.

### Risks and open questions
- Stacked custom toasts may look wrong (P3/P4 test it; fallback: card chrome onto the `<li>`).
- Tooltip z-index depends on Sonner's current value (999999999).
- `scripts/test-whats-new.mjs` (Electron) relies on DOM order (`.last()`); unverified until run.
- Behavior change: the ready toast now stays visible after a failed install.
- Tailwind v4 color functions: contrast code must use pixel readback, not string parsing.
- Open questions resolved with the planner's defaults (approved): dark primary 66%; primary error tile; "Update error" title; only install-requested converted in Settings; keep close tooltip; skip `docs/DESIGN.md`; include the "available" toast.

### Out of scope / do not touch
- Update service, IPC, main process, `src/shared/ipc-types.ts`, `scripts/renderer-browser-api.mjs`.
- Toast position, stacking behavior and `richColors` for other toasts (tray hint, ntfy, widget errors, ThemeProvider toasts keep their styling).
- `WhatsNewDialog`, release notes logic, `CHANGELOG.md`, the Toaster `theme` prop.

## Run log

### 1. Planned (2026-11-19)
- Planner: sonnet, effort high (native subagent); UI scout: haiku (Explore)
- plan_time: ~5m50s (scout ~48s + planner ~5m)
- plan_usage: n/a (usage probe not taken)

### 2. Implementer started (2026-11-19)
- Harness codex, requested model gpt-6.1-terra / medium; dispatch ctx_da48837445bc (run run_466b3a51d091).
- Pre-start usage: codex session 9%, weekly 55%.

### 3. Implementer report (2026-11-19)
- STATUS: done. PHASES: P1-P6 each done by a gpt-6-luna subagent (P1, P2, P4, P6 medium; P3, P5 low), all reviewed by the orchestrator.
- FILES CHANGED: UpdateToast.tsx, UpdateToast.test.tsx, App.tsx, Settings.tsx, main.css, test-update-notifications-browser.mjs, capture-update-toasts.mjs, package.json, docs/ui-ux.md, scripts/PLAYWRIGHT-HARNESS.md (matches `git status`).
- CHECKS RUN: typecheck, lint:check (0 errors, 1321 warnings), npm test, test:update-notifications, test:whats-new-browser, test:renderer-browser, screenshot:update-toasts, test:whats-new (Electron), build, git diff --check: all pass.
- DEVIATIONS: P3 browser checks deferred until P4 existed, then passed.
- OPEN ISSUES: packaged Windows download/UAC/restart not tested.
- MODELS: worker reported actual runtime models/efforts as unverified (requested terra medium; luna subagents).
- SCREENSHOTS: artifacts/update-toasts/2026-11-19T14-45-28-658Z/ (16 PNGs).
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=~22m53s usage=+7% session, +1% weekly (approximate)

### 4. Review round 1 (2026-11-19)
- Reviewer: orc-phase-verifier subagent (claude sonnet), read-only. VERDICT: PASSED, minor notes only. No out-of-scope changes. It ran typecheck, `npm test -- UpdateToast` (6 passed) and `git diff --check`; it did not re-run lint, the browser suites, the Electron harness or build. It viewed 6 screenshots and saw no left accent, clipping or contrast problems; `dark-close-tooltip-focus.png` and `dark-stack-hover.png` were not viewed.
- Distilled findings (all minor):
  - R1 UpdateToast.test.tsx: tests only cover static markup; add a test with a mocked `toast.custom` asserting options (`duration: Infinity`, className), and ideally click behavior (pending guard, close calls `toast.dismiss(id)`).
  - R2 UpdateToast.tsx:73-81: a rejecting `action.onClick` becomes an unhandled rejection through `void handleAction()`; add a `catch` that logs, or document that actions must not reject.
  - R3 capture-update-toasts.mjs: hard-coded sleeps (600/150/250ms), no tooltip contrast assertion, no 336px width assertion on the narrow capture, `captures.length === 13` doesn't cover the extra screenshots.
  - R4 capture-update-toasts.mjs:133-134: contrast selectors depend on class names, and a missing node is skipped silently; add `data-update-toast-*` attributes or assert the nodes are found.
- Dropped: pre-existing `if (!mutation.ok) return;` in App.tsx:218 (not a regression, outside the plan).

### 5. Fixes chosen and sent (2026-11-19)
- User chose: apply all (R1-R4). Sent to the implementer as follow-up dispatch ctx_bf6beb6fecee (baseline usage: codex session 18%, weekly 56%).

### 6. Fixes result (2026-11-19)
- STATUS: done. R1-R4 fixed by gpt-6-luna subagents (luna_fix_1, luna_fix_2, medium).
- FILES CHANGED: UpdateToast.tsx (rejection logging, stable data attributes), UpdateToast.test.tsx (sonner contract, close and rejection handlers), capture-update-toasts.mjs (state-based waits, tooltip contrast, narrow width, full capture count, required nodes).
- CHECKS RUN: typecheck, lint:check, npm test (83 files, 800 tests), test:update-notifications, screenshot:update-toasts: all pass.
- DEVIATIONS: no DOM click unit test (no DOM environment installed); pending double-click stays covered by the browser test, close and rejection handlers by unit tests.
- OPEN ISSUES: none. New screenshots: artifacts/update-toasts/2026-11-19T15-13-23-983Z (13 PNGs).
- cost: stage=fixes harness=codex model=gpt-6.1-terra/medium time=~9m45s usage=+1% session, +1% weekly (approximate)

### 7. Completed (2026-11-19)
- Built: custom themed `UpdateToast` (toast.custom) for all update toasts, no left accent, token-only styling, dark `--primary` 239 84% 66%, `.update-toast` CSS removed, tests and capture script updated, docs updated.
- Files changed: UpdateToast.tsx, UpdateToast.test.tsx, App.tsx, Settings.tsx, main.css, test-update-notifications-browser.mjs, capture-update-toasts.mjs, package.json, docs/ui-ux.md, scripts/PLAYWRIGHT-HARNESS.md.
- Checks: typecheck, lint:check (0 errors), npm test (800 tests), test:update-notifications, test:whats-new-browser, test:renderer-browser, screenshot:update-toasts, test:whats-new (Electron), build, git diff --check all passed per the implementer.
- Review: 1 round (claude sonnet subagent, PASSED); R1-R4 fixed; one pre-existing item dropped. Open issues: packaged Windows download/UAC/restart untested.
- Models reported: terra (orchestrator), luna (subagents); runtime models/efforts unverified by the worker.
- Cost summary:
  - plan: sonnet/high, ~5m50s, usage n/a
  - implement: codex gpt-6.1-terra/medium, ~22m53s, +7% session, +1% weekly
  - review: claude sonnet (subagent), ~1m, usage n/a
  - fixes: codex gpt-6.1-terra/medium, ~9m45s, +1% session, +1% weekly
  - total time ~39m. Size M, 6 phases, 10 files.

<!-- run-log-end -->
