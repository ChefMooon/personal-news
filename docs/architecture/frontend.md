# Frontend Architecture — Personal News Dashboard

**Project:** personal-news
**Last verified:** 2026-11-30

---

## 1. Overview

The renderer process is a React single-page application bundled by electron-vite (Vite under the hood). Framework versions (React, React Router, react-grid-layout, and so on) are pinned in `package.json`; see that file rather than this document. Routing is client-side only (`MemoryRouter`, no URLs and no history API — Electron loads `index.html` directly). State management is local React state + custom hooks backed by IPC calls, plus a small set of React contexts for cross-cutting state (feature enablement, sidebar configuration, the radio player, theme, and widget-instance metadata). No global state library (Redux, Zustand, etc.) is used — the IPC layer is the source of truth; React state is a cache.

A `ThemeProvider` wraps the entire app at the root level (`main.tsx`) and is responsible for applying the active theme to the document. It reads the active theme via `settings:getTheme` on mount (and the user-created theme list via `themes:list`), then sets the `data-theme` attribute on `<html>` and, when the theme carries tokens, injects a `<style id="custom-theme-vars">` element that overrides CSS custom properties. This keeps the theme concern inside `ThemeProvider` — no other component needs to know about theme logic.

---

## 2. Routing

React Router (`react-router-dom`) with `MemoryRouter` (required in Electron — no `BrowserRouter` since there is no web server). `main.tsx` seeds `initialEntries` from the page path only when the renderer is served over `http:` (the standalone browser preview); in Electron it starts at `/`.

### Route Table

`App.tsx` registers eight routes inside `AppShell`. All eight are always registered; feature-gated pages handle the disabled state themselves, and the sidebar hides the matching nav item.

| Path                 | Component          | Notes                                                                                                                              |
| -------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `/`                  | `Dashboard`        | Default route; tabbed dashboard views                                                                                              |
| `/reddit-digest`     | `RedditDigest`     | Feature-gated: renders a disabled state when Reddit Digest is off                                                                  |
| `/saved-posts`       | `SavedPosts`       | Feature-gated: renders a disabled state when Saved Posts is off; opens ntfy onboarding when no topic is configured                 |
| `/youtube`           | `YouTubePage`      | Feature-gated: shows a loading state, then a disabled state with a link to Settings → Features when YouTube is off                 |
| `/sports`            | `SportsPage`       | Feature-gated: renders a "Sports is disabled" state when Sports is off                                                             |
| `/astronomy/details` | `AstronomyDetails` | Feature-gated: redirects to `/` when Astronomy is off; reads search params for its detail state                                    |
| `/scripts`           | `ScriptManager`    | Always available; the sidebar item shows an attention style when a script is stale                                                 |
| `/settings`          | `Settings`         | Tabbed settings; selected with `?tab=<tab>` (and optionally `&section=<section>`); feature tabs appear only when the feature is on |

Navigation is via the collapsible left sidebar (`Sidebar`). Sidebar items are user-orderable and hideable through `SidebarConfigProvider`; the item set is Dashboard, YouTube, Reddit Digest, Saved Posts, Sports, Astronomy (links to `/astronomy/details`), and Script Manager, with Settings pinned separately. `App.tsx` also hosts the update, tray-hint, and ntfy-failure toasts (via the Sonner `Toaster`), the `WhatsNewDialog`, and the `OnboardingGate`. The notifications flyout trigger lives in `WindowTitleBar`, not the sidebar.

---

## 3. Component Tree

