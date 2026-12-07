---
name: clearable-text-input
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: sonnet/medium
implementer: codex gpt-6.1-terra medium
dispatch: ctx_06f6b268f9f5
created: 2026-12-07
phases: 3/3
size: M
files: 9
plan_time: n/a
plan_usage: +7% session, +1% weekly (approximate)
impl_time: 13m
impl_usage: +3% session
models: [codex/gpt-6.1-terra, codex/gpt-6-luna (reported, unverified), antigravity/gemini-4-neon]
---

# Plan: clearable-text-input

## Plan (approved)

## Summary

- Add a shared general-purpose `ClearableInput` and use it for the Saved Posts and YouTube search fields.
- Record the standard for future text inputs: the full definition in `docs/DESIGN.md`, and a binding short rule in `AGENTS.md`.
- 25 existing text inputs, including Reddit Digest search, would not conform. They are listed below and left unchanged.
- Vision: aligned (local, renderer-only UI). Strategy: fits "Polish and consistency".
- This approves planning only. No files were changed.

## Overview

| id | goal | files | steps | parallel_safe | effort | size |
|---|---|---|---|---|---|---|
| P1 | Shared `ClearableInput`, unit test, component list | 3 | 3 | no | medium | M |
| P2 | Wire both search inputs, browser check, changelog | 4 | 4 | yes (with P3) | medium | M |
| P3 | Write the project rule | 2 | 3 | yes (with P2) | low | S |

`Size M · 3 phases · 9 files · 2 parallel_safe · longest chain 2 (P1 -> P2) · risk low (renderer-only, no IPC or persistence)`

## Design decisions

### D1. A general clearable text input, not a search-specific one

- The rule covers future text inputs. A `SearchInput` would leave name, tag and URL fields with no component that meets it.
- The extra API is small: an optional leading icon and a clear label.
- Search needs no wrapper component of its own. Both call sites pass the Search icon and "Clear search".
- Not built: trailing-adornment slot, uncontrolled mode, size variants, Escape handling, wrapper class prop.
- `Input` stays unchanged, so no existing screen changes by accident.

### D2. Component contract

File: `src/renderer/src/components/ui/clearable-input.tsx`.

```ts
export interface ClearableInputProps
  extends Omit<InputProps, "type" | "value" | "defaultValue" | "onChange" | "children"> {
  value: string;
  onValueChange: (value: string) => void;
  type?: "text" | "email" | "url" | "tel"; // default "text"; never "search"
  leadingIcon?: LucideIcon;
  clearLabel?: string; // default "Clear text"
}
// export const ClearableInput = React.forwardRef<HTMLInputElement, ClearableInputProps>(...)
```

- `type="search"` is excluded because the native clear control would duplicate the button.
- Unlike the previous draft, `disabled` and `readOnly` are accepted. A general field may be disabled while saving, and the button is then not rendered.
- The forwarded ref points to the `<input>`. The component also needs it internally to restore focus.

### D3. Where the rule lives

- `docs/DESIGN.md` holds the definition, coverage and exemptions.
- `AGENTS.md` holds a short binding rule that links to it.
- `.github/copilot-instructions.md` already defers to `AGENTS.md`, so it needs no change.
- No `CLAUDE.md` was found (searched to depth 3), and none is created.

### D4. Exact rule wording

**`AGENTS.md`**, a new bullet under "Implementation Patterns", after the bullet about renderer routes and `components/ui`:

> - New single-line text inputs in the renderer must have a clear (x) button: use `ClearableInput` from `src/renderer/src/components/ui/clearable-input.tsx`, not `Input` or a raw `<input>`. See "Text inputs" in `docs/DESIGN.md` for the covered fields and exemptions. Do not convert existing inputs unless the task asks for it.

**`docs/DESIGN.md`**, a new section between "Controls and feedback" and "Settings and setup":

