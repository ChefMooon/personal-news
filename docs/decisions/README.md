# Decision records

This folder holds architecture decision records (ADRs): short notes on hard-to-reverse choices, why they were made, and what they cost. Read [VISION.md](../../VISION.md) for scope and [ARCHITECTURE.md](../ARCHITECTURE.md) for how the system is built; ADRs explain why a few of its foundations are the way they are.

## Format

One file per decision, named `NNNN-short-title.md` with a four-digit number that is never reused. Each record has these sections:

- **Status**: `Proposed`, `Accepted`, `Deprecated`, or `Superseded by NNNN`, with the date it was recorded.
- **Context**: the situation and constraints.
- **Decision**: what was decided, in plain terms.
- **Consequences**: what follows, including the costs and known limits.

Keep a record short. Do not edit an accepted record to change the decision: add a new record that supersedes it and update the old status.

## Index

| ADR                                            | Title                                         | Status   |
| ---------------------------------------------- | --------------------------------------------- | -------- |
| [0001](0001-local-first-sqlite-storage.md)     | Local-first SQLite storage, no hosted backend | Accepted |
| [0002](0002-process-boundary-and-typed-ipc.md) | Main, preload, and renderer boundary          | Accepted |
| [0003](0003-source-module-system.md)           | Source modules register through a registry    | Accepted |
| [0004](0004-secrets-in-safe-storage.md)        | Secrets encrypted with safeStorage            | Accepted |
| [0005](0005-renderer-sandbox-disabled.md)      | Renderer sandbox disabled                     | Accepted |
