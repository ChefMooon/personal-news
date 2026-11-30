# Data Model & Schema — Personal News Dashboard

**Project:** personal-news
**Last verified:** 2026-11-30

All data is stored in a single SQLite file named `data.db` (see §1.4 for how its location is resolved). All timestamps are Unix epoch integers (seconds) unless noted otherwise; sports event dates and times are `TEXT`. Boolean fields use `INTEGER NOT NULL DEFAULT 0/1` (SQLite has no native boolean type). The database is opened with `journal_mode = WAL` and `foreign_keys = ON`, so the `ON DELETE` rules below are enforced.

This document describes the schema as created by the 12 numbered migrations in `src/main/db/migrations/` plus the compatibility repairs in `src/main/db/database.ts` and `src/main/db/schema.ts`. The SQL files are the source of truth for exact DDL; this document does not duplicate them in full.

---

## 1. Migration Strategy

### 1.1 Version Tracking

`runMigrations()` in `src/main/db/database.ts` first runs `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`, then reads `meta.schema_version`. A missing row is treated as version `0`. Migration 001 also seeds `schema_version = '1'` with `INSERT OR IGNORE`; every successful migration then upserts `schema_version` to its own number.

### 1.2 Numbered Migrations

Migrations are plain SQL files in `src/main/db/migrations/`, mapped to version numbers by the explicit `migrationFiles` record in `database.ts`. A new migration needs both a file and an entry in that map; a gap in the map throws `Missing migration file mapping for schema version N`. The current schema version is **12**.

| Version | File                                     | Effect                                                                                                                                                                                                                               |
| ------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1       | `001_initial.sql`                        | Baseline: `meta`, `settings`, `themes`, `yt_channels`, `yt_videos`, `yt_sync_retry_batches`, `reddit_digest_posts`, `saved_posts` (+ FTS5 table and triggers), `scripts`, `script_runs`, `script_notifications`; seeds core settings |
| 2       | `002_weather.sql`                        | `weather_locations`, `weather_cache`, `weather_alert_state`; seeds `weather_enabled` and `weather_settings_json`                                                                                                                     |
| 3       | `003_sports.sql`                         | `sports_leagues`, `sports_teams`, `sports_events`, `sports_cache_meta`; seeds `sports_enabled`                                                                                                                                       |
| 4       | `004_sports_team_cache.sql`              | `sports_opponent_cache`                                                                                                                                                                                                              |
| 5       | `005_youtube_livestream_lifecycle.sql`   | Adds `actual_start_time`, `actual_end_time`, `is_livestream` to `yt_videos` plus two lifecycle indexes                                                                                                                               |
| 6       | `006_sports_team_name_normalization.sql` | Adds `home_team_normalized` / `away_team_normalized` to `sports_events`, two indexes, and backfills them                                                                                                                             |
| 7       | `007_weather_poll_interval_default.sql`  | Data only: rewrites `weather_settings_json` from a 30-minute to a 15-minute poll interval, but only when the stored value is exactly the old seeded default                                                                          |
| 8       | `008_saved_posts_subreddit_tags.sql`     | Data only: backfills subreddit tags on Reddit saved posts                                                                                                                                                                            |
| 9       | `009_ingested_links.sql`                 | `ingested_links` and its indexes                                                                                                                                                                                                     |
| 10      | `010_astronomy_cache.sql`                | `astronomy_cache`, an index, and seeds `astronomy_settings_json`                                                                                                                                                                     |
| 11      | `011_saved_post_metadata_status.sql`     | Adds `saved_posts.metadata_status`                                                                                                                                                                                                   |
| 12      | `012_sports_event_location.sql`          | Adds `venue_city`, `venue_region`, `venue_country` to `sports_events`                                                                                                                                                                |

On startup, for each version from `schema_version + 1` up to the highest mapped version, `database.ts`:

1. Resolves the file path: `process.resourcesPath/migrations/<file>` when `app.isPackaged`, otherwise `src/main/db/migrations/<file>` relative to the built main bundle.
2. Throws `[DB] Migration file not found: <path>` if the file is missing.
3. Executes the SQL and upserts `meta.schema_version` inside a single `better-sqlite3` transaction, so a failing migration is rolled back and the error propagates out of `openDatabase()`.

Because `ALTER TABLE ... ADD COLUMN` is not idempotent, migrations 5, 6, 11, and 12 rely on the version counter to run once. Table-creating migrations use `CREATE TABLE/INDEX IF NOT EXISTS` and settings seeds use `INSERT OR IGNORE`.

### 1.3 Compatibility Repairs

After the numbered migrations, two layers repair profiles that are missing schema objects even though `schema_version` says they should have them (for example, partially upgraded or restored databases). These run on every startup, do not change `schema_version`, and log `[DB] Compatibility migration applied: <name>`.

In `database.ts`, each check re-executes the whole migration file when its condition holds:

| Name                             | File | Applied when                                                                 |
| -------------------------------- | ---- | ---------------------------------------------------------------------------- |
| `weather-schema`                 | 002  | `weather_locations` or `weather_cache` is missing                            |
| `sports-schema`                  | 003  | `sports_leagues` or `sports_events` is missing                               |
| `sports-team-cache`              | 004  | `sports_opponent_cache` is missing                                           |
| `youtube-livestream-lifecycle`   | 005  | `yt_videos` lacks `actual_start_time`, `actual_end_time`, or `is_livestream` |
| `sports-team-name-normalization` | 006  | `sports_events` lacks `home_team_normalized` or `away_team_normalized`       |

In `schema.ts`, `ensureRequiredSchemaMigrations()` handles later migrations:

| Name                            | File | Applied when                                                                                                                                                                                                                                                 |
| ------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `astronomy-cache-table`         | 010  | `astronomy_cache` is missing                                                                                                                                                                                                                                 |
| `ingested-links-table`          | 009  | `ingested_links` is missing                                                                                                                                                                                                                                  |
| `saved-post-metadata-status`    | 011  | `saved_posts` exists but lacks `metadata_status`                                                                                                                                                                                                             |
| `sports-event-location-columns` | 012  | `sports_events` exists but lacks any of `venue_city`, `venue_region`, `venue_country`; adds only the missing columns with individual `ALTER TABLE` statements instead of running the file, so a partly applied 012 cannot fail with a duplicate-column error |

