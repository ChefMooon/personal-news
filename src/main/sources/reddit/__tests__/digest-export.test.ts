import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildRedditDigestExportPayload,
  getRedditDigestExportDefaultFilename,
} from "../digest-export";

let db: Database.Database;

beforeEach(() => {
  db = new Database(":memory:");
  db.exec(`
    CREATE TABLE settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE reddit_digest_posts (
      post_id         TEXT NOT NULL,
      week_start_date TEXT NOT NULL,
      subreddit       TEXT NOT NULL,
      title           TEXT NOT NULL,
      url             TEXT NOT NULL,
      permalink       TEXT NOT NULL,
      author          TEXT,
      score           INTEGER,
      num_comments    INTEGER,
      created_utc     INTEGER NOT NULL,
      fetched_at      INTEGER NOT NULL,
      viewed_at       INTEGER,
      PRIMARY KEY (post_id, week_start_date)
    );
  `);
});

afterEach(() => {
  db.close();
});

describe("reddit digest export", () => {
  it("exports subreddits, weekStart, and posts in deterministic order", () => {
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(
      "reddit_digest_subreddits",
      JSON.stringify(["typescript", "electronjs"]),
    );
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(
      "reddit_digest_week_start",
      "monday",
    );

    const insertPost = db.prepare(`
      INSERT INTO reddit_digest_posts (
        post_id, week_start_date, subreddit, title, url, permalink,
        author, score, num_comments, created_utc, fetched_at, viewed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertPost.run(
      "p1",
      "2026-11-16",
      "typescript",
      "Older week post",
      "https://example.com/1",
      "/r/typescript/comments/p1",
      "alice",
      500,
      20,
      1700000100,
      1700000200,
      null,
    );
    insertPost.run(
      "p2",
      "2026-11-23",
      "typescript",
      "Lower score post",
      "https://example.com/2",
      "/r/typescript/comments/p2",
      "bob",
      100,
      10,
      1700100100,
      1700100200,
      1700100300,
    );
    insertPost.run(
      "p3",
      "2026-11-23",
      "electronjs",
      "Alphabetically earlier subreddit",
      "https://example.com/3",
      "/r/electronjs/comments/p3",
      "carol",
      50,
      5,
      1700100050,
      1700100200,
      null,
    );
    insertPost.run(
      "p4",
      "2026-11-23",
      "typescript",
      "Same score newer post",
      "https://example.com/4",
      "/r/typescript/comments/p4",
      null,
      100,
      null,
      1700100500,
      1700100600,
      null,
    );
    insertPost.run(
      "p5",
      "2026-11-23",
      "typescript",
      "Highest score post",
      "https://example.com/5",
      "/r/typescript/comments/p5",
      "dave",
      300,
      45,
      1700100000,
      1700100200,
      null,
    );

    const now = new Date("2026-12-01T15:30:00.000Z");
    const payload = buildRedditDigestExportPayload(db, "1.2.3", now);

    expect(payload.exportedAt).toBe("2026-12-01T15:30:00.000Z");
    expect(payload.appVersion).toBe("1.2.3");
    expect(payload.settings).toEqual({
      subreddits: ["typescript", "electronjs"],
      weekStart: "monday",
    });
    expect(payload.posts.map((post) => post.post_id)).toEqual([
      "p3",
      "p5",
      "p4",
      "p2",
      "p1",
    ]);
    expect(payload.posts[0]).toEqual({
      post_id: "p3",
      week_start_date: "2026-11-23",
      subreddit: "electronjs",
      title: "Alphabetically earlier subreddit",
      url: "https://example.com/3",
      permalink: "/r/electronjs/comments/p3",
      author: "carol",
      score: 50,
      num_comments: 5,
      created_utc: 1700100050,
      fetched_at: 1700100200,
      viewed_at: null,
    });
  });

  it("handles empty posts and missing or invalid settings gracefully", () => {
    const now = new Date("2026-12-01T00:00:00.000Z");
    expect(buildRedditDigestExportPayload(db, "1.0.0", now)).toEqual({
      exportedAt: "2026-12-01T00:00:00.000Z",
      appVersion: "1.0.0",
      settings: {
        subreddits: [],
        weekStart: null,
      },
      posts: [],
    });

    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(
      "reddit_digest_subreddits",
      "{not-valid-json",
    );
    expect(buildRedditDigestExportPayload(db, "1.0.0", now).settings).toEqual({
      subreddits: [],
      weekStart: null,
    });

    db.prepare("UPDATE settings SET value = ? WHERE key = ?").run(
      JSON.stringify({ not: "an-array" }),
      "reddit_digest_subreddits",
    );
    expect(buildRedditDigestExportPayload(db, "1.0.0", now).settings).toEqual({
      subreddits: [],
      weekStart: null,
    });

    db.prepare("UPDATE settings SET value = ? WHERE key = ?").run(
      JSON.stringify(["typescript", 42, null, "electronjs"]),
      "reddit_digest_subreddits",
    );
    expect(
      buildRedditDigestExportPayload(db, "1.0.0", now).settings.subreddits,
    ).toEqual(["typescript", "electronjs"]);
  });

  it("formats default export filename as reddit-digest-export-YYYY-MM-DD.json", () => {
    expect(
      getRedditDigestExportDefaultFilename(
        new Date("2026-12-01T23:59:59.000Z"),
      ),
    ).toBe("reddit-digest-export-2026-12-01.json");
    expect(
      getRedditDigestExportDefaultFilename(
        new Date("2026-01-05T00:00:00.000Z"),
      ),
    ).toBe("reddit-digest-export-2026-01-05.json");
  });
});
