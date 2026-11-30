# 0004: Secrets encrypted with safeStorage and never returned to the renderer

## Status

Accepted, recorded 2026-11-30.

## Context

This record documents an existing decision; it was not made on the recording date. The only secret the app stores today is the optional YouTube Data API key. [VISION.md](../../VISION.md) requires that secrets are encrypted at rest and never returned to the renderer.

## Decision

The key is encrypted with Electron `safeStorage` and the encrypted value is stored in the local settings table. The `settings:setYouTubeApiKey` handler in `src/main/ipc/index.ts` refuses to save a key when `safeStorage.isEncryptionAvailable()` is false, and validates a new key against Google's API before storing it. Decryption happens only in the main process, when a request needs the key. The renderer can call `settings:getYouTubeApiKeyStatus`, which returns only `{ isSet, suffix }` (the last four characters), and the key's settings entry is not in the generic settings allowlist in `src/main/security/ipc-policy.ts`.

## Consequences

- On a machine where `safeStorage` is unavailable, the user cannot save a key and sees an error; the key is not stored in plain text.
- Protection depends on the operating system and the local account. It does not defend against other software running as the same user. [SECURITY.md](../SECURITY.md) states this limit.
- A new secret should follow the same pattern: encrypt in main, expose only a status to the renderer, and keep its setting key out of the generic allowlist.
- The key is sent to Google over HTTPS, including during validation.