There is no repair for migrations 1, 7, and 8 (data-only migrations are not re-run).

### 1.4 Profile and Database Path

`resolveDatabasePath()` delegates to `resolveDatabaseProfile()` in `src/main/db/database-profile.ts`, which decides which `data.db` the process may open:

- **Packaged**: `{userData}/data.db`, the production profile.
- **Development** (unpackaged): `{appData}/{appName} Development/data.db`, separate from production.
- **Isolated Electron harness** (unpackaged and `PERSONAL_NEWS_ELECTRON_HARNESS=1`): requires `PERSONAL_NEWS_HARNESS_ROOT`, `PERSONAL_NEWS_HARNESS_USER_DATA`, and `PERSONAL_NEWS_DB_PATH`, all inside the temporary root and distinct from the production and development profiles. Packaged builds reject harness mode.
- `PERSONAL_NEWS_DB_PATH` overrides the database path. For any unpackaged run, a path that resolves to the production database (compared after canonicalization, case-insensitively on Windows, and by inode where available) throws `DatabaseProfileError`.

### 1.5 Fresh Profile Detection and Onboarding Baseline

`src/main/db/onboarding-baseline.ts` records whether a database predates onboarding:

- `isFreshDatabase()` is evaluated after `meta` is created but before migrations run. It is true only when there is no `meta.schema_version` row and no `settings` table, that is, a brand-new database file.
- After all migrations and repairs, `recordOnboardingBaseline()` writes `onboarding_completed` (once, if absent): `"false"` for a fresh database and `"true"` for an existing profile, so upgraded installs skip first-run onboarding. It also inserts `features_seen_ids` (`INSERT OR IGNORE`) as a JSON array of every id in `FEATURE_IDS` from `src/shared/feature-manifest.ts` (`youtube`, `reddit_digest`, `saved_posts`, `sports`, `weather`, `astronomy`).
- The result is exposed through `wasFreshProfileAtOpen()` in `database.ts`.

### 1.6 Migration Rules

- Do not edit an existing numbered migration; add the next file (`013_*.sql`) and register it in `migrationFiles`.
- Make table and index creation idempotent (`IF NOT EXISTS`). When a migration adds columns with `ALTER TABLE`, consider whether a repair in `schema.ts` is needed for profiles that skipped it, using per-column checks as migration 012 does.
- Packaged builds read migrations from `process.resourcesPath/migrations`, so new files must be included in the packaged resources.

---

## 2. Tables

### 2.1 `meta`

Application metadata and schema versioning. Created by `runMigrations()` before migration 001 and again (idempotently) by 001.

| Column  | Type | Constraints | Description           |
| ------- | ---- | ----------- | --------------------- |
| `key`   | TEXT | PRIMARY KEY | e.g. `schema_version` |
| `value` | TEXT | NOT NULL    | String value          |

---

### 2.2 `settings`

Key-value store for plain-text application settings. Reads and writes go through `getSetting` / `setSetting` / `deleteSetting` in `src/main/settings/store.ts`; that module has no defaults of its own, so defaults come from the migration seeds below or from the code that reads each key.

| Column  | Type | Constraints | Description                                    |
| ------- | ---- | ----------- | ---------------------------------------------- |
| `key`   | TEXT | PRIMARY KEY | Setting identifier                             |
| `value` | TEXT | NOT NULL    | Setting value (always string; parse as needed) |

**Seeded by migrations:**

| Key                          | Seeded by            | Value                                                                                                                                                                                                                                                               |
| ---------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `widget_order`               | 001                  | `["youtube","reddit_digest","saved_posts"]` (legacy module-id seed)                                                                                                                                                                                                 |
| `widget_visibility`          | 001                  | `{"youtube":true,"reddit_digest":true,"saved_posts":true}` (legacy shape)                                                                                                                                                                                           |
| `rss_poll_interval_minutes`  | 001                  | `15`                                                                                                                                                                                                                                                                |
| `active_theme_id`            | 001                  | `system` (built-in values: `system`, `light`, `dark`; a custom theme uses its `themes.id`, see §2.9)                                                                                                                                                                |
| `reddit_digest_view_config`  | 001                  | `{"sort_by":"score","sort_dir":"desc","group_by":"subreddit","layout_mode":"columns"}` (legacy global key)                                                                                                                                                          |
| `ntfy_poll_interval_minutes` | 001                  | `60`                                                                                                                                                                                                                                                                |
| `desktop_notification_prefs` | 001                  | JSON with `desktopNotificationsEnabled`, `youtube`, `savedPosts`, `redditDigest`, and `scriptManager` toggles, all `true`                                                                                                                                           |
| `weather_enabled`            | 002                  | `true`                                                                                                                                                                                                                                                              |
| `weather_settings_json`      | 002 (updated by 007) | `{"pollIntervalMinutes":15,"defaultLocationId":null,"temperatureUnit":"celsius","windSpeedUnit":"kmh","precipitationUnit":"mm","timeFormat":"system","showAlertsInWidgets":true,"thresholds":{"rainMm":10,"snowCm":5,"windKph":45,"freezeTempC":0,"heatTempC":32}}` |
| `sports_enabled`             | 003                  | `true`                                                                                                                                                                                                                                                              |
| `astronomy_settings_json`    | 010                  | `{"enabled":true,"pollIntervalMinutes":60}`                                                                                                                                                                                                                         |

**Other known keys (written or defaulted in code):**