> ## Text inputs
>
> Every new single-line, editable, free-text field has a clear (x) button. Use [ClearableInput](../src/renderer/src/components/ui/clearable-input.tsx). This includes search, name and label, tag, URL, email, and add-a-source fields, and inline rename editors.
>
> The button sits inside the field, aligned right, and appears only when the field has text. Activating it empties the field and returns focus to it. It does not submit the form or reset other filters or sorting. It is keyboard reachable, has an accessible name, and has a tooltip. Name it for the field's purpose where that helps, such as **Clear search**. Do not show it while the field is disabled or read-only.
>
> Exempt:
>
> - multiline fields (`textarea`)
> - passwords, API keys, and other credential fields, including while revealed
> - numeric values, whether `type="number"` or a numeric or decimal `inputMode`
> - date, time, color, range, checkbox, radio, and file controls
> - fields that only display a value (permanently read-only or disabled)
> - `Select` and select-like controls, including a combobox that manages its own selection
> - command inputs, such as a command palette
>
> Existing inputs are not retrofitted unless a task asks for it.

In the same file, add `ClearableInput` to the shared-controls list in the first paragraph of "Controls and feedback".

### UI spec

- **Source:** `docs/DESIGN.md`. Desktop Electron app, minimum window 900 x 600. Tailwind semantic tokens and owned shadcn-style components.
- **Rules applied from the guide:** "Start with the shared renderer controls". "Give compact icon buttons an accessible name and a tooltip that works with keyboard focus". Check light and dark.
- **Tokens:** `text-muted-foreground` for both icons. The ghost button supplies `accent` hover colors and the `ring` focus style. No new tokens or hard-coded colors.
- **Components:**
  - Reuse `Input`, `Button` (`variant="ghost"`, `size="icon"`) and `Tooltip` from `components/ui`. `TooltipProvider` is already mounted in `App.tsx`.
  - Reuse lucide `X` and `Search`. No new dependency.
  - Create `ClearableInput`.
  - The clear control is an icon button with a tooltip.
- **Layout:**
  - The component root is `relative`.
  - The button is `absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7`.
  - The leading icon is `absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4`.
  - Input padding is always `pr-9`, plus `pl-9` when there is a leading icon. Text and field width therefore do not move when the button appears.
  - Existing outer widths and `h-9` stay.
- **States:**
  - Empty: no button, nothing in the tab order.
  - Has text (including only spaces): button shown.
  - Hover and keyboard focus: ghost and ring styles, tooltip.
  - Disabled or read-only: no button.
  - There is no pending or error state.
- **Interaction:**
  - Tab goes from the input to the clear button, then to the next filter.
  - Enter, Space or click clears and focuses the input.
  - Escape has no new behavior.
  - Results update through the same state setter as typing.
- **Accessibility:** WCAG 2.2 AA. `type="button"`, `aria-label` equal to the tooltip text, icons `aria-hidden`, 28 px target, visible focus. Existing `sr-only` labels stay.
- **Content:** "Clear search" on both search fields.
- **Avoid:** side-tab accent borders, gradient text or gradient fills, glassmorphism, nested cards, emoji as icons, decorative glows, blobs or heavy rounding. No exceptions. Do not add a bordered or filled box around the x at rest.
- **Search and filter pattern:** only the labeled search field and an explicitly scoped clear action apply. No filter disclosure is added.

## Phases

All paths are relative to `C:\Users\justi\Documents\Git\general-dev\personal-news\personal-news`. Follow `AGENTS.md`. Line numbers are approximate.

### P1. Shared component

- **depends_on:** none
- **Files owned:**
  - `src/renderer/src/components/ui/clearable-input.tsx` (new)
  - `src/renderer/src/components/__tests__/ClearableInput.test.tsx` (new)
  - `docs/architecture/frontend.md`
- **parallel_safe:** no
- **effort:** medium
- **docs:** `frontend.md` component list
- **ui:** yes

Steps:

1. Create the component with the contract in D2 and the layout, states and accessibility in the UI spec.
   - Import `Input` and `InputProps` from `./input`, `Button` from `./button`, the tooltip parts from `./tooltip`, and `cn` from `../../lib/utils`.
   - Set `displayName`.
   - Pass remaining props to `Input`.
   - Merge classes as `cn(className, leadingIcon && "pl-9", "pr-9")`, so callers cannot remove the reserved padding.
   - Render the button only when `value.length > 0 && !disabled && !readOnly`.
   - On click, call `onValueChange("")`, then focus the input through an internal ref. Expose that ref with `useImperativeHandle` or an equivalent merge.
