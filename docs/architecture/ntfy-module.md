# ntfy Module — Architecture & Data Flow

**Last verified:** 2026-11-30

ntfy is used as a zero-infrastructure push channel. The user sends any link (Reddit, X/Twitter, Bluesky, or generic URL) to a private ntfy topic from their phone, and the app polls that topic to ingest the link into the local `saved_posts` database with automatic source detection.

For manual end-to-end testing, see [ntfy ingestion testing](../ntfy-ingestion.md).

---

## High-Level Flow

```
Phone (share sheet)
  └─ POST message to ntfy topic
       └─ [ntfy server holds message]

App startup / scheduled poll / manual poll
  └─ GET {server}/{topic}/json?poll=1&since={cursor}
       └─ Split NDJSON response, keep event === "message"
            └─ processNtfyMessage() → { url, note }
                 ├─ Skip non-HTTP(S) URLs
                 ├─ Dedupe against ingested_links (skip duplicates)
                 └─ For each remaining URL, one at a time with a delay:
                      ├─ fetchMetadataForUrl(url, note) → SavedPostInput
                      └─ persistSavedPost() → UPSERT into saved_posts
```

---

## Files

| File                                                        | Purpose                                                                                                     |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `src/main/sources/reddit/ntfy.ts`                           | Core polling — HTTP call, NDJSON parse, dedupe, throttled ingest, cursor and summary writes                 |
| `src/main/sources/reddit/ntfy-message.mjs`                  | Shared message-body parser `processNtfyMessage` (plain `.mjs` so scripts can import it too)                 |
| `src/main/sources/reddit/dedupe.ts`                         | `ingested_links` tracker and `normalizeUrlForDedupe()`                                                      |
| `src/main/sources/reddit/validation.ts`                     | `parseRedditPostUrl()`, `isRedditPostUrl()`, `normalizeRedditUrl()`                                         |
| `src/main/sources/reddit/index.ts`                          | `RedditModule` — startup poll, cron scheduler, sync-registry wrapper, push events                           |
| `src/main/sources/link-sources.ts`                          | Source registry — `detectSource()`, `getSourceLabel()`, `fetchMetadataForUrl()`                             |
| `src/main/sources/saved-post-persistence.ts`                | `persistSavedPost()` and `SAVED_POST_UPSERT_SQL`, shared by ntfy and manual saves                           |
| `src/main/sources/x-links.ts`, `x-oembed.ts`                | X/Twitter URL parsing and best-effort oEmbed post text                                                      |
| `src/main/sources/bluesky.ts`                               | Bluesky URL parsing and best-effort post text from the public API                                           |
| `src/main/sources/generic-link-metadata.ts`                 | Bounded HTML title/description fetch for generic links                                                      |
| `src/main/db/migrations/009_ingested_links.sql`             | Creates `ingested_links` (dedupe history)                                                                   |
| `src/main/db/migrations/011_saved_post_metadata_status.sql` | Adds `saved_posts.metadata_status` (`link_only` marker)                                                     |
| `src/main/ipc/index.ts`                                     | IPC handlers exposed to the renderer                                                                        |
| `src/shared/ipc-types.ts`                                   | Shared types: `NtfyPollResult`, `NtfyStaleness`, `NtfySyncSummary`, `NtfyIngestCompleteEvent`, `LinkSource` |

---

## Settings Keys

All stored in the `settings` table via `getSetting` / `setSetting`.

| Key                                | Description                                                                        |
| ---------------------------------- | ---------------------------------------------------------------------------------- |
| `ntfy_topic`                       | Topic name on the ntfy server (required)                                           |
| `ntfy_server_url`                  | Base URL of the ntfy server (defaults to `https://ntfy.sh`); must be HTTP(S)       |
| `ntfy_last_message_id`             | `since` cursor — see Cursor semantics                                              |
| `ntfy_last_polled_at`              | Unix seconds of the last poll that ran to completion                               |
| `ntfy_last_sync_summary`           | JSON `NtfySyncSummary` of the last poll (counts, failed and duplicate URLs, error) |
| `ntfy_poll_interval_minutes`       | Background poll interval in minutes (default `60`, valid `1..1440`)                |
| `saved_posts_ingest_delay_seconds` | Pause between per-link ingests (default and minimum `5`)                           |

---

## Polling (`ntfy.ts`, `reddit/index.ts`)

### Trigger points

1. **Startup** — `RedditModule.initialize()` starts the scheduler and runs `pollNtfyStartup()` (an `automatic` poll). It is skipped when the `saved_posts` feature is disabled or in an Electron harness run. `applySavedPostsEnabled(true)` does the same when the feature is turned on later, but only polls if `ntfy_topic` is set.
2. **Scheduled** — a `node-cron` task (`*/{minutes} * * * *`) runs an `automatic` poll using `ntfy_poll_interval_minutes`. `settings:setNtfyPollInterval` saves the value and restarts the task immediately. Disabling `saved_posts` stops it.
3. **Manual** — the `reddit:pollNtfy` IPC handler calls `triggerNtfyPoll()` (a `manual` poll). It throws if `saved_posts` is disabled.