| Key                                                                                                         | Value format                  | Default when absent                                                    | Description                                                                                   |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `onboarding_completed`                                                                                      | `"true"` / `"false"`          | written at open by `onboarding-baseline.ts`                            | See §1.5                                                                                      |
| `features_seen_ids`                                                                                         | JSON array string             | written at open by `onboarding-baseline.ts`                            | Feature IDs already seen                                                                      |
| `widget_instances`                                                                                          | JSON object string            | none                                                                   | Widget instance metadata keyed by instance ID                                                 |
| `youtube_enabled`, `reddit_digest_enabled`, `saved_posts_enabled`                                           | boolean string                | per `enabledWhenUnset` in `src/shared/feature-manifest.ts`             | Feature enable flags; `sports_enabled` and `weather_enabled` follow the same manifest pattern |
| `youtube_view_config:<instanceId>`                                                                          | JSON object string            | code defaults                                                          | Per-instance YouTube widget config. A bare `youtube_view_config` is the legacy global key     |
| `reddit_digest_view_config:<instanceId>`                                                                    | JSON object string            | code defaults                                                          | Per-instance Reddit Digest config (shape below)                                               |
| `saved_posts_view_config:<instanceId>`                                                                      | JSON object string            | code defaults                                                          | Per-instance Saved Posts widget config                                                        |
| `weather_view_config:<instanceId>`, `sports_view_config:<instanceId>`, `astronomy_view_config:<instanceId>` | JSON object string            | code defaults                                                          | Per-instance Weather, Sports, and Astronomy widget config                                     |
| `ntfy_topic`                                                                                                | string                        | none                                                                   | ntfy topic name                                                                               |
| `ntfy_server_url`                                                                                           | URL string                    | `https://ntfy.sh` (applied by `ntfy.ts`)                               | ntfy server base URL                                                                          |
| `ntfy_last_message_id`                                                                                      | string                        | none (polling uses `since=all`)                                        | Cursor for incremental ntfy polling                                                           |
| `ntfy_last_polled_at`                                                                                       | integer string (Unix seconds) | none (treated as `0`)                                                  | Timestamp of last ntfy poll                                                                   |
| `saved_posts_ingest_delay_seconds`                                                                          | integer string                | `5` (minimum effective delay is 5 seconds)                             | Delay applied during Saved Posts ingestion                                                    |
| `sports_poll_interval_minutes`                                                                              | integer string                | `5` (`DEFAULT_SPORTS_POLL_INTERVAL_MINUTES` in `src/shared/sports.ts`) | Sports poll interval                                                                          |
| `app_close_to_tray`                                                                                         | `"1"` / `"0"`                 | `1` (written at startup if absent)                                     | Hide to tray on close                                                                         |
| `app_minimize_to_tray`                                                                                      | `"1"` / `"0"`                 | `0` (written at startup if absent)                                     | Hide to tray on minimize                                                                      |
| `app_start_minimized`                                                                                       | `"1"` / `"0"`                 | `0` (written at startup if absent)                                     | Start hidden/minimized                                                                        |
| `app_launch_at_login`                                                                                       | `"1"` / `"0"`                 | `0` (written at startup if absent)                                     | Launch at login                                                                               |
| `app_tray_hint_shown`                                                                                       | `"1"`                         | none                                                                   | Whether the first-close tray hint was shown                                                   |
| `app_auto_update_check_enabled`                                                                             | `"1"` / `"true"` / other      | enabled when absent                                                    | Packaged auto-update checks                                                                   |

Boolean readers in the main process accept `"true"` or `"1"` as true. Both spellings exist in stored data because migration seeds use `"true"` while startup-written flags use `"1"` / `"0"`.

The renderer may only read or write settings keys on an allow-list in `src/main/security/ipc-policy.ts`. It also covers keys such as `reddit_digest_week_start`, `reddit_digest_subreddits`, `script_home_dir`, and window and page view preferences that are not described here.

**Widget layout assembled by IPC (`widget_order` + `widget_visibility` + `widget_instances`):**

```json
{
  "widget_order": ["youtube_1", "reddit_digest_1", "reddit_digest_2"],
  "widget_visibility": {
    "youtube_1": true,
    "reddit_digest_1": true,
    "reddit_digest_2": false
  },
  "widget_instances": {
    "youtube_1": {
      "instanceId": "youtube_1",
      "moduleId": "youtube",
      "label": null
    },
    "reddit_digest_1": {
      "instanceId": "reddit_digest_1",
      "moduleId": "reddit_digest",
      "label": "Tech News"
    },
    "reddit_digest_2": {
      "instanceId": "reddit_digest_2",
      "moduleId": "reddit_digest",
      "label": "Gaming"
    }
  }
}
```

`settings:getWidgetLayout` assembles these three raw settings keys into one `WidgetLayout` object. `widget_order` contains **instanceIds** (not moduleIds) after migration; legacy installs may still start from the module-id seed from migration 001. Multiple instances of the same module are supported. `label` is a user-supplied display name; `null` means use the module's default display name.

**DigestViewConfig shape (per instance):**

```json
{
  "sort_by": "score",
  "sort_dir": "desc",
  "group_by": "subreddit",
  "layout_mode": "columns",
  "subreddit_filter": ["rust", "programming"]
}
```

`subreddit_filter` is `null` to show all subreddits, or an array of subreddit names to restrict the widget to those subreddits only. This is what enables two Reddit Digest instances to show different content.

The YouTube Data API v3 key is **not** stored here. It is encrypted via `safeStorage` and stored as a binary blob in Electron's app config directory.

---

### 2.3 `yt_channels`

One row per configured YouTube channel.

| Column              | Type    | Constraints        | Description                                                                                |
| ------------------- | ------- | ------------------ | ------------------------------------------------------------------------------------------ |
| `channel_id`        | TEXT    | PRIMARY KEY        | YouTube channel ID (e.g. `UCxxxxxx`)                                                       |
| `name`              | TEXT    | NOT NULL           | Channel display name                                                                       |
| `thumbnail_url`     | TEXT    |                    | Channel avatar URL                                                                         |
| `added_at`          | INTEGER | NOT NULL           | Unix timestamp when channel was added                                                      |
| `enabled`           | INTEGER | NOT NULL DEFAULT 1 | `1` = shown on dashboard; `0` = hidden. Config and cached data are retained when disabled. |
| `sort_order`        | INTEGER | NOT NULL DEFAULT 0 | Display order within the YouTube widget (lower = higher).                                  |
| `notify_new_videos` | INTEGER | NOT NULL DEFAULT 1 | Whether notifications are enabled for new videos from this channel.                        |
| `notify_live_start` | INTEGER | NOT NULL DEFAULT 1 | Whether notifications are enabled when a stream goes live.                                 |