```
ThemeProvider                       ← main.tsx; applies theme to <html data-theme>
└── MemoryRouter
    └── App.tsx
        ├── YouTubeEnabledProvider
        │   └── RedditDigestEnabledProvider
        │       └── SavedPostsEnabledProvider
        │           └── SportsEnabledProvider
        │               └── AstronomyEnabledProvider
        │                   └── WeatherEnabledProvider
        │                       └── SidebarConfigProvider
        │                           ├── AppShell
        │                           │   └── RadioPlayerProvider
        │                           │       ├── TooltipProvider
        │                           │       │   ├── WindowTitleBar     ← hosts NotificationsFlyout
        │                           │       │   ├── Sidebar            ← nav items gated by feature enablement
        │                           │       │   ├── <Routes> (see below)
        │                           │       │   └── RadioPlayer
        │                           │       └── Toaster (Sonner)
        │                           └── OnboardingGate                 ← first-run wizard (components/onboarding/)
        └── WhatsNewDialog (when pending release notes exist)

<Routes>
├── Dashboard
│   ├── dashboard view tabs (Tabs + DashboardTabDropTarget; drop a widget on a tab to move it)
│   ├── DashboardToolbarActions
│   ├── DndContext (@dnd-kit/core)
│   │   └── DashboardGridSurface → GridLayout (react-grid-layout, drag and resize disabled)
│   │       └── WidgetWrapper[] (one per visible widget instance, in widget_order)
│   │           └── WidgetErrorBoundary
│   │               └── <module widget> (via WidgetInstanceContext)
│   │                   ├── YouTubeWidget        (ChannelRow, StreamPanel, VideoCarousel, VideoCard)
│   │                   ├── RedditDigestWidget   (SubredditColumn, DigestPostRow)
│   │                   ├── SavedPostsWidget
│   │                   ├── SportsWidget
│   │                   ├── WeatherWidget
│   │                   └── AstronomyWidget
│   ├── AddWidgetModal
│   ├── DashboardViewDialog
│   └── WidgetTransferDialog
├── YouTubePage
├── RedditDigest
├── SavedPosts
│   ├── StaleWarning, NtfyOnboardingWizard, TagManagementModal, AddSavedPostModal
│   └── SavedPostItemActions (per post)
├── SportsPage                (ExpandedGameCard, StandingsTable, TeamStatCard, TodayGamesStrip)
├── AstronomyDetails          (AstronomyDetailedPrimitives)
├── ScriptManager
│   ├── ScriptRow[]
│   └── ScriptDetailPanel     (live output, run history)
└── Settings
    └── Tabs: General, Features, Sidebar, Notifications, YouTube, Sports, Weather,
        Astronomy, Reddit Digest, Saved Posts, Appearance, Scripts
```

The YouTube, Sports, Weather, Astronomy, Reddit Digest, and Saved Posts settings tabs are conditional on the matching feature being enabled. `Settings.tsx` defines most tab bodies as local components (`GeneralTab`, `YouTubeTab`, `RedditDigestTab`, `SavedPostsTab`, `AstronomyTab`, `AppearanceTab`, `NotificationsTab`, `SidebarTab`, `ScriptsTab`) and imports `FeaturesSettingsTab`, `SportsSettingsTab`, and `WeatherSettingsTab` from other files.

---

## 4. State Management

### 4.1 Approach

No global store. Each route/feature owns its state via custom hooks that wrap IPC calls, and a few contexts in `src/renderer/src/contexts/` share state that several components need:

| Context                                                                                                                                                       | Purpose                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `YouTubeEnabledContext`, `RedditDigestEnabledContext`, `SavedPostsEnabledContext`, `SportsEnabledContext`, `WeatherEnabledContext`, `AstronomyEnabledContext` | Per-feature enablement, read by routes and the sidebar (`useXEnabled()` hooks) |
| `SidebarConfigContext`                                                                                                                                        | Sidebar collapsed state, item order, and hidden items                          |
| `RadioPlayerContext`                                                                                                                                          | Sports radio player state shared between `RadioPlayer` and the Sports surfaces |
| `WidgetInstanceContext`                                                                                                                                       | Per-instance metadata for the widget being rendered (see 5.3)                  |
| `DashboardTransferContext`                                                                                                                                    | Lets widgets open the cross-dashboard transfer dialog                          |

`ThemeProvider` (`src/renderer/src/providers/ThemeProvider.tsx`) is the one provider outside `contexts/`; it also exports the `useTheme()` hook.

The hook pattern is:

```typescript
// Illustrative pattern; see hooks/useScripts.ts and hooks/useYouTubeVideos.ts
function useExample() {
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    window.api.invoke(IPC.EXAMPLE_GET).then((data) => {
      setItems(data as Item[]);
      setLoading(false);
    });
  }, []);

  // Subscribe to push updates from the main process.
  // window.api.on returns its own cleanup function.
  useEffect(() => {
    return window.api.on(IPC.EXAMPLE_UPDATED, () => {
      window.api.invoke(IPC.EXAMPLE_GET).then((data) => {
        setItems(data as Item[]);
      });
    });
  }, []);

  return { items, loading };
}
```

