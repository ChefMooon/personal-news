# Personal News Strategy

<!-- strategy: author-approved 2026-11-30 -->

Serves `VISION.md`. The vision decides what is allowed; this file decides what is wanted now.

## Current focus
Polish and consistency of the existing dashboard (Sports, Saved Posts, update experience) on the v1.6 line, with a repeatable release process.

## Bets
### Finish widget polish and consistency
Serves: "The user chooses the sources and the layout".
Why now: recent commits 5fe3681, efb5b51 (sport icons), 394034e, 4ce361c, fb08021 (Saved Posts cards), 5f28f6c (Astronomy header), c056d19 (Next Up card).
Done when: each widget uses the shared header, icon and tooltip patterns at all three sizes, and the browser and Electron fixture suites pass.

### Keep sources responsive and safe
Serves: "Frugal with outside services" and "Untrusted content stays contained".
Why now: fe71ec5 (cancellable manual sync), ea064ab and a67a348 (release notes rendered from a safe tree), 48bafac (IPC and network hardening).
Done when: manual syncs can be cancelled for every source and new network paths use the bounded request helper.

### Smooth, repeatable releases
Serves: "Honest about its limits".
Why now: 0370d4e, 1cf6105, 0fcbc95, b50a378 (shared release-update process), v1.6.0 to v1.6.2 shipped within a week.
Done when: a release runs through /release-update with the changelog, version and draft checks passing and no manual fixups.

## Not now
- A generic user-added feed source: allowed by the vision, but there is no plan or code yet.
- macOS and Linux published releases: build scripts exist, but there is no verified release workflow.
- Windows code signing: not configured.
- Enabling Electron's renderer sandbox: documented as disabled, and it needs its own plan.

## Change triggers
- A source provider changes or removes an endpoint the app relies on.
- A security issue is found in Electron or a core dependency.
- The owner starts using the app on another platform.

## Current facts
- Windows is the only platform with published releases, and the build is unsigned (README).
- The current version is 1.6.2 (package.json).
- The renderer sandbox is disabled (`sandbox: false`, src/main/index.ts:628, docs/SECURITY.md).
- Development requires Node.js 22.12 or later (AGENTS.md).

## Backlog
The backlog is the vault note "Personal News Backlog" (croak-n-chirp vault, `01 - Project/General Development/general/personal-news/Personal News Backlog.md`).