**Indexes:**

No additional indexes; `channel_id` is the primary key and cardinality is low (personal use).

---

### 2.4 `yt_videos`

One row per video discovered for a configured channel.

| Column              | Type    | Constraints                             | Description                                                                 |
| ------------------- | ------- | --------------------------------------- | --------------------------------------------------------------------------- |
| `video_id`          | TEXT    | PRIMARY KEY                             | YouTube video ID                                                            |
| `channel_id`        | TEXT    | NOT NULL, FK → `yt_channels.channel_id` | Owning channel                                                              |
| `title`             | TEXT    | NOT NULL                                | Video title                                                                 |
| `published_at`      | INTEGER | NOT NULL                                | Unix timestamp of publication                                               |
| `thumbnail_url`     | TEXT    |                                         | Thumbnail URL (from API v3; may be null if only RSS data exists)            |
| `duration_sec`      | INTEGER |                                         | Video duration in seconds (from API v3; null until fetched)                 |
| `broadcast_status`  | TEXT    |                                         | `'none'` \| `'upcoming'` \| `'live'` — null means not a live broadcast      |
| `scheduled_start`   | INTEGER |                                         | Unix timestamp of scheduled stream start; null if not a stream              |
| `fetched_at`        | INTEGER | NOT NULL                                | Unix timestamp of last API v3 fetch for this video                          |
| `media_type`        | TEXT    |                                         | Classified media type (for example video, short, upcoming stream, or live). |
| `watched_at`        | INTEGER |                                         | Unix timestamp when the video was marked watched; null = unwatched.         |
| `actual_start_time` | INTEGER |                                         | Actual start time for a livestream, when known. Added by migration 005.     |
| `actual_end_time`   | INTEGER |                                         | Actual end time for a livestream, when known. Added by migration 005.       |
| `is_livestream`     | INTEGER | NOT NULL DEFAULT 0                      | Whether the video is a livestream lifecycle record. Added by migration 005. |

**Indexes:**

```sql
CREATE INDEX idx_yt_videos_channel_published
    ON yt_videos (channel_id, published_at DESC);

CREATE INDEX idx_yt_videos_broadcast_status
    ON yt_videos (broadcast_status)
    WHERE broadcast_status IN ('upcoming', 'live');

CREATE INDEX idx_yt_videos_media_type_published
    ON yt_videos (media_type, published_at DESC);

-- Migration 005 (livestream lifecycle):
CREATE INDEX idx_yt_videos_lifecycle_refresh
    ON yt_videos (broadcast_status, is_livestream, actual_end_time, actual_start_time);

CREATE INDEX idx_yt_videos_channel_lifecycle_sort
    ON yt_videos (channel_id, broadcast_status, is_livestream,
                  actual_end_time DESC, actual_start_time DESC,
                  scheduled_start DESC, published_at DESC);
```

**Constraints:**

- `channel_id` is a foreign key to `yt_channels.channel_id` with `ON DELETE CASCADE`.
- `broadcast_status` is free `TEXT` with no `CHECK`; code uses `none`, `upcoming`, or `live` (and null when broadcast metadata is unavailable). Upcoming/live rows receive lifecycle refreshes.
- Migration 005 only adds the lifecycle columns and indexes; it does not backfill existing rows. `database.ts` re-applies 005 when a profile lacks `actual_start_time`, `actual_end_time`, or `is_livestream` (see §1.3).

---

### 2.5 `yt_sync_retry_batches`

Tracks YouTube API batches that need retrying after a poll cycle. This supports recovery and diagnostics for incomplete video metadata synchronization.

Columns: `id` (autoincrement primary key), `poll_cycle_id`, `batch_index`, `batch_size`, `video_ids_json`, `source_channel_ids_json`, optional request/response/normalized-preview paths, `reason`, `attempt_count`, `status` (`pending`, `resolved`, or `dead`), optional `last_error` and `next_retry_at`, and `created_at`/`updated_at` timestamps. Status is constrained by `CHECK (status IN ('pending', 'resolved', 'dead'))` and defaults to `pending`; `attempt_count` defaults to 0. Indexes: `idx_yt_sync_retry_status_next (status, next_retry_at, created_at)` for due-retry lookup and `idx_yt_sync_retry_cycle (poll_cycle_id, batch_index)` for poll-cycle lookup.

### 2.6 `reddit_digest_posts`

Top posts per subreddit collected by the Reddit digest script.

| Column            | Type    | Constraints       | Description                                                                              |
| ----------------- | ------- | ----------------- | ---------------------------------------------------------------------------------------- |
| `post_id`         | TEXT    | PK part           | Reddit post ID (the `t3_xxxxx` base36 ID, stored without the `t3_` prefix)               |
| `week_start_date` | TEXT    | PK part, NOT NULL | ISO date for the start of the ingest week, based on the user's configured week-start day |
| `subreddit`       | TEXT    | NOT NULL          | Subreddit name (without `r/` prefix)                                                     |
| `title`           | TEXT    | NOT NULL          | Post title                                                                               |
| `url`             | TEXT    | NOT NULL          | Linked URL (or permalink for text posts)                                                 |
| `permalink`       | TEXT    | NOT NULL          | Full Reddit permalink path (e.g. `/r/sub/comments/xxx/...`)                              |
| `author`          | TEXT    |                   | Post author username; null if deleted                                                    |
| `score`           | INTEGER |                   | Upvote score at time of collection                                                       |
| `num_comments`    | INTEGER |                   | Comment count at time of collection                                                      |
| `created_utc`     | INTEGER | NOT NULL          | Unix timestamp of original post creation                                                 |
| `fetched_at`      | INTEGER | NOT NULL          | Unix timestamp when the script collected this post                                       |
| `viewed_at`       | INTEGER |                   | Unix timestamp when marked viewed; null = unviewed.                                      |