### 4.2 Push Updates from Main Process

When the main process completes a background task (RSS poll, script run, ntfy ingestion, sports/weather/astronomy refresh), it pushes a notification event to the renderer via `BrowserWindow.webContents.send(channel)`. The renderer subscribes in `useEffect` and re-queries the relevant data. This keeps the UI fresh without polling from the renderer side.

The complete main-to-renderer allowlist is `MAIN_TO_RENDERER_CHANNELS` in `src/main/security/ipc-policy.ts`; see [ipc.md](ipc.md) for the full contract. Channels the renderer code above relies on most:

| Channel                     | Meaning                                                                 |
| --------------------------- | ----------------------------------------------------------------------- |
| `youtube:updated`           | New videos or stream status changes available                           |
| `scripts:output`            | Chunk of stdout/stderr from a running script (consumed by `useScripts`) |
| `scripts:runComplete`       | Script finished — payload: `{ scriptId, exitCode }`                     |
| `scripts:updated`           | Script rows or notifications changed                                    |
| `reddit:ntfyIngestComplete` | ntfy startup/scheduled/manual ingestion finished                        |
| `app:showTrayHint`          | Show the first-close tray hint toast                                    |
| `updates:status`            | Auto-update state changed                                               |
| `window:stateChanged`       | Window maximize/restore state changed (`WindowTitleBar`)                |

### 4.3 IPC Type Safety

The preload script exposes a small typed bridge (`window.api.invoke` / `window.api.on`). All IPC channel names are defined in the `IPC` constant in `src/shared/ipc-types.ts`, which is imported by the main process, preload, and renderer along with the shared payload types. `window.api.on` returns an unsubscribe function, which effects should return as their cleanup.

```typescript
// src/shared/ipc-types.ts
export const IPC = {
  YOUTUBE_UPDATED: "youtube:updated",
  SCRIPTS_OUTPUT: "scripts:output",
  // ...
} as const;
```

---

## 5. Widget / Module System

### 5.1 Registration

The renderer-side module registry (`src/renderer/src/modules/registry.ts`) is intentionally small: it maps module IDs to widget components only. It starts empty, and each widget file registers itself by calling `registerRendererModule()` at import time (this avoids circular imports). `Dashboard.tsx` imports the widget files for their side effect, so registration happens before the dashboard renders. Registering an already-registered ID replaces the earlier entry. Widget settings panels live alongside each widget and are not registered separately.

```typescript
// src/renderer/src/modules/registry.ts
export interface RendererModule {
  id: string;
  displayName: string;
  widget: React.ComponentType;
}

export const moduleRegistry: RendererModule[] = [];
export function registerRendererModule(mod: RendererModule): void {
  /* ... */
}
export function getModule(id: string): RendererModule | undefined {
  /* ... */
}
```

Registered modules: `youtube`, `reddit_digest`, `saved_posts`, `sports` (via `modules/sports/index.ts`), `weather`, and `astronomy`. Module IDs that are also feature IDs (see `src/shared/feature-manifest.ts`) are hidden from the dashboard when the feature is disabled.

### 5.2 Widget Instances

The dashboard supports **multiple instances of the same module**, and **multiple named dashboard views** (tabs). Each view owns a `WidgetLayout`; the `WidgetLayout` type tracks instances separately from module types (types live in `src/shared/ipc-types.ts`):

```typescript
interface WidgetInstance {
  instanceId: string; // e.g. "reddit_digest_1", "reddit_digest_1714000000000"
  moduleId: string; // e.g. "reddit_digest"
  label: string | null; // user-supplied name; null = use module's displayName
  size: "small" | "medium" | "large"; // dashboard footprint preset
}

interface WidgetLayout {
  layout_version: number; // current canonical layout shape (2)
  widget_order: string[]; // array of instanceIds
  widget_visibility: Record<string, boolean>; // keyed by instanceId
  widget_instances: Record<string, WidgetInstance>;
  widget_geometry?: Record<
    string,
    { x: number; y: number; w: number; h: number }
  >;
}

interface DashboardView {
  id: string;
  name: string;
  icon: DashboardIcon | null;
  layout: WidgetLayout;
}

interface DashboardViewsState {
  view_order: string[];
  views: Record<string, DashboardView>;
}
```

