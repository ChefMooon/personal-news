# 0003: Source modules register through a registry

## Status

Accepted, recorded 2026-11-30.

## Context

This record documents an existing decision; it was not made on the recording date. [VISION.md](../../VISION.md) says every source is optional and user-chosen, and that a new source plugs into the module system instead of changing core code.

## Decision

Each main-process source implements `DataSourceModule` from `src/main/sources/registry.ts`: an `id`, a `displayName`, `initialize(db)`, an optional `start()`, and `shutdown()`. `src/main/index.ts` calls `registerModule` for each source. `initializeAll(db)` runs every `initialize` first and then every `start`; `shutdownAll()` calls each `shutdown` to stop timers and child processes. Dashboard widgets register separately on the renderer side with `registerRendererModule` in `src/renderer/src/modules/registry.ts`, and the shared module `id` joins the two sides. The steps for adding a source are in [ARCHITECTURE.md](../ARCHITECTURE.md).

## Consequences

- A new source is a new folder under `src/main/sources/` plus a renderer module, rather than edits across core code. It still needs IPC channels and allowlist entries (see [0002](0002-process-boundary-and-typed-ipc.md)).
- Sources gate their polling on feature enablement, so a source is not active unless the user enabled it.
- The two-phase startup lets a module rely on every other module being initialized before its `start`.
- The registry is a plain in-process list populated in `src/main/index.ts`. There is no dynamic loading and no third-party plugin mechanism; the user's Python scripts are the only user-supplied code the app runs.