**Primary key:** `(post_id, week_start_date)`

**Indexes:**

```sql
CREATE INDEX idx_reddit_digest_subreddit_score
    ON reddit_digest_posts (subreddit, score DESC);

CREATE INDEX idx_reddit_digest_fetched_at
    ON reddit_digest_posts (fetched_at DESC);

CREATE INDEX idx_reddit_digest_week_start
    ON reddit_digest_posts (week_start_date DESC);

CREATE INDEX idx_reddit_digest_viewed_at
    ON reddit_digest_posts (viewed_at);

CREATE INDEX idx_reddit_digest_week_viewed
    ON reddit_digest_posts (week_start_date, viewed_at);
```

---

### 2.7 `saved_posts`

Links saved by the user through the ntfy flow or other supported Saved Posts paths. The source field supports Reddit, X/Twitter, Bluesky, and generic/legacy records; current metadata ingestion has dedicated support for Reddit, X, and Bluesky.

| Column            | Type    | Constraints                 | Description                                                                                                                                                                                                                        |
| ----------------- | ------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `post_id`         | TEXT    | PRIMARY KEY                 | Post/link ID (source-specific or hashed URL for generic)                                                                                                                                                                           |
| `title`           | TEXT    | NOT NULL                    | Post title                                                                                                                                                                                                                         |
| `url`             | TEXT    | NOT NULL                    | Linked URL (or permalink for text posts)                                                                                                                                                                                           |
| `permalink`       | TEXT    | NOT NULL                    | Full permalink path                                                                                                                                                                                                                |
| `subreddit`       | TEXT    |                             | Subreddit name; null for non-Reddit sources or if fetch failed                                                                                                                                                                     |
| `author`          | TEXT    |                             | Author username; null if deleted or unavailable                                                                                                                                                                                    |
| `score`           | INTEGER |                             | Score at time of ingestion                                                                                                                                                                                                         |
| `body`            | TEXT    |                             | Post body text (for text posts); null for link posts                                                                                                                                                                               |
| `saved_at`        | INTEGER | NOT NULL                    | Unix timestamp when the app ingested this post                                                                                                                                                                                     |
| `tags`            | TEXT    |                             | JSON array of tag strings, e.g. `["ai","research"]`; null if untagged                                                                                                                                                              |
| `note`            | TEXT    |                             | Optional note captured from the ntfy payload                                                                                                                                                                                       |
| `source`          | TEXT    | NOT NULL DEFAULT `'reddit'` | Link source: `'reddit'`, `'x'`, `'bsky'`, `'generic'`                                                                                                                                                                              |
| `viewed_at`       | INTEGER |                             | Unix timestamp when the item was marked viewed; null = unviewed                                                                                                                                                                    |
| `metadata_status` | TEXT    |                             | Added by migration 011. `'link_only'` when only the URL could be saved and no post metadata was fetched; null otherwise. Link-only upserts do not overwrite existing title/URL (see `src/main/sources/saved-post-persistence.ts`). |

**Full-text search:**

```sql
CREATE VIRTUAL TABLE saved_posts_fts
    USING fts5(title, body, subreddit, source, content='saved_posts', content_rowid='rowid');

-- Trigger to keep FTS index in sync:
CREATE TRIGGER saved_posts_ai AFTER INSERT ON saved_posts BEGIN
    INSERT INTO saved_posts_fts(rowid, title, body, subreddit, source)
        VALUES (new.rowid, new.title, new.body, new.subreddit, new.source);
END;

CREATE TRIGGER saved_posts_ad AFTER DELETE ON saved_posts BEGIN
    INSERT INTO saved_posts_fts(saved_posts_fts, rowid, title, body, subreddit, source)
        VALUES ('delete', old.rowid, old.title, old.body, old.subreddit, old.source);
END;

CREATE TRIGGER saved_posts_au AFTER UPDATE ON saved_posts BEGIN
    INSERT INTO saved_posts_fts(saved_posts_fts, rowid, title, body, subreddit, source)
        VALUES ('delete', old.rowid, old.title, old.body, old.subreddit, old.source);
    INSERT INTO saved_posts_fts(rowid, title, body, subreddit, source)
        VALUES (new.rowid, new.title, new.body, new.subreddit, new.source);
END;
```

**Indexes:**

```sql
CREATE INDEX idx_saved_posts_saved_at
    ON saved_posts (saved_at DESC);

CREATE INDEX idx_saved_posts_subreddit
    ON saved_posts (subreddit);

CREATE INDEX idx_saved_posts_source
    ON saved_posts (source);

CREATE INDEX idx_saved_posts_viewed_at
    ON saved_posts (viewed_at);

CREATE INDEX idx_saved_posts_saved_viewed
    ON saved_posts (saved_at DESC, viewed_at);
```

**Tags note:** Tags are stored as a JSON array in the `tags` column. This is sufficient given expected cardinality (personal use, tens to hundreds of posts); there is no normalized `tags` table. Tag filtering is done with `json_each()` in SQLite.

**Subreddit tag backfill (migration 008):** data-only migration (no schema change). For existing `source = 'reddit'` rows with a non-empty `subreddit`, it sets `tags` to a one-element array of the lowercased, trimmed subreddit when `tags` is null, empty, or `[]`, and otherwise appends that subreddit to valid JSON tag arrays when it is not already present (case-insensitive).

---

### 2.8 `ingested_links`

Deduplication and recency ledger for links received through ingestion.