`instanceId` is `${moduleId}_1` for the initial instance (migrated from the old format) and `${moduleId}_${Date.now()}` for subsequently added instances.

### 5.3 Instance Context

`WidgetInstanceContext` (`src/renderer/src/contexts/WidgetInstanceContext.tsx`) provides the instance metadata (`instanceId`, `moduleId`, `label`, `size`) plus dashboard runtime hooks (`editMode`, `baseGridRows`, `runtimeRows`, `onSizeChange`, `onRuntimeRowsChange`) to widget components via React context. Dashboard wraps each widget in a context provider before rendering it. Widget components read this context via `useWidgetInstance()` to access their own instance metadata without requiring prop changes.

### 5.4 Dashboard Rendering

`Dashboard.tsx` gets the active view's layout from `useWidgetLayout()`, filters out instances whose feature is disabled (`getVisibleWidgetLayout`), and renders the rest in a `react-grid-layout` `GridLayout` inside `DashboardGridSurface`. For each instance in `widget_order` it looks up the `WidgetInstance`, then the registered module by `moduleId`, and renders the widget inside a context provider and `WidgetWrapper`:

```typescript
{layout.widget_order.map((instanceId) => {
  const instance = layout.widget_instances[instanceId]
  const mod = getModule(instance.moduleId)
  return (
    <WidgetInstanceContext.Provider value={{ ...instance, editMode, ... }}>
      <WidgetWrapper id={instanceId} label={instance.label} defaultLabel={mod.displayName} ...>
        <mod.widget />
      </WidgetWrapper>
    </WidgetInstanceContext.Provider>
  )
})}
```

Grid constants and layout helpers live in `src/shared/dashboard-grid.ts`:

- `DASHBOARD_GRID_COLUMNS = 12` is the canonical reference grid; `DASHBOARD_GRID_ROW_HEIGHT = 40` and `DASHBOARD_GRID_GAP = 16` (pixels).
- Breakpoints (`DASHBOARD_GRID_BREAKPOINTS`, by container width): `xl` 1200, `lg` 996, `md` 768, `sm` 480, `xs` 0. Columns by breakpoint (`DASHBOARD_GRID_COLUMNS_BY_BREAKPOINT`): `xl` 12, `lg` 8, `md` 4, `sm` 1, `xs` 1. `Dashboard.tsx` resolves the column count from the measured container width (`useContainerWidth` from react-grid-layout), giving 12, 8, 4, or 1 columns.
- `WIDGET_FOOTPRINTS` holds the per-module size baselines; every current module uses Small `6 x 6`, Medium `12 x 9`, and Large `12 x 12` (columns x rows in reference-grid units). `getWidgetFootprint()` falls back to the same defaults for unknown modules.
- `normalizeWidgetLayout()` canonicalizes a layout; `projectWidgetLayout()` projects it to 8, 4, or 1 columns at render time; `getVisibleWidgetLayout()` and `applyToVisibleWidgets()` hide and restore feature-disabled widgets without losing their geometry; `moveWidget()`, `reorderWidgetByY()`, `setWidgetSize()`, and `getWidgetInsertionY()` are the mutation helpers.

The dashboard persists one canonical 12-column reference layout per view through the dashboard-views settings IPC channels (`settings:getDashboardViews` / `settings:setDashboardViews`). `widget_geometry` stores integer `x`, `y`, `w`, and `h` values in reference-grid units; 8-, 4-, and 1-column layouts are projected at runtime and are not persisted separately. Existing layouts migrate to Large instances in their prior order. Normalization replaces saved widths and heights with the baseline for the instance's size while retaining saved positions. The `react-grid-layout` instance has its own drag and resize turned off (`dragConfig.enabled` and `resizeConfig.enabled` are `false`); repositioning in edit mode uses `@dnd-kit/core` drag, the directional move buttons on `WidgetWrapper`, and the size control. Astronomy and large YouTube widgets may request extra runtime rows for detailed content; those rows remain renderer state (`runtimeRows`) and are recomputed rather than persisted.

