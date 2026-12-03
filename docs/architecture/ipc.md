# IPC Channel Registry — Personal News Dashboard

**Project:** personal-news
**Last verified:** 2026-12-01

`src/shared/ipc-types.ts` (the `IPC` const) is the source of truth for channel names and payload types. This document groups the channels by prefix and records the trust model and ownership. It does not duplicate every payload; read the named interfaces in `ipc-types.ts` for exact shapes.

---

## 1. Conventions

- **Invoke channels** (renderer calls, main handles): `ipcRenderer.invoke` / `ipcMain.handle`, returning a Promise. Named `domain:verb` or `domain:verbNoun`.
- **Push channels** (main sends, renderer listens): `webContents.send` / `ipcRenderer.on`. Named `domain:eventName` (for example `youtube:updated`, `sync:stateChanged`).
- **Sync bootstrap channels** (preload only): `ipcRenderer.sendSync` / `ipcMain.on`, used before first paint. See section 2.
- Mutations commonly return `IpcMutationResult` (`{ ok: boolean; error: string | null }`). Long-running refresh channels additionally carry `SyncCancelFields` (`cancelled?`, `progress?`) from `src/shared/sync.ts`.
- Push events that mean "data changed" usually carry no payload; the renderer re-queries through the matching invoke channel.
- Channel constants are imported from `src/shared/ipc-types.ts` by main, preload, and renderer. Add new channels there first, then register a handler in main and update the allowlists in `src/main/security/ipc-policy.ts`.

---

## 2. Trust Model

### Preload surface

`src/preload/index.ts` exposes one object, `window.api`, through `contextBridge.exposeInMainWorld`. It has two methods:

```typescript
window.api = {
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>,
  on: (channel: string, listener: (...args: unknown[]) => void) => () => void, // returns the unsubscribe cleanup
}
```

- `invoke` rejects unless the channel is in `RENDERER_TO_MAIN_CHANNELS`.
- `on` throws unless the channel is in `MAIN_TO_RENDERER_CHANNELS`. It returns a cleanup function; there is no separate `off`. `contextBridge` proxies function arguments on every crossing, so a later `off(listener)` would never match the registered wrapper.
- Separately from `window.api`, the preload script calls `ipcRenderer.sendSync` for `settings:getThemeSync` and `settings:getSidebarConfigSync` at load time to apply the theme and sidebar-collapsed state before first paint. These two channels are deliberately excluded from `RENDERER_TO_MAIN_CHANNELS`, so renderer code cannot reach them.

### Allowlists (`src/main/security/ipc-policy.ts`)

- `MAIN_TO_RENDERER_CHANNELS` is an explicit set (section 3).
- `RENDERER_TO_MAIN_CHANNELS` is computed from `IPC`: every channel whose name matches the prefix pattern below, minus any channel in `MAIN_TO_RENDERER_CHANNELS`, minus the two sync bootstrap channels.

| Allowed prefix                                                         | Notes                                                                                                                                                                         |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `window:`                                                              | Only `minimize`, `toggleMaximize`, `close`, `getState`. `window:stateChanged` is push-only.                                                                                   |
| `updates:`                                                             | Only `getStatus`, `checkForUpdates`, `installUpdate`, `getPendingWhatsNew`, `getCurrentReleaseNotes`, `acknowledgeWhatsNew`, `simulateStatus`. `updates:status` is push-only. |
| `weather:`, `astronomy:`, `sports:`, `youtube:`, `reddit:`, `scripts:` | Push channels in these prefixes are excluded by the main-to-renderer set.                                                                                                     |
| `settings:`                                                            | Excludes the two sync bootstrap channels.                                                                                                                                     |
| `sync:`                                                                | `cancel` and `getState` are invokable; `sync:stateChanged` is push-only.                                                                                                      |
| `themes:`, `devTestData:`, `shell:`, `dialog:`                         | `devTestData:updated` is push-only.                                                                                                                                           |

`app:` is not in the renderer-to-main pattern; `app:showTrayHint` is push-only.

### Harness-only channel

`updates:simulateStatus` is excluded from `RENDERER_TO_MAIN_CHANNELS` unless the process was launched with `PERSONAL_NEWS_ELECTRON_HARNESS=1`. The main process also registers its handler only when `isElectronHarnessRun()` is true, which requires an unpackaged build and the same environment variable. In normal runs the channel has neither a preload route nor a handler.

