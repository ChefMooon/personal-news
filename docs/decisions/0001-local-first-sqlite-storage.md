# 0001: Local-first SQLite storage, no hosted backend

## Status

Accepted, recorded 2026-11-30.

## Context

This record documents an existing decision; it was not made on the recording date. Personal News is for one person following their own sources, and [VISION.md](../../VISION.md) states that content, settings, and history live in a local database with no hosted backend, account system, or cross-device sync. The code already works this way: `src/main/db/database.ts` opens a `better-sqlite3` database in the app's profile, enables WAL mode and foreign keys, and applies numbered SQL migrations from `src/main/db/migrations/`.

## Decision

All persistent data lives in a local SQLite database owned by the main process. There is no server component, user account, or sync service. The only network traffic is requests to the sources the user enabled and update checks against the project's GitHub releases.

## Consequences

- The app works with no account and keeps data on the user's machine.
- The database is not encrypted by the app. [SECURITY.md](../SECURITY.md) states this and relies on the operating-system account, device encryption, and backup security.
- There is no cross-device sync or shared state. Adding any of it, including opt-in or encrypted sync, is outside the vision and would need a vision change and a superseding record first.
- Schema changes ship as migrations and run on startup; see [data-model.md](../architecture/data-model.md).
- Only the main process touches the database. Renderer code reaches data through IPC (see [0002](0002-process-boundary-and-typed-ipc.md)).
