import type Database from "better-sqlite3";
import type { DigestPost } from "../../../shared/ipc-types";

export interface RedditDigestExportPayload {
  exportedAt: string;
  appVersion: string;
  settings: {
    subreddits: string[];
    weekStart: string | null;
  };
  posts: DigestPost[];
}

function parseSubredditsSetting(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

export function getRedditDigestExportDefaultFilename(now?: Date): string {
  const datePart = (now ?? new Date()).toISOString().slice(0, 10);
  return `reddit-digest-export-${datePart}.json`;
}

export function buildRedditDigestExportPayload(
  db: Database.Database,
  appVersion: string,
  now?: Date,
): RedditDigestExportPayload {
  const settingRows = db
    .prepare(
      "SELECT key, value FROM settings WHERE key IN ('reddit_digest_subreddits', 'reddit_digest_week_start')",
    )
    .all() as Array<{ key: string; value: string }>;

  const settingsByKey = new Map(settingRows.map((row) => [row.key, row.value]));
  const subreddits = parseSubredditsSetting(
    settingsByKey.get("reddit_digest_subreddits"),
  );
  const weekStart = settingsByKey.get("reddit_digest_week_start") ?? null;

  const posts = db
    .prepare(
      `SELECT
        post_id,
        week_start_date,
        subreddit,
        title,
        url,
        permalink,
        author,
        score,
        num_comments,
        created_utc,
        fetched_at,
        viewed_at
      FROM reddit_digest_posts
      ORDER BY week_start_date DESC, subreddit ASC, score DESC, created_utc DESC`,
    )
    .all() as DigestPost[];

  return {
    exportedAt: (now ?? new Date()).toISOString(),
    appVersion,
    settings: {
      subreddits,
      weekStart,
    },
    posts,
  };
}