### Sender verification (`src/main/ipc/index.ts`)

All handlers register through `guardedIpcMain`, a wrapper around `ipcMain.handle` / `ipcMain.on`. Each call runs `isTrustedIpcSender`:

- the sender must be the single trusted `webContents` set via `setTrustedIpcWebContents`;
- the event's frame must be that webContents' main frame;
- the frame URL must pass `isTrustedRendererUrl`: the packaged `renderer/index.html` file, or the dev-server URL when unpackaged.

Untrusted `invoke` calls throw `Untrusted IPC sender.`. Untrusted sync calls to the two bootstrap channels get a `null` return value (`setSyncIpcRejectionResult`); the preload falls back to default theme and sidebar state.

### Generic settings gate

`settings:get` and `settings:set` accept only keys that pass `isAllowedGenericSettingKey` (a fixed key list plus per-instance `*_view_config:<id>` prefixes), and feature-flag and legacy-boolean keys are value-validated by `isValidGenericSettingValue`. Some keys are readable only in harness mode. Secrets such as the encrypted YouTube API key are never served through the generic channels; use the dedicated `settings:*YouTubeApiKey*` channels.

---

## 3. Main-to-Renderer Push Channels

The full `MAIN_TO_RENDERER_CHANNELS` set (17 channels):

| Channel                       | Sender                                | Payload                           |
| ----------------------------- | ------------------------------------- | --------------------------------- |
| `app:showTrayHint`            | `src/main/index.ts`                   | none                              |
| `window:stateChanged`         | `src/main/index.ts`                   | `WindowState`                     |
| `updates:status`              | `src/main/ipc/index.ts`               | `UpdateStatusEvent`               |
| `weather:updated`             | `src/main/sources/weather/index.ts`   | none                              |
| `astronomy:updated`           | `src/main/sources/astronomy/index.ts` | object with `locationIds`         |
| `sports:dataUpdated`          | `src/main/sources/sports/index.ts`    | `SportsDataUpdatedEvent`          |
| `sports:fetchWarning`         | `src/main/sources/sports/index.ts`    | `SportsDataFetchWarningEvent`     |
| `youtube:updated`             | `src/main/ipc/index.ts`               | none                              |
| `youtube:videoWatchedChanged` | `src/main/ipc/index.ts`               | `YoutubeVideoWatchedChangedEvent` |
| `reddit:updated`              | `src/main/ipc/index.ts`               | none                              |
| `reddit:digestViewedChanged`  | `src/main/ipc/index.ts`               | `DigestViewedChangedEvent`        |
| `reddit:ntfyIngestComplete`   | `src/main/sources/reddit/index.ts`    | `NtfyIngestCompleteEvent`         |
| `scripts:output`              | `src/main/ipc/index.ts`               | `ScriptOutputChunk`               |
| `scripts:runComplete`         | `src/main/ipc/index.ts`               | `ScriptRunCompleteEvent`          |
| `scripts:updated`             | `src/main/ipc/index.ts`               | none                              |
| `devTestData:updated`         | `src/main/ipc/index.ts`               | none                              |
| `sync:stateChanged`           | `src/main/sync/electron-bridge.ts`    | `SyncStateSnapshot`               |

---

## 4. Channel Groups (Renderer to Main)

Handlers live in `src/main/ipc/index.ts` (`registerIpcHandlers`) unless a different owner is named. Payloads are shown only where `ipc-types.ts` or the handler confirms them.

### 4.1 `window:`

| Channel                 | Purpose                      | Returns                                                   |
| ----------------------- | ---------------------------- | --------------------------------------------------------- |
| `window:minimize`       | Minimize the sender's window | void                                                      |
| `window:toggleMaximize` | Toggle maximize/restore      | void                                                      |
| `window:close`          | Close the sender's window    | void                                                      |
| `window:getState`       | Current window state         | `WindowState` (`platform`, `isMaximized`, `isFullScreen`) |

### 4.2 `updates:`