2. Add static-markup tests like `components/__tests__/SyncButton.test.tsx`. Vitest runs in a node environment with no jsdom, so use `renderToStaticMarkup` inside `TooltipProvider`. Cover:
   - empty value has no button
   - non-empty value has a `type="button"` button named "Clear text"
   - custom `clearLabel`
   - no button when `disabled` or `readOnly`
   - `type="text"` by default
   - `pr-9` both empty and filled
   - leading icon and `pl-9` only when `leadingIcon` is passed
3. In `docs/architecture/frontend.md` (about line 380), add `clearable-input` to the `ui/` list.

Acceptance criteria:

- The tests above pass.
- `input.tsx` is unchanged and no dependency is added.
- UI: tokens only, nothing from the Avoid line, and the clear button has an accessible name and tooltip.

Focused checks:

- `npm test -- ClearableInput`
- `npm run typecheck`
- `npx eslint src/renderer/src/components/ui/clearable-input.tsx src/renderer/src/components/__tests__/ClearableInput.test.tsx`
- `npx prettier --check` on the two new files

UI check: no screen uses the component yet, so the visual check happens in P2.

### P2. Wire the search inputs

- **depends_on:** P1
- **Files owned:**
  - `src/renderer/src/routes/SavedPosts.tsx`
  - `src/renderer/src/routes/YouTube.tsx`
  - `scripts/test-renderer-browser.mjs`
  - `CHANGELOG.md`
- **parallel_safe:** yes (no shared files with P3)
- **effort:** medium
- **docs:** changelog
- **ui:** yes. Affects `/saved-posts` and `/youtube`.

Steps:

1. `SavedPosts.tsx` (search block, about lines 899-912):
   - Keep the outer div as `flex-1 max-w-xs` and drop its `relative`.
   - Keep the `sr-only` label.
   - Replace the `Search` element and `Input` with `ClearableInput`, passing `id="saved-posts-search"`, `value={search}`, `onValueChange={setSearch}`, `leadingIcon={Search}`, `clearLabel="Clear search"`, the existing placeholder and `className="h-9"`.
   - Keep the `Input` import, which the tag editor at about line 367 still uses.
   - Keep the `Search` import, now passed as a prop.
2. `YouTube.tsx` (about lines 571-584):
   - Do the same with outer div `min-w-[220px] flex-1 max-w-md`, `id="youtube-search"`, `onValueChange={handleSearchChange}` (this keeps the page offset reset) and `className="h-9"`.
   - Keep `Search`. Remove the `Input` import only after a grep confirms no other use. Today line 577 is its only use.
3. `scripts/test-renderer-browser.mjs`: add `checkSearchClear(page, { label, slug })`.
   - Call it inside the `for (const route of routePages)` loop (about line 454), for `youtube` with label "Search videos" and `saved_posts` with label "Search posts".
   - Call it after the existing Saved Posts block and before the route screenshot (about line 796), so the onboarding dialog is already dismissed.
   - Locate the field with `getByRole("textbox", { name: label, exact: true })` and the button with `getByRole("button", { name: "Clear search", exact: true })`.
   - Assert the button is absent when the field is empty.
   - Fill "Synthetic". Assert the button box is inside the field box, 0-8 px from its right edge and vertically centered within 1 px.
   - Click. Assert the value is empty, the button is gone and the field is focused.
   - Fill again, focus the field and press Tab. Assert the button is focused and a "Clear search" tooltip is visible. Press Enter and assert the same cleared and focused result.
   - With text present, save screenshots to `artifactDir` at 900x600 and 1600x1400, in light and dark. Switch themes by setting `data-theme` on `document.documentElement`.
   - Restore the original theme attribute and viewport, and leave the field empty.
4. `CHANGELOG.md`, under `[Unreleased]` / `### Added`: "Added a clear button to the search fields on the Saved Posts and YouTube pages."

Acceptance criteria (proposed, not from user, except the first two):

- The x is right-aligned inside each input and shown only when there is text.
- Clicking it empties the input.
- Focus returns to the input, and the keyboard path works.
- Source, channel, tag and sort selections are unchanged by clearing.
- UI: field width and text position stay anchored across empty -> typed -> cleared.
- UI: visible focus and accessible name, no overlap with the text or the Search icon, nothing from the Avoid line.

