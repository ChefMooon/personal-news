# 0005: Renderer sandbox disabled

## Status

Accepted, recorded 2026-11-30. This is a known limit, not a preference; [STRATEGY.md](../../STRATEGY.md) lists enabling the sandbox as work that needs its own plan.

## Context

This record documents an existing decision; it was not made on the recording date. `createWindow()` in `src/main/index.ts` sets `sandbox: false` alongside `contextIsolation: true` and `nodeIntegration: false`. [SECURITY.md](../SECURITY.md) states that Electron's renderer sandbox is currently disabled, and [VISION.md](../../VISION.md) asks the project to be honest about its limits.

## Decision

Keep the renderer sandbox disabled for now and rely on the other mitigations: context isolation, no Node integration in the renderer, the Content Security Policy in `src/renderer/index.html`, the IPC channel and sender allowlists (see [0002](0002-process-boundary-and-typed-ipc.md)), denial of new windows, HTTP(S)-only external links, and navigation locks, as described in [ARCHITECTURE.md](../ARCHITECTURE.md).

## Consequences

- A compromised renderer has less containment than it would in a sandboxed process. The listed mitigations reduce exposure but do not replace the sandbox.
- The limit must stay documented in [SECURITY.md](../SECURITY.md) and [ARCHITECTURE.md](../ARCHITECTURE.md) while it holds.
- AGENTS.md tells contributors to preserve the configured sandbox value. Changing it is a deliberate change that needs its own plan and a new record that supersedes this one.