Each widget owns a size-aware content policy (for example `reddit-content-policy.ts`, `sports-content-policy.ts`, `weather-content-policy.ts`) and derives its effective presentation at render time. Small and Medium policies prioritize or cap content without rewriting saved widget settings and provide a More or Details path when content is omitted. A collapsed capped state does not scroll; expanded or Large content uses one designated internal vertical viewport. Text, cards, headers, and settings use width-safe wrapping, while horizontal scrolling is limited to intentional media or timeline regions. The six dashboard widgets are YouTube, Reddit Digest, Saved Posts, Sports, Weather, and Astronomy.

### 5.5 Layout Migration

`useWidgetLayout` (`src/renderer/src/hooks/useWidgetLayout.ts`) owns the dashboard views state. On load it migrates older layout shapes (where `widget_order` contained moduleIds directly, or `widget_instances` was empty) to the instance format, prunes ghost entries, and writes the migrated state back to storage transparently. Old format: `widget_order: ["youtube", "reddit_digest"]` → New format: instances `youtube_1`, `reddit_digest_1` etc. The default state is a single "Home" view containing YouTube, Reddit Digest, and Saved Posts.

### 5.6 Settings Rendering

The Settings route is composed explicitly from settings tabs and feature sections. Widget settings are rendered inline from each widget's own settings panel (for example `YouTubeSettingsPanel`, `RedditDigestSettingsPanel`, `SavedPostsSettingsPanel`, `SportsSettingsPanel`, `WeatherSettingsPanel`, `AstronomySettingsPanel`), not from the renderer registry. Adding a new module may still require a deliberate Settings UI entry if that module exposes app-level controls.

---

## 6. Key UI Behaviors

### 6.1 Dashboard Edit Mode