| Column           | Type    | Constraints                 | Description                            |
| ---------------- | ------- | --------------------------- | -------------------------------------- |
| `url_key`        | TEXT    | PRIMARY KEY                 | Normalized/deduplication key.          |
| `normalized_url` | TEXT    | NOT NULL                    | Canonical URL associated with the key. |
| `first_seen_at`  | INTEGER | NOT NULL                    | First ingestion timestamp.             |
| `last_seen_at`   | INTEGER | NOT NULL                    | Most recent ingestion timestamp.       |
| `source`         | TEXT    | NOT NULL DEFAULT `'reddit'` | Ingestion source identifier.           |

Indexes: `idx_ingested_links_last_seen (last_seen_at DESC)` and `idx_ingested_links_source (source)`. Created by migration 009 and also re-created by `schema.ts` when the table is missing (see §1.3).

---

### 2.9 `themes`

User-created and built-in custom themes. This table is the extensibility hook for the theme system. The three built-in themes (`system`, `light`, `dark`) are **not** stored here — they are hardcoded in the renderer's `ThemeProvider`. Only user-created themes are persisted as rows.

The table is created in `001_initial.sql` and ships empty, so custom theme support needed no later schema change.

| Column       | Type    | Constraints | Description                                                                                                                                                                                  |
| ------------ | ------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`         | TEXT    | PRIMARY KEY | Unique theme identifier. For user-created themes: a slug derived from the name, e.g. `"solarized-dark"`. Must not collide with reserved built-in IDs: `system`, `light`, `dark`.             |
| `name`       | TEXT    | NOT NULL    | Human-readable display name, e.g. `"Solarized Dark"`                                                                                                                                         |
| `tokens`     | TEXT    | NOT NULL    | JSON object mapping CSS variable names to values. Shape: `{ "--background": "...", "--foreground": "...", ... }` — uses the same variable names as shadcn/ui's Tailwind CSS variable system. |
| `created_at` | INTEGER | NOT NULL    | Unix timestamp when the theme was created                                                                                                                                                    |

**Token shape (example):**

```json
{
  "--background": "0 0% 100%",
  "--foreground": "222.2 84% 4.9%",
  "--primary": "221.2 83.2% 53.3%",
  "--primary-foreground": "210 40% 98%"
}
```

Tokens use Tailwind's HSL format (space-separated `H S% L%` without the `hsl()` wrapper), matching how shadcn/ui declares theme variables in `globals.css`.

**Current behavior:** Settings supports creating, editing, deleting, importing, and exporting custom themes. The `active_theme_id` setting stores a built-in ID (`system`, `light`, or `dark`) or a custom `themes.id`. The renderer's `ThemeProvider` loads custom token maps and applies them as CSS variables.

**Indexes:** None (the table has zero or very few rows).

---

### 2.10 `scripts`

Registered Python scripts managed by the Script Manager.

| Column        | Type    | Constraints                  | Description                                                           |
| ------------- | ------- | ---------------------------- | --------------------------------------------------------------------- |
| `id`          | INTEGER | PRIMARY KEY AUTOINCREMENT    | Script row ID                                                         |
| `name`        | TEXT    | NOT NULL                     | User-supplied display name                                            |
| `description` | TEXT    |                              | Optional script description shown in Script Manager                   |
| `file_path`   | TEXT    | NOT NULL                     | Absolute path to the `.py` file                                       |
| `interpreter` | TEXT    | NOT NULL DEFAULT `'python3'` | Interpreter to use                                                    |
| `args`        | TEXT    |                              | Arguments string (space-separated); null if none                      |
| `schedule`    | TEXT    |                              | JSON schedule config (see below); null = manual only                  |
| `enabled`     | INTEGER | NOT NULL DEFAULT 1           | `1` = auto-run enabled for eligible scheduled scripts; `0` = disabled |
| `created_at`  | INTEGER | NOT NULL                     | Unix timestamp when script was registered                             |

**Schedule JSON shape:**

```json
// Manual only — schedule column is NULL

// On app start:
{ "type": "on_app_start" }

// Every N minutes:
{ "type": "interval", "minutes": 60 }

// Daily at fixed time:
{ "type": "fixed_time", "hour": 6, "minute": 0 }

// The current scheduler also supports daily, weekly, and monthly schedules,
// plus run_on_app_start for supported schedule types.
```

**Normalization rule:** manual schedule (`schedule IS NULL`) always implies `enabled = 0`. The backend rejects any attempt to persist manual schedule with auto-run enabled.

---

### 2.11 `script_runs`

Execution history for each registered script.

| Column        | Type    | Constraints                 | Description                                                    |
| ------------- | ------- | --------------------------- | -------------------------------------------------------------- |
| `id`          | INTEGER | PRIMARY KEY AUTOINCREMENT   | Run row ID                                                     |
| `script_id`   | INTEGER | NOT NULL, FK → `scripts.id` | Owning script                                                  |
| `started_at`  | INTEGER | NOT NULL                    | Unix timestamp when execution started                          |
| `finished_at` | INTEGER |                             | Unix timestamp when execution completed; null if still running |
| `exit_code`   | INTEGER |                             | Process exit code; null if still running or killed             |
| `stdout`      | TEXT    |                             | Captured stdout (truncated to 50KB)                            |
| `stderr`      | TEXT    |                             | Captured stderr (truncated to 50KB)                            |

**Indexes:**

```sql
CREATE INDEX idx_script_runs_script_started
    ON script_runs (script_id, started_at DESC);
