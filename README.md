# Personal News Dashboard

An Electron desktop application that brings YouTube, sports, weather, astronomy, saved links, and managed scripts into one configurable local-first dashboard.

> **AI disclosure:** This software was built with AI assistance under human design and review. Found a problem? Please report it.

See [Security and privacy](docs/SECURITY.md) for information about local storage, network connections, credentials, and scripts.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/images/dashboard-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="./docs/images/dashboard-light.png">
  <img src="./docs/images/dashboard-light.png" alt="Personal News Dashboard showing the weather, sports, astronomy, saved posts and YouTube widgets">
</picture>

## Download

**[Download the latest Windows installer](https://github.com/ChefMooon/personal-news/releases/latest)** (`Personal-News-<version>-Setup-x64.exe`)

- Windows is the only published platform.
- The installer is unsigned, so Windows SmartScreen may show a warning. Code signing is not yet configured.

## Screenshots

More screenshots, in light and dark, are in the [screenshot gallery](docs/screenshots.md).

## Features

- **Unified Dashboard**: View all your content sources in one place with a customizable layout
- **YouTube Integration**: Browse recent videos and live streams from configured channels via RSS, with zero-API-call overhead for unchanged content
- **Saved Posts**: Save Reddit, X/Twitter, Bluesky, and other links from mobile via ntfy.sh and review them in the dashboard
- **Script Manager**: Run Python scripts manually or on a schedule; view output and run history
- **Sports**: Scores, schedules, and standings for the teams you follow.
- **Astronomy**: Sun, moon, and planet times for your saved locations. Uses your Weather locations.
- **Weather**: Track current conditions and forecasts for saved locations with per-widget display settings and threshold-based bad-weather alerts
- **Notifications and Tray**: Optional desktop notifications plus configurable close-to-tray and minimize-to-tray behavior
- **Drag-and-Drop Layout**: Customize your dashboard by reordering widgets
- **Local-First**: All data is stored locally; no cloud sync or external accounts required (except API keys for data sources)

Reddit Digest was deprecated in v1.7.0. Existing digests keep working and can be exported as JSON. Saved Posts is unaffected.

## Getting started

**To launch:** Windows 10+; nothing else required.

**Optional setup:** A [YouTube Data API v3 key](https://developers.google.com/youtube/registering_an_application) for YouTube channels and an [ntfy.sh topic](https://ntfy.sh/docs/subscribe/#web) for Saved Posts.

macOS and Linux support source-based development and local builds.

## First-Run Setup

Personal News opens a first-run onboarding wizard:

1. **Pick**: Choose which features to enable. Features that require setup (such as YouTube and Saved Posts) start unchecked; the other optional features start checked.
2. **Setup**: Follow the skippable in-app setup steps for each selected feature that requires setup (for example, adding the YouTube Data API key and channels, or setting up the ntfy.sh topic).
3. **Finish**: Review the enabled-feature summary and finish; you can finish even when setup is incomplete.

Quitting before completing onboarding leaves it eligible to appear again on a later launch. After onboarding, configure remaining details (API keys, saved locations, scheduled scripts) via Settings (see [Configuration](#configuration)). Scripts are always available and are registered manually rather than through onboarding. Once configured, your dashboard will populate with content from all enabled sources.

## Daily Use

1. Open the app: your dashboard loads with the latest content from each source
2. Click any content card to open it in your default browser
3. Drag widgets to rearrange your layout (saved automatically)
4. Enable or disable sources in Settings → Features to show/hide them without losing configuration
5. Check Saved Posts or run Scripts from the left menu

## Configuration

All settings are stored locally in the app. To reconfigure:

- **Settings** → Enter or update API keys and per-source options
- **YouTube Settings** → Enable/disable individual channels, adjust RSS polling interval
- **Saved Posts Settings** → Manage your ntfy.sh topic and optional custom server URL
- **Weather Settings** → Manage saved locations, refresh interval, units, and alert thresholds
- **Script Manager** → Register scripts, adjust schedule intervals, view run history

## Troubleshooting

<details><summary>Dashboard is empty</summary>

Check that at least one source is configured in Settings. Ensure API keys are valid and content exists in those sources.
</details>

<details><summary>YouTube widget shows nothing</summary>

Verify your YouTube Data API v3 key and that you have added valid channel names. Check that channels are enabled (toggle in YouTube Settings).
</details>

<details><summary>Saved Posts not updating</summary>

The app polls ntfy.sh on startup and on a configurable interval afterward. Use the warning's "Sync Now" button or check that your phone is sending messages to the configured topic.
</details>

<details><summary>Scripts not running</summary>

Verify the script path is valid and the file is executable. Check the run history in Script Manager for error output.
</details>

## Development

Use Node.js 22.12 or later and npm 9 or later. Source setup, native dependencies, and packaging are in [How to Run, Package, and Release](docs/HOW-TO-RUN.md). The commands below are the `package.json` scripts.

| Command                         | What it covers                                                                     | When to run                                  |
| ------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------- |
| `npm run dev`                   | Starts the app with hot reload in a persistent Development profile                 | While developing                             |
| `npm run typecheck`             | Type checks the Node and web TypeScript projects                                   | Before every pull request                    |
| `npm run lint:check`            | ESLint without fixing (`npm run lint` fixes)                                       | Before every pull request                    |
| `npm test`                      | Vitest unit tests, run with Electron's Node runtime (`npm run test:watch` watches) | Before every pull request                    |
| `npm run build`                 | Typecheck plus the Electron Vite production build                                  | Before a pull request that touches the build |
| `npm run verify:production:win` | Windows production build smoke verification                                        | Before a release                             |

Other scenario and browser scripts are listed in [How to Run](docs/HOW-TO-RUN.md).

## Contributing

- Use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages.
- Run `npm run typecheck`, `npm run lint:check`, and `npm test` before opening a pull request, plus the browser or Electron scenario that matches your change.
- Check the change against [VISION.md](VISION.md). It should add or improve a user-chosen source or widget, keep data local, and respect the process boundaries; [STRATEGY.md](STRATEGY.md) shows current priorities.
- Update the documentation a change touches, including the [architecture docs](docs/ARCHITECTURE.md) and the [changelog](CHANGELOG.md) where relevant.
- Record hard-to-reverse decisions as a short [decision record](docs/decisions/README.md).
- Project guidance for coding agents is in [AGENTS.md](AGENTS.md).

## Documentation

- [Vision](VISION.md): What the project is for and what it will not do
- [Strategy](STRATEGY.md): Current focus and what is deliberately not being done now
- [Changelog](CHANGELOG.md): Release history and tracked updates
- [Architecture](docs/ARCHITECTURE.md): System design and data flows
- [Decision Records](docs/decisions/README.md): Why hard-to-reverse architecture choices were made
- [Data Sources Reference](docs/data-sources.md): Detailed configuration for each source
- [How to Run, Package, and Release](docs/HOW-TO-RUN.md): Source setup, packaging, and the verified Windows pre-release workflow
- [How to Release](docs/HOW-TO-RELEASE.md): Tag-triggered GitHub release process for Windows builds
- [How to Maintain Onboarding](docs/HOW-TO-MAINTAIN-ONBOARDING.md): First-run wizard, feature manifest, and per-feature enablement
- Product requirements are maintained outside this repository.

## Asset Maintenance

- Run `npm run generate:icons` after updating `resources/icon.svg` to regenerate every non-tray app, favicon, manifest, and installer icon.
- Tray icons under `resources/tray/` are maintained separately and are not touched by the generator.

## Support

Found a bug or have a feature request? [Open an issue](https://github.com/ChefMooon/personal-news/issues).

## License

[MIT](LICENSE)