| Channel                          | Purpose                                                    | Returns                                                       |
| -------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------- |
| `updates:getStatus`              | Latest cached update status                                | `UpdateStatusEvent`                                           |
| `updates:checkForUpdates`        | Trigger an update check (delegates to the updater service) | `IpcMutationResult`                                           |
| `updates:installUpdate`          | Install a downloaded update and restart                    | `IpcMutationResult`                                           |
| `updates:getPendingWhatsNew`     | Release notes not yet acknowledged                         | `WhatsNewPayload \| null`                                     |
| `updates:getCurrentReleaseNotes` | Release notes for the running version                      | see `ReleaseNotes` in `src/shared/release-notes-markdown.mjs` |
| `updates:acknowledgeWhatsNew`    | Mark the what's-new notes as seen                          | see handler                                                   |
| `updates:simulateStatus`         | Harness only (section 2)                                   | `IpcMutationResult`; args `SimulateUpdateStatusRequest`       |

### 4.3 `settings:`

| Channel                                                           | Purpose                                                       | Args / Returns                                                 |
| ----------------------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------- |
| `settings:get` / `settings:set`                                   | Generic key/value access, gated by the allowlist in section 2 | `[key]` returns `string \| null`; `[key, value]`               |
| `settings:getWidgetLayout` / `settings:setWidgetLayout`           | Legacy single-layout widget state                             | `WidgetLayout`                                                 |
| `settings:getDashboardViews` / `settings:setDashboardViews`       | Multi-page dashboard views                                    | `DashboardViewsState`; set takes `DashboardViewsMutation`      |
| `settings:getSidebarConfig` / `settings:setSidebarConfig`         | Sidebar configuration                                         | `SidebarConfig`                                                |
| `settings:getTheme` / `settings:setTheme`                         | Active theme id and, for custom themes, its tokens            | `ThemeInfo` (`{ id, tokens: Record<string, string> \| null }`) |
| `settings:getYouTubeApiKeyStatus`                                 | Whether a key is stored, without the key                      | `YouTubeApiKeyStatus` (`isSet`, `suffix`)                      |
| `settings:setYouTubeApiKey` / `settings:clearYouTubeApiKey`       | Store (encrypted with `safeStorage`) or remove the key        | see handlers                                                   |
| `settings:setRssPollInterval` / `settings:setNtfyPollInterval`    | Persist poll interval and reapply the scheduler               | `[minutes: number]`                                            |
| `settings:setSavedPostsIngestDelay`                               | Persist the saved-posts ingest delay                          | see handler                                                    |
| `settings:getYouTubeViewConfig` / `settings:setYouTubeViewConfig` | YouTube view configuration                                    | `YouTubeViewConfig`                                            |
| `settings:getNotificationPrefs` / `settings:setNotificationPrefs` | Desktop notification preferences                              | `NotificationPreferences`                                      |
| `settings:getOnboardingState`                                     | Onboarding status                                             | `OnboardingState`                                              |
| `settings:completeOnboarding` / `settings:markFeaturesSeen`       | Record onboarding progress                                    | see `onboarding-state`                                         |
| `settings:getSportsSettings` / `settings:updateSportsSettings`    | Sports settings (handler: `src/main/sources/sports/ipc.ts`)   | `SportsSettings`                                               |

Sync bootstrap only (not invokable): `settings:getThemeSync` returns `ThemeInfo`; `settings:getSidebarConfigSync` returns `SidebarConfig`.

### 4.4 `themes:`

| Channel                           | Purpose                                                                     | Returns                                             |
| --------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------- |
| `themes:list`                     | User-created themes                                                         | `ThemeRow[]` (`id`, `name`, `tokens`, `created_at`) |
| `themes:create` / `themes:update` | Create or update a custom theme                                             | see handlers                                        |
| `themes:delete`                   | Delete a custom theme; built-in ids (`system`, `light`, `dark`) are refused | `IpcMutationResult`                                 |
| `themes:export`                   | Export a theme to a file                                                    | see handler                                         |
| `themes:import`                   | Pick a file and import a theme                                              | `ThemeImportResult`                                 |

### 4.5 `youtube:`

| Channel                                                  | Purpose                                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `youtube:getChannels`                                    | List channels (`YtChannel[]`)                                                        |
| `youtube:addChannel` / `youtube:removeChannel`           | Add by id or URL (needs the API key) / remove with cached videos                     |
| `youtube:setChannelEnabled` / `youtube:setChannelNotify` | Per-channel visibility and notification flags                                        |
| `youtube:getVideos`                                      | Cached videos for a channel (`YtVideo[]`)                                            |
| `youtube:getVideosFiltered`                              | `YouTubeVideosFilterOptions` in, `YouTubeVideosFilterResult` (`videos`, `total`) out |
| `youtube:pollNow`                                        | Immediate RSS poll; returns `IpcMutationResult` plus `SyncCancelFields`              |
| `youtube:clearVideosCache`                               | Clear cached videos (`YouTubeCacheClearResult`)                                      |
| `youtube:setVideoWatched` / `youtube:markChannelWatched` | Watched state; emits `youtube:videoWatchedChanged`                                   |