Focused checks:

- `npm run typecheck`
- `npx eslint` on the two routes and the script
- `npm run test:renderer-browser`

UI check: inspect the saved screenshots at both sizes in both themes. If that is not possible, report "visual check not run".

### P3. Project rule

- **depends_on:** P1 (the rule links to the component file)
- **Files owned:**
  - `AGENTS.md`
  - `docs/DESIGN.md`
- **parallel_safe:** yes (with P2)
- **effort:** low
- **docs:** this phase is the documentation
- **ui:** no (guide text only)

Steps:

1. Insert the `AGENTS.md` bullet from D4 verbatim.
2. Insert the "Text inputs" section from D4 verbatim into `docs/DESIGN.md`.
3. Add `ClearableInput` to the shared-controls list under "Controls and feedback".

If the owner changes any assumption below, update the wording before inserting it.

Acceptance criteria:

- Both texts match the approved wording.
- The relative link resolves.
- No other guide content changes.

Focused check: `git diff -- AGENTS.md docs/DESIGN.md`.

## Overall acceptance criteria

- Both search inputs use the same shared component.
- Both meet the owner's behavior: right-aligned inside, shown only with text, click clears.
- The rule for future text inputs is in `AGENTS.md` and `docs/DESIGN.md`.
- Reddit Digest and every other listed input are unchanged.

## Overall checks

- `npm test`
- `npm run typecheck`
- `npx eslint` on the changed code files. Do not run `npm run lint`, which autofixes the whole repo.
- `npm run test:renderer-browser`
- `git status`: only the nine planned files changed. Generated test artifacts are not committed.
- README screenshot capture is not needed.

## Manual checks (owner)

- In `npm run dev:renderer-browser` or the app, try both pages: type, click x, and use Tab then Enter.
- Check the look of the x, including in a custom theme if you use one.
- Read the rule wording and its exemptions.

## Non-conforming existing inputs (not changed)

Paths are under `src/renderer/src`. Each is an editable single-line text field with no clear button.

| file:line | field | migration note |
|---|---|---|
| `routes/RedditDigest.tsx:486` | Reddit Digest search | Explicitly out of scope; `h-8`, no leading icon |
| `routes/SavedPosts.tsx:367` | New tag name | `h-7 w-28`; the 28 px button would be tight |
| `routes/ScriptManager.tsx:424` | Script name | |
| `routes/ScriptManager.tsx:434` | Script description | |
| `routes/ScriptManager.tsx:471` | Script arguments | Free text, not a command input |
| `routes/Settings.tsx:586` | Add YouTube channel | Uses a ref |
| `routes/Settings.tsx:1182` | Add subreddit | Can be temporarily disabled |
| `components/AddWidgetModal.tsx:355` | Widget name | |
| `components/DashboardViewDialog.tsx:88` | Dashboard view name | |
| `components/ThemeCreatorDialog.tsx:316` | Theme name | |
| `components/ThemeCreatorDialog.tsx:351` | HSL color value as text | |
| `components/WidgetWrapper.tsx:367` | Inline widget rename (raw `<input>`) | Commits on blur |
| `components/onboarding/LocationStep.tsx:72` | Location search | |
| `components/onboarding/RedditDigestStep.tsx:128` | Add subreddit | |
| `components/onboarding/SportsStep.tsx:133` | Team search | |
| `components/onboarding/YouTubeStep.tsx:137` | YouTube channel | |
| `modules/saved-posts/AddSavedPostModal.tsx:241` | Post URL | Already has a validation icon on the right |
| `modules/saved-posts/AddSavedPostModal.tsx:320` | Add tag | |
| `modules/saved-posts/NtfyOnboardingWizard.tsx:153` | ntfy topic | |
| `modules/saved-posts/NtfyOnboardingWizard.tsx:178` | ntfy server URL | |
| `modules/saved-posts/SavedPostItemActions.tsx:518` | Add tag | |
| `modules/saved-posts/TagManagementModal.tsx:111` | Inline tag rename | `h-8`; Escape cancels |
| `modules/sports/SportsSettingsTab.tsx:672` | Team search | |
| `modules/weather/WeatherSettingsPanel.tsx:136` | Location search | |
| `modules/weather/WeatherSettingsTab.tsx:210` | City or region search | |

