# Personal News Design Guide

## Design intent

Personal News is a desktop dashboard for the sources a person chooses to follow. Prioritize titles, timestamps, meaningful status, and the next useful action. Keep controls compact and consistent so people can scan the dashboard quickly. Show cached content when available and indicate refresh progress where it matters. See [Vision](../VISION.md).

## Shell and navigation

The left sidebar uses a 200 px expanded layout with text labels and a 56 px collapsed layout with icons. Make the active destination visible and give icon-only controls accessible names. Notifications open in a flyout so the current view stays in place. Use the dashboard for at-a-glance summaries and full-page routes for browsing, filtering, and management. See [Frontend architecture](architecture/frontend.md).

The Electron window has a minimum size of 900 × 600. Design for a resizable desktop window and check content at narrow available widths. Closing to the tray is enabled by default and configurable. Explain the first close-to-tray action with a non-blocking hint. See [Window behavior](../src/main/index.ts).

## Themes, typography, and surfaces

Use the semantic Tailwind tokens mapped in `main.css`. Pair `background` with `foreground`, `card` with `card-foreground`, and `popover` with `popover-foreground`. Use `muted-foreground` for secondary information, `border` and `input` for edges, and `ring` for visible keyboard focus. Use semantic action variants for primary and destructive actions.

The app uses the system sans-serif stack and a base radius token of `0.5rem`. Use 14 px or larger for body copy and reserve smaller text for compact metadata. Reuse the spacing and shape of the shared component when adding a similar surface.

Appearance supports System Default, Light, Dark, and custom themes. System Default follows changes to the operating system’s light or dark preference. Check text, controls, selected states, and focus rings whenever theme tokens change. See [Theme tokens](../src/renderer/src/assets/main.css) and [ThemeProvider](../src/renderer/src/providers/ThemeProvider.tsx).

## Dashboard and widget layout

The dashboard stores a 12-column reference layout and derives 8-, 4-, and 1-column projections at runtime. Let content reflow inside its allotted footprint. Bound scrolling content within the widget and keep header actions reachable when space is tight.

Dashboard edit mode supports moving widgets with a dedicated drag handle or directional controls. Small, Medium, and Large define the widget footprint. Content and view settings are independent of footprint. Multiple instances of a widget type can have their own labels and settings. Give empty dashboards a clear way to add a widget or open Settings when setup is required. See [Widget design guidelines](widget-design-guidelines.md) and [Widget settings spec](widget-settings-spec.md).

## Controls and feedback

Start with the shared renderer controls, including `Button`, `Card`, `Dialog`, `AlertDialog`, `Input`, `ClearableInput`, `Select`, `Switch`, `Tabs`, `Tooltip`, and `Badge`. Use text labels for unfamiliar actions. Give compact icon buttons an accessible name and a tooltip that works with keyboard focus. Use confirmation dialogs for irreversible actions such as clearing saved data. See [Shared UI components](../src/renderer/src/components/ui).

Distinguish loading, empty, disabled, stale, and error states. Put progress and recovery actions near the affected content. Keep stale warnings non-blocking so cached content stays usable. Pair warning or success colors with text or an icon that communicates the state. See [Widget data and interaction states](widget-design-guidelines.md#data-and-interaction-states) and [ntfy renderer behavior](architecture/ntfy-module.md#renderer-behavior).

Use themed update cards for background update feedback. A downloaded update offers release notes and an explicit **Install and restart** action. The notification close control is labeled **Close notification** and has a **Close** tooltip. See [UpdateToast](../src/renderer/src/components/UpdateToast.tsx).

## Text inputs

Every new single-line, editable, free-text field has a clear (x) button. Use [ClearableInput](../src/renderer/src/components/ui/clearable-input.tsx). This includes search, name and label, tag, URL, email, and add-a-source fields, and inline rename editors.

The button sits inside the field, aligned right, and appears only when the field has text. Activating it empties the field and returns focus to it. It does not submit the form or reset other filters or sorting. It is keyboard reachable, has an accessible name, and has a tooltip. Name it for the field's purpose where that helps, such as **Clear search**. Do not show it while the field is disabled or read-only.

Exempt:

- multiline fields (`textarea`)
- passwords, API keys, and other credential fields, including while revealed
- numeric values, whether `type="number"` or a numeric or decimal `inputMode`
- date, time, color, range, checkbox, radio, and file controls
- fields that only display a value (permanently read-only or disabled)
- `Select` and select-like controls, including a combobox that manages its own selection
- command inputs, such as a command palette

Existing inputs are not retrofitted unless a task asks for it.

## Settings and setup

Group source configuration with its feature. Keep credentials masked by default, make reveal an explicit action, and surface connection-test results near the relevant control. Let users defer setup and return to it from Settings. Explain service limits where they affect the user’s choice, such as message retention during Saved Posts setup. See [Onboarding and feature enablement](HOW-TO-MAINTAIN-ONBOARDING.md) and [Security](SECURITY.md).

## Accessibility and review

- Check that visible actions work by keyboard and have a visible focus indicator. Check focus entry and return for dialogs and inline editors.
- Label form fields and icon-only controls. Convey selection, errors, and status through more than color.
- Check normal text against its actual background for at least 4.5:1 contrast, including muted text, notifications, and custom palettes.
- Announce meaningful progress politely. The Script Manager uses a live log for streaming output.
- For renderer changes, start with the synthetic browser preview and test the affected flow in light and dark themes. For dashboard changes, check the relevant widget sizes and column projections. Use the isolated Electron harness when behavior crosses into IPC, persistence, or the main process. See [Repository validation guidance](../AGENTS.md#test-and-validation-commands).