```

`script_id` is a foreign key to `scripts.id` with `ON DELETE CASCADE`.

**Stale detection query** (computed at read time — no extra columns needed):

```sql
-- For a given script_id, get the last successful run:
SELECT finished_at
FROM script_runs
WHERE script_id = ? AND exit_code = 0
ORDER BY started_at DESC
LIMIT 1;
```

A script is stale when `(current_unix_time - finished_at) > schedule_interval_seconds`. Scripts with `schedule IS NULL` or `schedule.type = 'on_app_start'` are excluded from stale detection.

### 2.12 `script_notifications`

Persistent notifications produced by script runs and startup scheduling warnings.

| Column       | Type    | Constraints                                   | Description                              |
| ------------ | ------- | --------------------------------------------- | ---------------------------------------- |
| `id`         | INTEGER | PRIMARY KEY AUTOINCREMENT                     | Notification row ID.                     |
| `script_id`  | INTEGER | NOT NULL, FK → `scripts.id` ON DELETE CASCADE | Script associated with the notification. |
| `run_id`     | INTEGER | FK → `script_runs.id` ON DELETE SET NULL      | Related run, when applicable.            |
| `severity`   | TEXT    | NOT NULL, CHECK info/warning/error            | Notification severity.                   |
| `message`    | TEXT    | NOT NULL                                      | User-facing notification text.           |
| `is_read`    | INTEGER | NOT NULL DEFAULT 0                            | Read state.                              |
| `created_at` | INTEGER | NOT NULL                                      | Creation timestamp.                      |
| `read_at`    | INTEGER |                                               | When the notification was marked read.   |

Indexes: `idx_script_notifications_created (created_at DESC)` for newest-first listing and `idx_script_notifications_read (is_read, created_at DESC)` for unread filtering.

---

### 2.13 `weather_locations`

Saved weather locations. Created by migration 002.

| Column         | Type    | Constraints | Description                                |
| -------------- | ------- | ----------- | ------------------------------------------ |
| `id`           | TEXT    | PRIMARY KEY | Location ID                                |
| `name`         | TEXT    | NOT NULL    | Location display name                      |
| `admin1`       | TEXT    |             | First-level administrative region          |
| `country`      | TEXT    |             | Country name                               |
| `country_code` | TEXT    |             | Country code                               |
| `latitude`     | REAL    | NOT NULL    | Latitude                                   |
| `longitude`    | REAL    | NOT NULL    | Longitude                                  |
| `timezone`     | TEXT    | NOT NULL    | IANA timezone name                         |
| `created_at`   | INTEGER | NOT NULL    | Unix timestamp when the location was added |

### 2.14 `weather_cache`

Latest forecast snapshot per location, stored as JSON. Weather settings themselves live in `settings` (`weather_settings_json`).

| Column         | Type    | Constraints                                                | Description                 |
| -------------- | ------- | ---------------------------------------------------------- | --------------------------- |
| `location_id`  | TEXT    | PRIMARY KEY, FK → `weather_locations.id` ON DELETE CASCADE | Owning location             |
| `current_json` | TEXT    | NOT NULL                                                   | Current conditions          |
| `hourly_json`  | TEXT    | NOT NULL                                                   | Hourly forecast             |
| `daily_json`   | TEXT    | NOT NULL                                                   | Daily forecast              |
| `alerts_json`  | TEXT    | NOT NULL                                                   | Active alerts               |
| `fetched_at`   | INTEGER | NOT NULL                                                   | Unix timestamp of the fetch |

Index: `idx_weather_cache_fetched_at (fetched_at DESC)`.

### 2.15 `weather_alert_state`

Tracks the last notified alert per location to avoid repeat notifications.

| Column             | Type    | Constraints                                                | Description                             |
| ------------------ | ------- | ---------------------------------------------------------- | --------------------------------------- |
| `location_id`      | TEXT    | PRIMARY KEY, FK → `weather_locations.id` ON DELETE CASCADE | Owning location                         |
| `alert_hash`       | TEXT    |                                                            | Hash of the last notified alert set     |
| `last_notified_at` | INTEGER |                                                            | Unix timestamp of the last notification |

### 2.16 `astronomy_cache`

Locally calculated astronomy data for a weather location. Created by migration 010.

| Column          | Type    | Constraints                                                | Description                              |
| --------------- | ------- | ---------------------------------------------------------- | ---------------------------------------- |
| `location_id`   | TEXT    | PRIMARY KEY, FK → `weather_locations.id` ON DELETE CASCADE | Owning location                          |
| `payload_json`  | TEXT    | NOT NULL                                                   | Calculated astronomy payload             |
| `status`        | TEXT    | NOT NULL                                                   | Calculation status                       |
| `for_timestamp` | INTEGER |                                                            | Timestamp the payload was calculated for |
| `calculated_at` | INTEGER |                                                            | When the calculation ran                 |

Index: `idx_astronomy_cache_calculated_at (calculated_at DESC)`.

### 2.17 `sports_leagues`

Leagues the user follows. Created by migration 003.

| Column       | Type    | Constraints        | Description               |
| ------------ | ------- | ------------------ | ------------------------- |
| `league_id`  | TEXT    | PRIMARY KEY        | League ID                 |
| `sport`      | TEXT    | NOT NULL           | Sport name                |
| `name`       | TEXT    | NOT NULL           | League display name       |
| `country`    | TEXT    |                    | Country                   |
| `logo_url`   | TEXT    |                    | Logo URL                  |
| `enabled`    | INTEGER | NOT NULL DEFAULT 1 | Enabled flag              |
| `sort_order` | INTEGER | NOT NULL DEFAULT 0 | Display order             |
| `added_at`   | INTEGER | NOT NULL           | Unix timestamp when added |

### 2.18 `sports_teams`

Teams the user follows.

| Column       | Type    | Constraints                                                 | Description               |
| ------------ | ------- | ----------------------------------------------------------- | ------------------------- |
| `team_id`    | TEXT    | PRIMARY KEY                                                 | Team ID                   |
| `league_id`  | TEXT    | NOT NULL, FK → `sports_leagues.league_id` ON DELETE CASCADE | Owning league             |
| `sport`      | TEXT    | NOT NULL                                                    | Sport name                |
| `name`       | TEXT    | NOT NULL                                                    | Team name                 |
| `short_name` | TEXT    |                                                             | Short name                |
| `badge_url`  | TEXT    |                                                             | Badge image URL           |
| `enabled`    | INTEGER | NOT NULL DEFAULT 1                                          | Enabled flag              |
| `sort_order` | INTEGER | NOT NULL DEFAULT 0                                          | Display order             |
| `added_at`   | INTEGER | NOT NULL                                                    | Unix timestamp when added |

### 2.19 `sports_events`

Cached fixtures and results. Dates and times are text, not epoch integers.

| Column                 | Type | Constraints                                                 | Description                                                                          |
| ---------------------- | ---- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `event_id`             | TEXT | PRIMARY KEY                                                 | Event ID                                                                             |
| `league_id`            | TEXT | NOT NULL, FK → `sports_leagues.league_id` ON DELETE CASCADE | Owning league                                                                        |
| `sport`                | TEXT | NOT NULL                                                    | Sport name                                                                           |
| `home_team_id`         | TEXT |                                                             | Home team ID (not a foreign key)                                                     |
| `away_team_id`         | TEXT |                                                             | Away team ID (not a foreign key)                                                     |
| `home_team`            | TEXT | NOT NULL                                                    | Home team name                                                                       |
| `away_team`            | TEXT | NOT NULL                                                    | Away team name                                                                       |
| `home_score`           | TEXT |                                                             | Home score                                                                           |
| `away_score`           | TEXT |                                                             | Away score                                                                           |
| `event_date`           | TEXT | NOT NULL                                                    | Event date                                                                           |
| `event_time`           | TEXT |                                                             | Event time                                                                           |
| `status`               | TEXT |                                                             | Event status                                                                         |
| `venue`                | TEXT |                                                             | Venue name                                                                           |
| `fetched_date`         | TEXT | NOT NULL                                                    | Date the row was fetched                                                             |
| `home_team_normalized` | TEXT |                                                             | Migration 006: lowercased home team name with spaces, `.`, `-`, `'`, and `&` removed |
| `away_team_normalized` | TEXT |                                                             | Migration 006: same normalization for the away team                                  |
| `venue_city`           | TEXT |                                                             | Migration 012                                                                        |
| `venue_region`         | TEXT |                                                             | Migration 012                                                                        |
| `venue_country`        | TEXT |                                                             | Migration 012                                                                        |

