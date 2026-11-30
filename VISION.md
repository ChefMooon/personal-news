# Vision

<!-- vision: author-approved 2026-11-30 -->

`personal-news` exists so that one person can see everything new that matters to them in a single place they control.
It serves an individual who follows YouTube, Reddit, saved links and personal scripts, and it turns their chosen sources into one configurable local dashboard.
It owns exactly one thing: the user's at-a-glance view of their own sources, on their own machine.

## Local-first
Content, settings and history live in a local database on the user's machine.
There is no hosted backend, account system or cross-device sync, including opt-in or encrypted sync.
The only network traffic is requests to the sources the user enabled and update checks against the project's GitHub releases.
The user's content goes only to the sources they enabled, and no new third party, such as an AI service, receives it.

## The user chooses the sources and the layout
Every source is optional and enabled by the user, never on their behalf, and the user arranges the dashboard.
Purpose-built integrations come first, and a user-added generic feed source is welcome while it stays opt-in and local.
A new source plugs into the module system instead of changing core code.

## Frugal with outside services
Sources prefer cheap, keyless paths first (RSS before API calls, public endpoints before keys).
Requests are bounded by deadlines, size limits and redirect checks.

## Untrusted content stays contained
The renderer has no Node, database or filesystem access, and all of it goes through the typed IPC bridge.
Secrets such as the YouTube key are encrypted at rest and never returned to the renderer.
Remote content is shown as inert data and never as executable markup.
The user's Python scripts are the one place the app runs code, they keep their full power, and the user installs and enables them.

## Honest about its limits
Docs and UI state what is and is not protected, for example unencrypted SQLite and unsandboxed scripts.
Errors surface to the user, not silently.

## Scope
It is not a mobile or web app.
It is not a social or multi-user product.
It is not a hosted or synced service and has no monetization.

A change aligns when it adds or improves a user-chosen source or widget, keeps data local, and respects the process boundaries.
A change should be resisted when it needs a server, account or sync, sends telemetry beyond update checks, sends user content to a new third party, weakens renderer isolation, or enables a source by default without the user's choice.
