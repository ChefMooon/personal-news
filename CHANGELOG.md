# Changelog

All notable changes to this project are documented in this file.

The format follows Keep a Changelog, and this project uses Semantic Versioning.

## [1.7.1] - 2026-12-07

### Added

- Added a clear button to the search fields on the Saved Posts and YouTube pages.
- Added a progress ring and progress details to Sports sync controls.
- Added a subtle orbiting activity cue to the Sports sync progress ring, hidden under reduced-motion preferences.

### Fixed

- Sports startup refresh now honors the stale-minutes setting, and one failed league no longer forces a full re-sync on every launch.

## [1.7.0] - 2026-12-01

### Added

- Added custom sport icons and labels (including Hockey) across Sports views.
- Added a JSON export of your Reddit Digest posts and subreddit list.
- Made manual syncs cancellable.
- Added Saved Posts notes, body links and tooltips, with the full saved date and time shown on hover.
- Added a themed update notification.
- Moved the Astronomy details link to an icon button in the card header.

### Changed

- Deprecated Reddit Digest: it is hidden from first-run setup and Add Widget, and existing digests keep working. Banners offer the data export. Saved Posts is unaffected.
- Refreshed Saved Posts cards with a tinted note style.

## [1.6.2] - 2026-11-18

### Changed

- Improved release notes so update information is displayed safely and consistently.

### Fixed

- Made the Sports Next Up card keep the same information and behavior as the Today card.
- Added a clear fallback when an update release-notes link cannot be opened.

## [1.6.1] - 2026-11-13

### Fixed

- Fixed a startup issue that could prevent Sports event locations from being available on existing installations.

## [1.6.0] - 2026-11-12

### Added

- Added a first-run setup experience with controls for enabling app features.
- Added PWHL and WNBA tracking, plus team locations and featured next-up games in Sports.
- Added What's New notes around app updates.

### Changed

- Improved Weather and Sports updates, including clearer astronomy glyph colors.

### Fixed

- Improved update installation recovery and notifications.
- Kept Saved Posts relative-time labels current.
- Stabilized YouTube widget layouts and settings.
- Updated widget editors so Escape closes only the innermost open layer.

## [1.5.2] - 2026-10-29

### Added

- Save links from across the web directly to Saved Posts, with previews where available.
- Improved saving X and Bluesky posts, including clearer post previews and duplicate handling.

### Fixed

- Reddit links can now be saved without API access.
- Fixed card header spacing and scrollbar shifts that could disrupt widget layouts.

### Security

- Strengthened app isolation and safeguards for requests made by content sources.

## [1.5.1] - 2026-10-26

### Changed

- Updated the tray icon artwork for a clearer appearance.

### Fixed

- Fixed Saved Posts so newly shared ntfy links can be ingested.
- Improved Sports widget reliability and efficiency when retrieving updates.

## [1.5.0] - 2026-10-20

### Added

- Added a full Astronomy details page with location-aware links for observing information.
- Added configurable channel counts for large YouTube widgets.
- Added Saved Posts previews, multi-column layouts, and a quick peek action.

### Changed

- Improved responsive layouts and content navigation across Astronomy, Sports, Weather, and Saved Posts widgets.
- Made dashboard editing controls more compact and easier to use, and moved YouTube channel disclosure into the widget header.

### Fixed

- Fixed content visibility, paging, and layout issues in compact and large widgets, including Weather forecast navigation and Saved Posts scrolling.

## [1.4.3] - 2026-09-23

### Fixed

- Fixed Sports game history so postponed fixtures are not shown as completed games.
- Fixed the Saved Posts widget when its topic is not configured.

## [1.4.2] - 2026-09-21

### Fixed

- Fixed Weather hourly forecast colors so flat temperatures retain the correct color and temperature trends transition more smoothly.
- Fixed widget editors being clipped when dashboard widget sizes change.

## [1.4.1] - 2026-08-31

### Fixed

- Improved Sports widget reliability by tolerating temporary provider failures during refreshes.
- Improved Weather hourly forecast indicators so conditions are represented more clearly.
- Fixed Weather alert dialog placement so alerts appear in the correct position.

## [1.4.0] - 2026-08-28

### Added

- Added an Astronomy widget with astronomy data, detailed views, and an astronomy summary strip in the Weather widget.
- Added Astronomy refresh settings so data updates can be configured from Settings.
- Added bulk selection and action controls to Saved Posts.
- Improved Saved Posts tag management for faster organization and editing.
- Added duplicate detection for ntfy-ingested Saved Posts to prevent repeated imports.

### Changed

- Improved dashboard layouts with responsive widget sizing and more flexible arrangements across screen sizes.
- Refined Weather forecast cards and Reddit Digest columns for clearer, more consistent layouts.
- Added snapshot update times to Astronomy views so you can see how current the displayed data is.

### Fixed

- Kept Dashboard toolbar and edit-mode controls compact and aligned on a single row.
- Fixed Reddit Digest layout behavior so subreddit columns remain properly arranged.