**Indexes:**

```sql
CREATE INDEX idx_sports_events_sport_date ON sports_events (sport, event_date);
CREATE INDEX idx_sports_events_team_date ON sports_events (home_team_id, away_team_id, event_date);
CREATE INDEX idx_sports_events_home_team_normalized_date ON sports_events (home_team_normalized, event_date);
CREATE INDEX idx_sports_events_away_team_normalized_date ON sports_events (away_team_normalized, event_date);
```

### 2.20 `sports_cache_meta`

Records which sport/date combinations have been fetched. Primary key is `(sport, fetch_date)`.

| Column       | Type    | Constraints       | Description                 |
| ------------ | ------- | ----------------- | --------------------------- |
| `sport`      | TEXT    | PK part, NOT NULL | Sport name                  |
| `fetch_date` | TEXT    | PK part, NOT NULL | Date fetched                |
| `fetched_at` | INTEGER | NOT NULL          | Unix timestamp of the fetch |

### 2.21 `sports_opponent_cache`

Cached name and badge for opponent teams that are not followed. Created by migration 004.

| Column       | Type    | Constraints | Description                 |
| ------------ | ------- | ----------- | --------------------------- |
| `team_id`    | TEXT    | PRIMARY KEY | Team ID                     |
| `name`       | TEXT    | NOT NULL    | Team name                   |
| `badge_url`  | TEXT    |             | Badge image URL             |
| `fetched_at` | INTEGER | NOT NULL    | Unix timestamp of the fetch |

---

## 3. Entity Relationships

```
meta               (standalone — no FK)
settings           (standalone — no FK)
                   └── active_theme_id references themes.id (soft ref — not enforced by FK;
                       built-in IDs 'system'/'light'/'dark' have no row in themes table)

themes             (standalone — user-created theme records)

yt_channels 1───* yt_videos          (ON DELETE CASCADE)

yt_sync_retry_batches   (standalone — video_ids_json / source_channel_ids_json are
                         JSON, not foreign keys)

reddit_digest_posts     (standalone — populated by Reddit digest script)

saved_posts             (standalone — populated by ntfy ingestion)
    └── saved_posts_fts (FTS5 virtual table, synced via triggers)

ingested_links          (standalone — deduplication ledger)

weather_locations 1───1 weather_cache         (ON DELETE CASCADE)
    ├── 1───1 weather_alert_state             (ON DELETE CASCADE)
    └── 1───1 astronomy_cache                 (ON DELETE CASCADE)

sports_leagues 1───* sports_teams             (ON DELETE CASCADE)
    └── 1───* sports_events                   (ON DELETE CASCADE)
sports_events.home_team_id / away_team_id     (plain TEXT, no FK)
sports_cache_meta, sports_opponent_cache      (standalone)

scripts 1───* script_runs                     (ON DELETE CASCADE)
scripts 1───* script_notifications            (ON DELETE CASCADE)
script_runs 1───* script_notifications        (run_id, ON DELETE SET NULL)
```

---

## 4. Key Constraints

- **YouTube API key** is never stored in SQLite. It lives in `safeStorage` encrypted storage managed by Electron.
- **Cascade deletes** are enabled: removing a channel deletes its videos; removing a weather location deletes its weather cache, alert state, and astronomy cache; removing a league deletes its teams and events; removing a script deletes its runs and notifications. Deleting a run nulls a notification's `run_id` reference.
- **Upsert semantics**: ingestion into `yt_videos`, `reddit_digest_posts`, and `saved_posts` is written to be idempotent on re-poll (`INSERT OR REPLACE` or `INSERT ... ON CONFLICT DO UPDATE`).
- **Output truncation**: `script_runs.stdout` and `script_runs.stderr` are truncated at 50KB before insert. The truncation happens in the executor, not via a DB constraint.
- **FTS5 sync**: `saved_posts_fts` is an external-content FTS5 table kept in sync with `saved_posts` via INSERT/UPDATE/DELETE triggers. If it becomes corrupt, it can be rebuilt with `INSERT INTO saved_posts_fts(saved_posts_fts) VALUES ('rebuild')`.