### 4.6 `reddit:`

Digest and Saved Posts share this prefix.

| Channel                                                                                         | Purpose                                                                                   |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `reddit:getDigestPosts`                                                                         | `RedditDigestPostsRequest` in, flat `DigestPost[]` out (grouping is done in the renderer) |
| `reddit:getDigestWeeks`                                                                         | Stored weekly snapshots (`DigestWeekSummary[]`)                                           |
| `reddit:setDigestPostViewed` / `reddit:bulkSetDigestViewed`                                     | Viewed state; the bulk request is `RedditDigestBulkSetViewedRequest`                      |
| `reddit:getDigestViewedAnalytics`                                                               | Viewed analytics (`RedditDigestViewedAnalyticsRequest`)                                   |
| `reddit:pruneDigestPosts`                                                                       | Delete a week or keep the newest N weeks (`PruneDigestOptions`)                           |
| `reddit:exportDigest`                                                                           | Export Reddit Digest settings and posts to a JSON file (`RedditDigestExportResult`)       |
| `reddit:validateDigestSubreddit` / `reddit:syncDigestSubreddits`                                | Validate a subreddit name; sync the digest subreddit list                                 |
| `reddit:getSavedPostsSummary`                                                                   | Recent saved posts for the dashboard widget (`SavedPostSummary[]`)                        |
| `reddit:getSavedPosts`                                                                          | Search/filter/paginate saved posts (`SavedPost`)                                          |
| `reddit:setSavedPostViewed` / `reddit:bulkSetSavedViewed` / `reddit:bulkSetSelectedSavedViewed` | Viewed state for one, filtered, or selected posts                                         |
| `reddit:getSavedViewedAnalytics`                                                                | Saved-posts viewed analytics                                                              |
| `reddit:createSavedPost` / `reddit:previewSavedPostMetadata`                                    | Manual add and metadata preview                                                           |
| `reddit:updateSavedPostNote` / `reddit:updatePostTags`                                          | Note and tags on a post                                                                   |
| `reddit:getAllTags` / `reddit:renameTag` / `reddit:deleteTag`                                   | Tag management across posts                                                               |
| `reddit:pollNtfy`                                                                               | Immediate ntfy poll; `NtfyPollResult`; fails when no topic is configured                  |
| `reddit:getNtfyStaleness`                                                                       | `NtfyStaleness` (`lastPolledAt`, `isStale`, `topicConfigured`, `summary`)                 |
| `reddit:clearSavedPosts` / `reddit:deleteSavedPosts`                                            | Bulk deletion of saved posts                                                              |

### 4.7 `scripts:`

| Channel                                                      | Purpose                                                               |
| ------------------------------------------------------------ | --------------------------------------------------------------------- |
| `scripts:getAll`                                             | Registered scripts with last run (`ScriptWithLastRun[]`)              |
| `scripts:update`                                             | Edit a script (`ScriptUpdateInput`); returns `IpcMutationResult`      |
| `scripts:setSchedule` / `scripts:setEnabled`                 | Schedule (`ScriptScheduleInput`) or auto-run toggle                   |
| `scripts:run` / `scripts:cancel`                             | Run now / stop a running script                                       |
| `scripts:getRunHistory`                                      | Run history (`ScriptRunRecord[]`)                                     |
| `scripts:getNotifications` / `scripts:markNotificationsRead` | Persisted notifications; mark returns `ScriptNotificationsReadResult` |

### 4.8 `weather:`

Handlers delegate to `src/main/sources/weather/index.ts`.

| Channel                                                                    | Purpose                                             |
| -------------------------------------------------------------------------- | --------------------------------------------------- |
| `weather:searchLocations`                                                  | Geocoding search (`WeatherSearchResult`)            |
| `weather:getLocations` / `weather:saveLocation` / `weather:removeLocation` | Saved locations (`WeatherLocation`)                 |
| `weather:getSnapshot` / `weather:refresh`                                  | Cached snapshot (`WeatherSnapshot`) / force refresh |
| `weather:getSettings` / `weather:setSettings`                              | `WeatherSettings`                                   |
| `weather:getStatus`                                                        | `WeatherStatus`                                     |