## [1.3.4] - 2026-07-27

### Added

- Added manual link ingestion for Saved Posts so links can be imported directly from the app.
- Added configurable sequential processing for Saved Posts batches, including a delay option to pace ingestion.
- Added duplicate URL handling and deduplication support to reduce repeated Saved Posts imports.

### Changed

- Improved Saved Posts ntfy ingestion with better error handling and clearer warning/notification feedback.

## [1.3.3] - 2026-07-24

### Added

- Added tooltip to collapsed sidebar

### Fixed

- Fixed reddit short url saved post ingestion
- Ensure league row exists when upserting teams and events into db

## [1.3.2] - 2026-05-29

### Added

- Added pagination for upcoming livestreams so you can browse larger stream queues without overwhelming the panel.
- Added subreddit tag migration support in Saved Posts to improve filtering and organization for existing data.
- Added Sidebar configuration wiring so sidebar personalization changes are applied consistently across the app.

### Changed

- Improved Saved Posts filtering and subreddit selection behavior, making it easier to narrow content by source and tags.
- Improved Weather widget data handling and condition mapping, with more responsive refresh behavior from updated polling defaults.

### Fixed

- Fixed Sidebar collapsed state persistence so the sidebar stays in your preferred expanded or collapsed mode.
- Fixed Saved Posts tag composer suggestion behavior to better restore expected tag suggestions.
- Fixed a missing shared sidebar configuration IPC constant that could cause sidebar settings sync issues.

## [1.3.1] - 2026-04-23

### Changed

- Improved Sports widget live score coverage by adding an ESPN fallback path and better team name matching, so updates are more reliable across different matchups.

## [1.3.0] - 2026-04-14

### Added

- Added a customizable app title bar with native window controls and a notifications button for quicker access to unread alerts.
- Added a Sidebar settings tab that lets you reorder sidebar entries and hide optional sections without disabling their underlying features.
- Added a `Current + all` Weather widget display mode so one widget can show current conditions alongside both hourly and daily forecasts.
- Added a `No tags` filter in Saved Posts so you can quickly find items that still need tagging.

### Changed

- Improved the Reddit Digest page and widget column layouts so subreddit columns resize more naturally across available dashboard space.

### Fixed

- Tightened the Dashboard header layout and spacing to keep top-level controls more compact and usable.
- Polished the Sports widget refresh control for a more consistent inline action in the widget header.

## [1.2.0] - 2026-04-08

### Added

- Added a Weather widget with dashboard integration, shared location management, widget-level settings, and multiple compact forecast display modes.
- Added a Sports widget with tracked teams, league and event data, configurable widget views, and a Today games strip for quick access to live and upcoming matchups.
- Added dashboard view management, including creating, editing, duplicating, and deleting views, plus moving or copying widgets between views.
- Added editing for Saved Posts notes and tags, along with expanded saved-post actions and analytics handling.
- Added one-off subreddit syncs in Reddit Digest settings for manual refreshes on demand.

### Changed

- Expanded sports settings with configurable poll intervals, startup refresh staleness thresholds, clearer refresh success messages, and improved sport selection and widget defaults.
- Improved YouTube video handling with better livestream lifecycle support and database updates for video state management.
- Optimized weather hourly forecast mapping and indexing for more efficient weather data handling.
- Added dashboard icon mappings and supporting resources for broader icon coverage across the app.

### Fixed

- Fixed broken tray icon assets.
- Updated YouTube IPC refresh behavior so the app emits a post-check update event after channel checks complete.

## [1.1.0] - 2026-03-30

### Changed

- Consolidated Settings tabs by merging Features and App Behavior into a single General tab.
- Reorganized General settings into dedicated About, Features, and App Behavior sections for clearer navigation.
- Added backward compatibility for legacy settings query params (`tab=features` and `tab=app-behavior`) by mapping both to `tab=general`.

### Fixed

- Updated YouTube watched-state synchronization so per-channel watched counters update immediately when a video is opened or manually toggled watched/unwatched.
- Replaced broad watched-state refresh behavior with targeted state updates to prevent the visible widget refresh flash when changing watched status.
- Improved auto-update status handling with clearer user feedback and error messages.

## [1.0.0] - 2026-03-24

### Added

- Initial release of Personal News Dashboard as an Electron desktop app.
- Unified dashboard with configurable widget layout and drag-and-drop ordering.
- YouTube widget with channel management, RSS-based ingestion, and video/stream views.
- Reddit Digest widget for weekly top posts from selected subreddits.
- Saved Posts workflow using ntfy.sh ingestion for Reddit, X/Twitter, Bluesky, and generic links.
- Script Manager with manual and scheduled Python script execution, run history, and notifications.
- Local-first storage model using local persistence for settings and content.
- Optional desktop notifications, plus tray integration with close-to-tray and minimize-to-tray behavior.
- Build and packaging support for production installers and release workflow.