**Exempt under the proposed rule:**

- **Textarea:** `routes/SavedPosts.tsx:179`, `modules/saved-posts/AddSavedPostModal.tsx:272`, `modules/saved-posts/SavedPostItemActions.tsx:471`.
- **Credential:** `components/onboarding/YouTubeStep.tsx:100`, `routes/Settings.tsx:439`.
- **`type="number"`:** `routes/ScriptManager.tsx:533, 575, 589, 624, 638, 717, 734, 748`, `routes/Settings.tsx:1389`.
- **Numeric or decimal `inputMode`:**
  - `modules/sports/SportsSettingsTab.tsx:601, 617`
  - `modules/weather/WeatherSettingsTab.tsx:162, 434, 446, 458, 470, 482`
  - `routes/Settings.tsx:492, 1301, 2432, 2456`
- **Read-only display:** `routes/ScriptManager.tsx:445`, `routes/Settings.tsx:2187`.
- **Checkbox, range, color:** `components/AddWidgetModal.tsx:423`, `routes/SavedPosts.tsx:1117`, `components/RadioPlayer.tsx:228`, `components/ThemeCreatorDialog.tsx:341`.
- **Shared primitive:** `components/ui/input.tsx:9`.

The two in-scope fields are `routes/SavedPosts.tsx:905` and `routes/YouTube.tsx:577`. The search for `contentEditable`, combobox, searchbox, textbox-role, datalist and command-input markup found none. `Select` controls are not text entry.

## Risks and open questions

- The rule is enforced only by documentation and review. A lint restriction on `Input` is not proposed, because exempt fields use it too.
- Inline editors that commit on blur (widget rename) would commit when focus moves to the x. Handle this when such a field is migrated.
- A field with another right-side control (post URL) does not fit the component yet. Decide the arrangement when it is migrated.
- The browser check depends on route loop order and must restore viewport and theme, or later scenarios could be affected.

## ADR candidates

None. `docs/decisions/README.md` reserves records for hard-to-reverse choices. This is a reversible UI convention, and `docs/DESIGN.md` is its home.

## Assumptions to confirm

| assumption | why | alternative |
|---|---|---|
| Focus returns to the input after clearing | The user can type again at once | Leave focus where it is |
| Escape does not clear | Not requested, and Escape already cancels some inline editors | Escape clears a non-empty search |
| Tooltip and name are "Clear search"; the component default is "Clear text" | Icon buttons need a name and tooltip under the guide | Other wording |
| The x is keyboard reachable with Tab | Accessibility | Mouse only (not recommended) |
| Spaces alone count as text | Matches "input has text" literally | Trim before deciding |
| Space on the right is always reserved | Text does not shift | Add padding only when filled |
| The rule covers new inputs only | The owner said "future" and these should not change now | Also require conversion whenever an existing field is edited |
| Email, URL, telephone, tag, name and inline rename fields are covered | They are free text | Limit the rule to search and longer forms |
| Credentials are exempt, even when revealed | They have their own reveal control and accidental clearing is costly | Cover them too |
| Numeric fields are exempt, including those typed as text | They hold settings values, not free text | Cover numeric text fields |
| Textarea, date, time, color, read-only, select-like and command inputs are exempt | Not single-line editable free text, or they have their own controls | Include specific ones |
| Temporarily disabled fields stay covered, with the x hidden | They are editable at other times | Treat them as exempt |

## Out of scope

- The Reddit Digest search input and every other input listed above.
- Changes to `Input`, search logic, debounce, filters or persistence.
- Escape handling, a lint rule, a trailing-adornment slot and new dependencies.
- README screenshots, commits and releases.

### Critical Files for Implementation

