# 0002: Main, preload, and renderer boundary with typed IPC

## Status

Accepted, recorded 2026-11-30.

## Context

This record documents an existing decision; it was not made on the recording date. The renderer shows content fetched from remote sources, so it is the least trusted part of the app. [VISION.md](../../VISION.md) requires that the renderer has no Node, database, or filesystem access and that all of it goes through the typed IPC bridge.

## Decision

The app has three layers with fixed roles:

- **Main** (`src/main`) owns SQLite, source modules, schedulers, child processes, notifications, the tray, updates, and settings.
- **Preload** (`src/preload/index.ts`) exposes one object, `window.api`, with `invoke` and `on`. Both check an explicit channel allowlist.
- **Renderer** (`src/renderer/src`) is React UI only.

Channel names and payload types are defined in `src/shared/ipc-types.ts`. `src/main/security/ipc-policy.ts` holds the channel allowlists, the generic-settings key allowlist and value checks, and URL checks. Handlers register through a guarded wrapper in `src/main/ipc/index.ts` that rejects senders other than the trusted window's main frame. The window uses `contextIsolation: true` and `nodeIntegration: false`. The channel registry and trust model are in [ipc.md](../architecture/ipc.md).

## Consequences

- A new renderer capability needs a channel in `ipc-types.ts`, a main handler, and an allowlist entry in `ipc-policy.ts`. This is more work than direct access and is intended.
- Generic settings reads and writes are limited to allowlisted keys, so a new setting that the renderer must read or write has to be added to the allowlist.
- Renderer code can run in a browser with a mocked `window.api`, which the standalone preview and browser tests use.
- The boundary reduces exposure but is not complete isolation, because the renderer sandbox is disabled (see [0005](0005-renderer-sandbox-disabled.md)).
