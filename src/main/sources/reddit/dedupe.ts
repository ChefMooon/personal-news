import type Database from "better-sqlite3";
import { parseXLink } from "../x-links";
import { parseBlueskyPostUrl } from "../bluesky";
import { parseRedditPostUrl } from "./validation";

export interface NtfyDedupeTracker {
  shouldProcessUrl(rawUrl: string, now?: number): boolean;
  backfillExistingSavedPosts(): number;
  removeUrls(rawUrls: string[]): number;
}

export function normalizeUrlForDedupe(rawUrl: string): string | null {
  const trimmedUrl = rawUrl.trim();
  if (!trimmedUrl) {
    return null;
  }

  try {
    const parsedUrl = new URL(trimmedUrl);
    const redditPost = parseRedditPostUrl(trimmedUrl);
    if (redditPost) return redditPost.canonicalUrl;
    const xPostUrl = parseXLink(trimmedUrl)?.canonicalPostUrl;
    if (xPostUrl) return xPostUrl;
    const dedupeCandidate = new URL(trimmedUrl);
    dedupeCandidate.search = "";
    dedupeCandidate.hash = "";
    const bskyPost = parseBlueskyPostUrl(dedupeCandidate.toString());
    if (bskyPost)
      return `https://bsky.app/profile/${bskyPost.handle}/post/${bskyPost.rkey}`;
    const protocol = parsedUrl.protocol.toLowerCase();
    const hostname = parsedUrl.hostname.toLowerCase();
    const defaultPort =
      protocol === "http:" ? "80" : protocol === "https:" ? "443" : null;
    const port =
      parsedUrl.port && parsedUrl.port !== defaultPort
        ? `:${parsedUrl.port}`
        : "";
    const path = parsedUrl.pathname === "/" ? "" : parsedUrl.pathname;
    const search = parsedUrl.search || "";

    if (!path && !search) {
      return `${protocol}//${hostname}${port}`;
    }

    return `${protocol}//${hostname}${port}${path}${search}`;
  } catch {
    return null;
  }
}

export function createNtfyDedupeTracker(
  db: Database.Database,
  source = "reddit",
  canPersist: () => boolean = () => true,
): NtfyDedupeTracker {
  const seenInRun = new Set<string>();

  // Older versions stored each share URL separately. Re-key only recognized X
  // posts, retaining history even after the saved record has been deleted.
  db.transaction(() => {
    if (!canPersist()) return;
    const legacyRows = db
      .prepare(
        "SELECT * FROM ingested_links WHERE url_key LIKE '%x.com/%' OR url_key LIKE '%twitter.com/%'",
      )
      .all() as Array<{
      url_key: string;
      normalized_url: string;
      first_seen_at: number;
      last_seen_at: number;
      source: string;
    }>;
    const merge = db.prepare(`
      INSERT INTO ingested_links (url_key, normalized_url, first_seen_at, last_seen_at, source)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(url_key) DO UPDATE SET
        first_seen_at = MIN(ingested_links.first_seen_at, excluded.first_seen_at),
        last_seen_at = MAX(ingested_links.last_seen_at, excluded.last_seen_at)
    `);
    const remove = db.prepare("DELETE FROM ingested_links WHERE url_key = ?");
    for (const row of legacyRows) {
      const canonical = parseXLink(row.url_key)?.canonicalPostUrl;
      if (!canonical || canonical === row.url_key) continue;
      merge.run(
        canonical,
        canonical,
        row.first_seen_at,
        row.last_seen_at,
        row.source,
      );
      remove.run(row.url_key);
    }

    if (canPersist()) {
      const oldBsky = db
        .prepare(
          "SELECT url_key, normalized_url, first_seen_at, last_seen_at, source FROM ingested_links WHERE lower(url_key) LIKE '%bsky.app/%'",
        )
        .all() as typeof legacyRows;
      for (const row of oldBsky) {
        const canonical = normalizeUrlForDedupe(row.url_key);
        if (
          !canonical ||
          canonical === row.url_key ||
          !canonical.startsWith("https://bsky.app/profile/")
        )
          continue;
        merge.run(
          canonical,
          canonical,
          row.first_seen_at,
          row.last_seen_at,
          row.source,
        );
        remove.run(row.url_key);
      }
    }
  })();

  const existingStmt = db.prepare(
    "SELECT 1 FROM ingested_links WHERE url_key = ?",
  );

  const insertStmt = db.prepare(`
    INSERT INTO ingested_links (url_key, normalized_url, first_seen_at, last_seen_at, source)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(url_key) DO UPDATE SET
      last_seen_at = excluded.last_seen_at,
      source = COALESCE(ingested_links.source, excluded.source)
  `);

  function shouldProcessUrl(
    rawUrl: string,
    now = Math.floor(Date.now() / 1000),
  ): boolean {
    const normalizedUrl = normalizeUrlForDedupe(rawUrl);
    if (!normalizedUrl) {
      return true;
    }

    if (seenInRun.has(normalizedUrl)) {
      return false;
    }

    const existing = existingStmt.get(normalizedUrl) as
      { "1"?: number } | undefined;
    if (existing) {
      seenInRun.add(normalizedUrl);
      return false;
    }

    if (!canPersist()) {
      return false;
    }
    insertStmt.run(normalizedUrl, normalizedUrl, now, now, source);
    seenInRun.add(normalizedUrl);
    return true;
  }

  function backfillExistingSavedPosts(): number {
    return db.transaction(() => {
      if (!canPersist()) {
        return 0;
      }
      const rows = db
        .prepare(
          "SELECT url, saved_at FROM saved_posts WHERE url IS NOT NULL AND trim(url) <> ''",
        )
        .all() as Array<{ url: string; saved_at: number | null }>;

      let inserted = 0;
      const now = Math.floor(Date.now() / 1000);

      for (const row of rows) {
        const normalizedUrl = normalizeUrlForDedupe(row.url);
        if (!normalizedUrl) {
          continue;
        }

        const existing = existingStmt.get(normalizedUrl) as
          { "1"?: number } | undefined;
        if (existing) {
          continue;
        }

        insertStmt.run(
          normalizedUrl,
          normalizedUrl,
          row.saved_at ?? now,
          row.saved_at ?? now,
          source,
        );
        inserted += 1;
      }

      return inserted;
    })();
  }

  function removeUrls(rawUrls: string[]): number {
    const normalizedKeys = rawUrls
      .map((rawUrl) => normalizeUrlForDedupe(rawUrl))
      .filter((value): value is string => Boolean(value));

    if (normalizedKeys.length === 0) {
      return 0;
    }

    const placeholders = normalizedKeys.map(() => "?").join(", ");
    const result = db
      .prepare(`DELETE FROM ingested_links WHERE url_key IN (${placeholders})`)
      .run(...normalizedKeys);

    for (const key of normalizedKeys) {
      seenInRun.delete(key);
    }

    return result.changes;
  }

  return {
    shouldProcessUrl,
    backfillExistingSavedPosts,
    removeUrls,
  };
}