Automatic polls are no-ops while dev test data is active.

### Concurrency and cancellation

Polls run through `syncRegistry.runSync("saved_posts", ...)`. If a poll is already running, a scheduled/startup trigger is skipped (zero counts) and a manual trigger joins the running poll. The run's `AbortSignal` is passed to the HTTP fetch, the metadata fetch, and the inter-item delay; see Cursor semantics for what a cancelled run writes.

### HTTP request

```
GET {ntfy_server_url}/{topic}/json?poll=1&since={cursor}
```

- `poll=1` — return messages already in the server's log (non-streaming).
- `since=all` when `ntfy_last_message_id` is unset; otherwise `since={ntfy_last_message_id}`.
- `fetchBoundedText`: 10 second timeout, 1 MB body cap, at most 3 redirects, and redirects must stay on the configured server's origin.
- A non-HTTP(S) `ntfy_server_url` throws `ntfy server URL must be a valid HTTP(S) URL.`

### NDJSON parsing

The body is newline-delimited JSON. Lines that fail to parse, or whose `event` is not `"message"` (`open`, `keepalive`), are skipped.

### Message body parsing (`processNtfyMessage`)

| Format                    | Example                        | Behaviour                                              |
| ------------------------- | ------------------------------ | ------------------------------------------------------ |
| Plain URL                 | `https://www.reddit.com/r/...` | URL only, no note                                      |
| URL + note                | `https://...\nmy note text`    | First line = URL, rest = note                          |
| JSON object (share sheet) | `{"":"https://..."}`           | First string value starting with `http(s)://`; no note |

The JSON format arises when some mobile share-sheet clients (e.g. iOS Shortcuts) send structured data. Messages whose resulting URL does not start with `http://` or `https://` are logged and skipped (they still count as received and advance the cursor).

### Dedupe (`dedupe.ts`)

Each URL is normalized by `normalizeUrlForDedupe()` and checked against `ingested_links` (`url_key` primary key, `normalized_url`, `first_seen_at`, `last_seen_at`, `source`). New keys are inserted immediately; known keys are counted as duplicates and reported in the summary.

- Reddit post URLs normalize to their canonical `https://www.reddit.com/...` URL.
- X post URLs normalize to `https://x.com/i/web/status/{id}`.
- Bluesky post URLs normalize to `https://bsky.app/profile/{handle}/post/{rkey}`.
- Other URLs: lowercase scheme/host, default port and bare `/` path dropped, query kept, fragment dropped.

Before each poll, `backfillExistingSavedPosts()` adds the URL of every existing `saved_posts` row to `ingested_links`. Creating the tracker also re-keys legacy X and Bluesky rows to the canonical keys above. Deleting saved posts (`reddit:deleteSavedPosts`, `reddit:clearSavedPosts`) removes their URLs from `ingested_links` so they can be re-ingested.

### Throttled ingest

Surviving URLs are processed sequentially by `processItemsWithDelay` with `max(5s, saved_posts_ingest_delay_seconds)` between items. Each item runs `fetchMetadataForUrl()` then `persistSavedPost()` in a transaction, and increments `postsIngested` (and `linkOnlyCount` for link-only Reddit rows).

### Cursor semantics

`ntfy_last_message_id` is the `since` value for the next poll. After a poll:

- **No failures** — set to the ID of the last `message` event seen (including skipped non-URL and duplicate messages).
- **One or more failures** — set to the ID of the message _before_ the first failed one, so the next poll re-fetches the failed link and everything after it. If the first failure is also the first message of a poll with no stored cursor, nothing is written and the next poll uses `since=all`. Successfully ingested later links are skipped on the retry as duplicates.
- **Cancelled** — the dropped URLs are released from dedupe, and the cursor is set to the retry point of the first failed or unprocessed URL (if any). `ntfy_last_polled_at` and the summary are not written.
- **Dev test data became active mid-poll** — nothing is written.

`ntfy_last_polled_at` and `ntfy_last_sync_summary` are written at the end of every completed poll, even with zero messages or with failures.

### Failure behavior

| Situation                      | Behaviour                                                                                                                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No `ntfy_topic`                | `pollNtfy` writes a summary with error `No ntfy topic configured.` and returns zero counts. The `reddit:pollNtfy` handler throws `NO_TOPIC_CONFIGURED` before polling.                |
| Network error / timeout        | Writes a summary with `ntfy unreachable: ...`, then throws. Cursor and `ntfy_last_polled_at` are untouched.                                                                           |
| Non-2xx HTTP status            | Throws `ntfy returned HTTP {status}`. No summary, cursor, or timestamp is written.                                                                                                    |
| Per-link failure               | `fetchMetadataForUrl` or the DB write throws: URL is released from dedupe, recorded in `failureEntries`, summary error is `One or more links could not be ingested.`, loop continues. |
| Startup / scheduled poll error | Caught in `runNtfyPollInner`, logged, and emitted as `reddit:ntfyIngestComplete` with `error`. Never crashes the app.                                                                 |
| Manual poll error              | Same push event, then rethrown to the IPC caller.                                                                                                                                     |