- `C:\Users\justi\Documents\Git\general-dev\personal-news\personal-news\src\renderer\src\components\ui\clearable-input.tsx` (new)
- `C:\Users\justi\Documents\Git\general-dev\personal-news\personal-news\src\renderer\src\routes\SavedPosts.tsx`
- `C:\Users\justi\Documents\Git\general-dev\personal-news\personal-news\src\renderer\src\routes\YouTube.tsx`
- `C:\Users\justi\Documents\Git\general-dev\personal-news\personal-news\scripts\test-renderer-browser.mjs`
- `C:\Users\justi\Documents\Git\general-dev\personal-news\personal-news\docs\DESIGN.md` (with `AGENTS.md` in the same folder tree root)

## Run log
### 1. Planned (2026-12-07)

- Planner: sonnet, medium effort (native subagent; one draft, then one re-plan with the owner's scope changes).
- Scouts: one haiku UI scout.
- plan_time: n/a
- plan_usage: +7% session, +1% weekly (approximate; also counts other sessions and review time).
- Approval: the owner approved the plan and its assumptions.

### 2. Implementer started (2026-12-07)

- Requested: codex, gpt-6.1-terra, medium (named in the run instruction).
- Run: run_bf79fccf994e. Dispatch: ctx_06f6b268f9f5.
- Usage before start (codex): session 5%, weekly 11%.
- Reviewer named for later: antigravity.

### 3. Implementer report (2026-12-07)

- STATUS: done.
- PHASES: P1 luna_phase_1 (medium), P2 luna_phase_2 (medium), P3 luna_phase_3 (low), all completed.
- MODELS: orchestrator launched as gpt-6.1-terra medium. The worker reports subagents as gpt-6-luna but says their runtime models and efforts are unverified.
- FILES CHANGED: the nine planned files; confirmed with `git status`.
- CHECKS RUN (as reported): ClearableInput tests, typecheck, targeted ESLint, Prettier, `npm test` (100 files, 895 tests), renderer browser matrix (also rerun), `git diff --check`: all passed. The P2 subagent inspected screenshots at both sizes in both themes.
- DEVIATIONS: the browser matrix was rerun after geometry assertions; no other-test updates.
- OPEN ISSUES: manual checks pending (both search pages, appearance incl. custom theme, rule wording and exemptions).
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=13m usage=+3% session

### 4. Review started (2026-12-07)

- Coordinator's answer to the review question: review.
- Reviewer: antigravity, gemini-4-neon, high. Dispatch: ctx_37bf4c75d4d6.
- Usage before start (Gemini models): 0%.

### 5. Review result (2026-12-07)

- VERDICT: clean. No findings, nothing dropped, no fixes sent.
- CHECKS RUN (reviewer): `git diff --check`, typecheck, targeted ESLint, Prettier, `npm test` (100 files, 895 tests), `npm run test:renderer-browser`, inspection of 8 screenshots: all passed.
- NOT REVIEWED: custom theme appearance, hover and Space-key behavior, live Electron harness (not required by the plan).
- cost: stage=review harness=antigravity model=gemini-4-neon/high time=7m usage=+2% session

### 6. Final summary (2026-12-07)

- Built: shared `ClearableInput`, used by the Saved Posts and YouTube search fields, and the rule for future text inputs.
- Files: the nine planned files, uncommitted.
- Docs updated: `docs/architecture/frontend.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/DESIGN.md`. No reviewer-reported doc gaps.
- Review rounds: 1, clean. Fixes: none.
- Open: owner manual checks (both search pages, appearance incl. custom theme, rule wording and exemptions).
- Finalize: manual (no `finalize=auto` for this run).
- Cost summary (plan size M, 9 files):
  - plan: claude sonnet/medium, time n/a, usage +7% session, +1% weekly (approximate)
  - implement: codex gpt-6.1-terra/medium, 13m, +3% session
  - review: antigravity gemini-4-neon/high, 7m, +2% session
  - fixes: none
  - total worker time: 20m (planning time not measured)

### 7. Final choices (2026-12-07)

- The coordinator stopped without answering and told this session to decide.
- Not committed: this run had no commit approval and no `finalize=auto`.
- Codex implementer (ctx_06f6b268f9f5) left open in case the manual checks lead to fixes.

### 8. Owner decision (2026-12-07)

- The owner answered: commit the nine product files with this plan file (no push), then close the Codex implementer (ctx_06f6b268f9f5).

<!-- run-log-end -->