- `editMode` state lives in `Dashboard.tsx`.
- `DashboardToolbarActions` exposes the edit toggle and the add-widget and dashboard-view actions.
- In edit mode:
  - Each `WidgetWrapper` shows move controls (up, down, left, right) and a drag handle for repositioning.
  - Eye-icon toggle shows/hides individual widgets.
  - Widget name is shown inline with a pencil icon — clicking opens an inline text input for renaming. Pressing Enter or blurring commits; Escape cancels. Clearing the name (or setting it back to the module's default name) removes the custom label.
  - A trash icon removes the widget instance from the layout entirely.
  - `AddWidgetModal` adds a new instance of a registered module to the active dashboard view.
  - Dragging a widget onto another dashboard tab moves it to that view; `WidgetTransferDialog` handles move/copy between views.
- Drag-end, move, resize, rename, add, and remove all update the active layout through `useWidgetLayout` (`setActiveLayout`), which persists the dashboard views state via `settings:setDashboardViews`. Dashboard views themselves are created, renamed, duplicated, deleted, and reordered through `DashboardViewDialog`.
- Exiting edit mode simply sets `editMode = false`.
- Each widget settings panel exposes Small, Medium, and Large as a shared size control (`WidgetSizeControl`). The control remains visible but disabled outside Dashboard edit mode; changing it updates the instance size and canonical geometry without changing the widget's saved detail, view-mode, or card-density settings.

### 6.2 ntfy Onboarding Wizard

- `SavedPosts.tsx` derives the onboarding state from `reddit:getNtfyStaleness` plus raw `settings:get('ntfy_topic')` / `settings:get('ntfy_server_url')` values.
- If no topic is configured, it opens `NtfyOnboardingWizard`.
- Completing the wizard persists plain settings values, closes the wizard, and refreshes Saved Posts state.

### 6.3 Stale Script Badge

- `Sidebar.tsx` derives `hasStaleScripts` from the `useScripts()` hook result.
- The amber attention styling on the Script Manager nav item is rendered conditionally based on whether any returned script row has `is_stale = true`.

### 6.4 Theme Application

- `ThemeProvider` wraps the app in `main.tsx` (`<ThemeProvider><MemoryRouter><App /></MemoryRouter></ThemeProvider>`).
- On mount, it calls `settings:getTheme` → receives `{ id: string; tokens: Record<string,string> | null }` and loads user-created themes with `themes:list`.
  - `applyTheme()` sets `document.documentElement.setAttribute('data-theme', id)`. The CSS for built-in themes is statically bundled in the renderer stylesheet as `[data-theme="..."]` blocks.
  - When `tokens` is present (user-created themes), it injects a `<style id="custom-theme-vars">` tag whose body is `[data-theme="<id>"] { ... }` with the `tokens` object serialized as CSS custom properties. The previous tag is removed on each apply.
- `system` resolves to `light` or `dark` via `window.matchMedia('(prefers-color-scheme: dark)')`. While `system` is active, `ThemeProvider` listens for OS preference changes and re-applies the theme.
- `useTheme()` is exported from `providers/ThemeProvider.tsx` and exposes `{ theme, customThemes, refreshThemes, setTheme }`. `AppearanceTab` in `Settings.tsx` consumes it; `setTheme` calls `settings:setTheme`, re-reads the theme, and applies it. `ThemeCreatorDialog` creates custom themes.
- Custom theme tokens must satisfy a 4.5:1 contrast ratio for all foreground/background pairings. This is enforced by documentation convention in v1, not by code.

### 6.5 Reddit Digest View Config

Config is per-instance, stored under the settings key `reddit_digest_view_config:<instanceId>`. The full-page `RedditDigest` route uses the fixed instance key `reddit_digest_page`.

- `useRedditDigestConfig(instanceId)` loads config for the given instance. Falls back to the legacy global key `reddit_digest_view_config` on first load so existing saved preferences are preserved after migration.
- Config shape (`DigestViewConfig`): `sort_by`, `sort_dir`, `group_by`, `layout_mode`, `subreddit_mode` (`all` or `selected`), `selected_subreddits`, `subreddit_order`, `pinned_subreddits`, `week_mode`, `week_range_count`, `selected_week`, `max_posts_per_group`, and `hide_viewed`. Missing fields are filled from `DEFAULT_DIGEST_VIEW_CONFIG`, and the older `subreddit_filter` field is normalized into `subreddit_mode` / `selected_subreddits`.
- Controls for these options are in `RedditDigestSettingsPanel` and the `RedditDigest` route; the widget renders posts with `SubredditColumn` and `DigestPostRow`, with `useRedditDigestViewModel` deriving the display model.
- `subreddit_mode: "all"` shows all subreddits; `"selected"` restricts the widget to `selected_subreddits`.
- Filtering, sorting, and grouping are applied client-side in the renderer. No round-trip to main for config changes.
- Multiple Reddit Digest widget instances each maintain independent configs, enabling e.g. one instance pinned to r/rust + r/programming and another to r/gaming.

### 6.6 Live Script Output

- `useScripts()` subscribes to `scripts:output` push events and accumulates output chunks per run (`outputLines`).
- `ScriptManager` passes `outputLines` to `ScriptDetailPanel`, which shows the latest run's chunks in a "Live output" region and scrolls it into view as new chunks arrive.
- When a run completes, the "Running" state clears and the run appears in run history.

---

## 7. Folder Structure (Renderer)

The renderer source lives in `src/renderer/src/`. Listing is by area, not exhaustive; widget module folders contain many additional helper files.

```
src/renderer/src/
├── main.tsx                  React entry; wraps app in ThemeProvider > MemoryRouter
├── App.tsx                   Feature providers, AppShell (title bar, Sidebar, Routes, RadioPlayer), toasts
├── assets/                   Global CSS (main.css) and static assets
├── providers/
│   └── ThemeProvider.tsx     Applies theme to <html>; exports useTheme()
├── contexts/
│   ├── WidgetInstanceContext.tsx       Per-instance context (useWidgetInstance)
│   ├── DashboardTransferContext.tsx    Cross-dashboard transfer dialog trigger
│   ├── SidebarConfigContext.tsx        Sidebar order/hidden/collapsed state
│   ├── RadioPlayerContext.tsx          Sports radio player state
│   ├── YouTubeEnabledContext.tsx
│   ├── RedditDigestEnabledContext.tsx
│   ├── SavedPostsEnabledContext.tsx
│   ├── SportsEnabledContext.tsx
│   ├── WeatherEnabledContext.tsx
│   └── AstronomyEnabledContext.tsx
├── routes/
│   ├── Dashboard.tsx
│   ├── YouTube.tsx
│   ├── RedditDigest.tsx
│   ├── SavedPosts.tsx
│   ├── Sports.tsx
│   ├── AstronomyDetails.tsx
│   ├── ScriptManager.tsx
│   └── Settings.tsx
├── modules/
│   ├── registry.ts           Module registry (renderer side)
│   ├── youtube/              YouTubeWidget, ChannelRow, StreamPanel, VideoCarousel, VideoCard, YouTubeSettingsPanel
│   ├── reddit/               RedditDigestWidget, SubredditColumn, DigestPostRow, RedditDigestSettingsPanel, useRedditDigestViewModel
│   ├── saved-posts/          SavedPostsWidget, SavedPostsList, SavedPostCard, SavedPostsSettingsPanel, NtfyOnboardingWizard, StaleWarning, TagManagementModal, AddSavedPostModal
│   ├── sports/               SportsWidget (registered from index.ts), views, cards, SportsSettingsPanel, SportsSettingsTab
│   ├── weather/              WeatherWidget, Small/Medium/Large layouts, WeatherSettingsPanel, WeatherSettingsTab
│   └── astronomy/            AstronomyWidget, Small/Medium/Large layouts, AstronomyPrimitives, AstronomySettingsPanel
├── components/
│   ├── ui/                   shadcn/ui owned copies (alert-dialog, badge, button, card, clearable-input, dialog, input, scroll-area, select, separator, switch, sync-button, tabs, tooltip)
│   ├── onboarding/           OnboardingGate, OnboardingWizard, and per-step components
│   ├── icons/                Icon sets (sports)
│   ├── Sidebar.tsx
│   ├── WindowTitleBar.tsx
│   ├── NotificationsFlyout.tsx
│   ├── RadioPlayer.tsx
│   ├── WidgetWrapper.tsx
│   ├── WidgetErrorBoundary.tsx
│   ├── WidgetSizeControl.tsx
│   ├── WidgetTransferButton.tsx
│   ├── WidgetTransferDialog.tsx
│   ├── AddWidgetModal.tsx
│   ├── DashboardToolbarActions.tsx
│   ├── DashboardViewDialog.tsx
│   ├── FeaturesSettingsTab.tsx
│   ├── ThemeCreatorDialog.tsx
│   ├── WhatsNewDialog.tsx
│   ├── ReleaseNotesView.tsx
│   ├── UpdateToast.tsx
│   ├── AstronomyDetailsLink.tsx
│   ├── RelativeTime.tsx
│   └── SavedTimeLabel.tsx
├── hooks/
│   ├── useWidgetLayout.ts      Dashboard views and layout state, migration, persistence
│   ├── useFeatureEnablement.ts
│   ├── useSidebarConfig.ts
│   ├── useYouTubeChannels.ts, useYouTubeVideos.ts, useYouTubeVideosFiltered.ts, useYouTubeViewConfig.ts
│   ├── useRedditDigest.ts, useRedditDigestConfig.ts, useRedditDigestWeeks.ts
│   ├── useSavedPosts.ts, useSavedPostsConfig.ts, useSavedPostsSummary.ts, useNtfyStaleness.ts
│   ├── useSportsViewConfig.ts
│   ├── useWeatherConfig.ts, useWeatherLocations.ts, useWeatherSettings.ts, useWeatherSnapshot.ts
│   ├── useAstronomyConfig.ts, useAstronomySnapshot.ts, useAstronomyStatus.ts
│   ├── useScripts.ts, useScriptNotifications.ts
│   ├── useSyncState.ts, useNowMilliseconds.ts, useEditorEscape.ts
│   └── youtube-updated-subscription.ts
└── lib/
    ├── utils.ts              cn() helper (shadcn convention)
    ├── time.ts               Relative time formatting helpers
    ├── dashboard-icons.tsx   Dashboard view icon glyphs
    ├── ntfyNotifications.ts, ntfyWarningDismissal.ts
    ├── onboardingReadiness.ts
    ├── release-notes.ts
    └── subreddits.ts
```

Shared (cross-process) grid logic lives outside the renderer in `src/shared/dashboard-grid.ts`.