Best-effort metadata fetchers (X oEmbed, Bluesky, generic HTML) swallow their own network failures and return empty text, so those links normally ingest with local fallback titles instead of failing. Per-link failures are mainly unsupported URLs and database errors.

---

## Source Detection and Metadata (`link-sources.ts`)

`SourceDefinition` entries (URL pattern, post ID extraction, metadata fetch) are evaluated in order; the first match wins, otherwise the source is `generic`. `x` is detected by `parseXLink()` rather than its regex alone.

| Source    | Match                                                 | Metadata behaviour                                                                                                                                                                            |
| --------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reddit`  | `reddit.com` (bare, `www.`, `new.`, `old.`, `m.`)     | Post URLs (`/r/.../comments/ID` or `/s/CODE`) become a **link-only** record with no network call. Other Reddit URLs fall back to generic.                                                     |
| `x`       | `x.com` / `twitter.com` (and `www.`, `mobile.`, `m.`) | Handle and status ID from the URL; post text from `publish.x.com/oembed` (3s timeout, 64 KB cap, 5 min cache); title is the note, `Post by @handle`, or a placeholder; auto-tag is the handle |
| `bsky`    | `bsky.app`                                            | Handle and rkey from the URL; post text from `public.api.bsky.app` (5s timeout, cooldown on 429/5xx); post ID `bsky_{handle}_{rkey}`                                                          |
| `generic` | _(fallback)_                                          | HTML title/description via `generic-link-metadata.ts` (5s deadline, 256 KB cap, 3 redirects, public IPs only), then note, then hostname; post ID `link_{sha256}`                              |

Public functions: `detectSource(url)`, `getSourceLabel(source)` (`Reddit`, `X`, `Bluesky`, otherwise `Link`), `fetchMetadataForUrl(url, note)`, and `previewSavedPostMetadata(url, note)` (used by the manual add flow).

### Reddit link-only records

`createRedditLinkOnlyPost()` sets `metadataStatus: "link_only"`, title `Reddit post (link only)`, the subreddit auto-tag, and `postId` from the `/comments/{id}` segment (or `reddit_link_{sha256}` for `/s/` share links). `parseRedditPostUrl()` accepts the hosts above, rejects credentials, and returns the canonical `https://www.reddit.com/...` URL; `normalizeRedditUrl()` is a separate helper that strips query/fragment and rewrites `new.`/`old.`/`m.` to `www.`.

---

## Database Upsert (`saved-post-persistence.ts`)

`persistSavedPost()` runs `SAVED_POST_UPSERT_SQL` (`ON CONFLICT(post_id) DO UPDATE`) and returns the stored `metadata_status`.

- A `link_only` incoming row never overwrites an existing row's title, URL, score, body, source, or status, so re-sending a link cannot degrade richer data. Only `note` can change.
- For X and Bluesky, an incoming row without a note keeps the existing title.
- `body` and Reddit `author` use `COALESCE`, so missing new values keep the old ones.
- `note` is only replaced when the new message includes one.
- `tags` are never touched on conflict; they are managed through the UI.
- A legacy Bluesky row keyed `bsky_{rkey}` is re-keyed to `bsky_{handle}_{rkey}` when its stored URL proves it is the same post.

---

## IPC Interface

| Channel                        | Direction              | Description                                                                                                                                |
| ------------------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `reddit:pollNtfy`              | Renderer → Main        | Manual poll. Returns `NtfyPollResult` (includes `linkOnlyCount`; `cancelled` and `progress` when cancelled). Throws `NO_TOPIC_CONFIGURED`. |
| `reddit:getNtfyStaleness`      | Renderer → Main        | Returns `NtfyStaleness`: `topicConfigured`, `lastPolledAt`, `isStale`, and the parsed last `summary`.                                      |
| `settings:setNtfyPollInterval` | Renderer → Main        | Validates `1..1440`, saves `ntfy_poll_interval_minutes`, restarts the scheduler.                                                           |
| `reddit:ntfyIngestComplete`    | Main → Renderer (push) | Emitted after every startup, scheduled, or manual poll. Payload `NtfyIngestCompleteEvent`: `{ postsIngested, error?, summary? }`.          |

`settings:setSavedPostsIngestDelay` (whole seconds, at least 5) saves `saved_posts_ingest_delay_seconds`.

---

## Renderer Behavior

`SavedPostsWidget` and the `SavedPosts` route listen to `reddit:ntfyIngestComplete` and re-fetch the post list. `StaleWarning` reads `NtfyStaleness` on mount.

A poll is stale when a topic is configured and `ntfy_last_polled_at` is unset or more than 86400 seconds (24 hours) old. With no topic, `isStale` is always `false` and the onboarding wizard is shown instead.