### 4.9 `astronomy:`

Handlers delegate to `src/main/sources/astronomy/index.ts`.

| Channel                                           | Purpose                                                |
| ------------------------------------------------- | ------------------------------------------------------ |
| `astronomy:getSnapshot`                           | `AstronomySnapshot`                                    |
| `astronomy:refresh` / `astronomy:refreshAll`      | Refresh one location or all (`AstronomyRefreshResult`) |
| `astronomy:getSettings` / `astronomy:setSettings` | `AstronomySettings`                                    |
| `astronomy:getStatus`                             | `AstronomyStatus`                                      |

### 4.10 `sports:`

Handlers are registered by `registerSportsIpcHandlers` in `src/main/sources/sports/ipc.ts`. The two sports settings channels are in section 4.3.

| Channel                                                                     | Purpose                                     |
| --------------------------------------------------------------------------- | ------------------------------------------- |
| `sports:getTodayEvents` / `sports:getTeamEvents` / `sports:getEventDetails` | Event data                                  |
| `sports:getStandings`                                                       | League standings                            |
| `sports:getTrackedTeams` / `sports:addTeam` / `sports:removeTeam`           | Tracked teams (`TrackedTeam[]`)             |
| `sports:setTeamEnabled` / `sports:setTeamOrder`                             | Team visibility and ordering                |
| `sports:getLeagues` / `sports:addLeague` / `sports:removeLeague`            | League management                           |
| `sports:searchTeams`                                                        | Team search                                 |
| `sports:refresh` / `sports:refreshBadges`                                   | Refresh event data / team badges            |
| `sports:getStatus`                                                          | Per-sport sync status (`SportSyncStatus[]`) |
| `sports:searchRadioStations` / `sports:resolveRadioStream`                  | Radio station lookup and stream resolution  |

### 4.11 `sync:`

Cancellation for long-running refreshes is coordinated by `syncRegistry` (`src/main/sync/registry.ts`).

| Channel         | Purpose               | Args / Returns                                                                                              |
| --------------- | --------------------- | ----------------------------------------------------------------------------------------------------------- |
| `sync:cancel`   | Cancel running syncs  | `[{ keys: SyncKey[] }]` (at most 16 valid keys) returns `SyncCancelResult` (`ok`, `error`, `cancelledKeys`) |
| `sync:getState` | Current running syncs, including available attempted-unit progress | `SyncStateSnapshot` (`seq`, `runs`; each run may include `progress: { completed, total }`) |

`SyncKey` is `weather`, `astronomy`, `youtube`, `saved_posts`, `sports:<sport>`, or `sports-badges:<sport>`. Changes are pushed on `sync:stateChanged`. A run's optional `progress` appears after its total is known; `completed` counts attempted units, including units that did not commit. Stopping runs retain their latest progress.

### 4.12 `shell:` and `dialog:`

| Channel                 | Purpose                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------ |
| `shell:openExternal`    | Open an `http(s)` URL (validated by `parseExternalHttpUrl`; credentials in the URL are rejected) |
| `shell:openPath`        | Open a path in the OS shell                                                                      |
| `dialog:showOpenFolder` | Native folder picker                                                                             |

### 4.13 `devTestData:`

Local fixture data for development and the Electron harness. Mutating channels emit `devTestData:updated` plus the per-feature update events.

| Channel                                                                               | Purpose                                                                                           |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `devTestData:getStatus`                                                               | `DevTestDataStatus` (`available`, `active`, `latestVersion`, `appliedVersion`, `updateAvailable`) |
| `devTestData:seed` / `devTestData:update` / `devTestData:reset` / `devTestData:clear` | Fixture lifecycle                                                                                 |

### 4.14 `app:`

No invoke channels. `app:showTrayHint` is push-only (section 3): sent the first time a close is redirected to the tray.

---

## 5. Keeping This Document Current

When adding or renaming a channel:

1. Update the `IPC` const and payload types in `src/shared/ipc-types.ts`.
2. Register the handler in `src/main/ipc/index.ts` (or the owning module such as `src/main/sources/sports/ipc.ts`).
3. Confirm the prefix or name is covered by `src/main/security/ipc-policy.ts`; add push channels to `MAIN_TO_RENDERER_CHANNELS`.
4. Update the relevant group above and bump **Last verified**.
