import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";

const { settings, fetchMetadataForUrl } = vi.hoisted(() => ({
  settings: new Map<string, string>(),
  fetchMetadataForUrl: vi.fn(),
}));

vi.mock("../../../settings/store", () => ({
  getSetting: (key: string): string | null => settings.get(key) ?? null,
}));
vi.mock("../../link-sources", () => ({ fetchMetadataForUrl }));
vi.mock("../../../dev-test-data", () => ({ isDevTestDataActive: () => false }));

import { pollNtfy } from "../ntfy";
import { processItemsWithDelay } from "../ntfy";
import { abortableDelay, type SyncContext } from "../../../sync/registry";

let db: Database.Database | null = null;

function createNtfyDatabase(): Database.Database {
  const database = new Database(":memory:");
  database.exec(`
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE saved_posts (
      post_id TEXT PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL,
      permalink TEXT NOT NULL, subreddit TEXT, author TEXT, score INTEGER,
      body TEXT, saved_at INTEGER NOT NULL, tags TEXT, note TEXT,
      source TEXT NOT NULL DEFAULT 'reddit', metadata_status TEXT
    );
    CREATE TABLE ingested_links (
      url_key TEXT PRIMARY KEY, normalized_url TEXT NOT NULL,
      first_seen_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL,
      source TEXT NOT NULL DEFAULT 'reddit'
    );
  `);
  db = database;
  return database;
}

function mockNtfyResponse(messages: Array<{ id: string; url: string }>): void {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      text: async () =>
        messages
          .map(({ id, url }) =>
            JSON.stringify({
              id,
              event: "message",
              message: JSON.stringify({ url }),
            }),
          )
          .join("\n"),
    }),
  );
}

function post(url: string) {
  return {
    postId: url.split("/").pop()!,
    title: "Link",
    url,
    permalink: url,
    subreddit: null,
    author: null,
    score: null,
    body: null,
    source: "generic",
    savedAt: 1_700_000_000,
    note: null,
    tags: null,
  };
}

afterEach(() => {
  db?.close();
  db = null;
  settings.clear();
  fetchMetadataForUrl.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("ntfy cancellation", () => {
  it("keeps committed posts, releases dropped URLs, and resumes from before the first dropped item", async () => {
    vi.useFakeTimers();
    const database = createNtfyDatabase();
    settings.set("ntfy_topic", "saved-links");
    const urls = [
      "https://example.com/one",
      "https://example.com/two",
      "https://example.com/three",
    ];
    mockNtfyResponse(
      urls.map((url, index) => ({ id: `message-${index + 1}`, url })),
    );
    fetchMetadataForUrl.mockImplementation(async (url: string) => post(url));
    database
      .prepare("INSERT INTO settings (key, value) VALUES (?, ?)")
      .run("ntfy_last_sync_summary", "previous-summary");
    const controller = new AbortController();
    let total = 0;
    let completed = 0;
    const context = {
      key: "saved_posts",
      origin: "manual",
      signal: controller.signal,
      setTotal: (value: number) => {
        total = value;
      },
      unitDone: (committed = true) => {
        if (committed) completed++;
        controller.abort();
      },
      progress: { total: 0, completed: 0 },
    } as SyncContext;

    await expect(pollNtfy(database, "manual", context)).resolves.toEqual({
      postsIngested: 1,
      messagesReceived: 3,
      linkOnlyCount: 0,
    });
    expect(total).toBe(3);
    expect(completed).toBe(1);
    expect(database.prepare("SELECT post_id FROM saved_posts").all()).toEqual([
      { post_id: "one" },
    ]);
    expect(
      database
        .prepare(
          "SELECT normalized_url FROM ingested_links ORDER BY normalized_url",
        )
        .all(),
    ).toEqual([{ normalized_url: urls[0] }]);
    expect(
      database
        .prepare("SELECT value FROM settings WHERE key='ntfy_last_message_id'")
        .get(),
    ).toEqual({ value: "message-1" });
    expect(
      database
        .prepare(
          "SELECT value FROM settings WHERE key='ntfy_last_sync_summary'",
        )
        .get(),
    ).toEqual({ value: "previous-summary" });

    const retryContext = {
      ...context,
      signal: new AbortController().signal,
      setTotal: () => {},
      unitDone: () => {},
      progress: { total: 0, completed: 0 },
    } as SyncContext;
    const retryPoll = pollNtfy(database, "manual", retryContext);
    await vi.runAllTimersAsync();
    await expect(retryPoll).resolves.toMatchObject({ postsIngested: 2 });
    expect(
      database
        .prepare("SELECT post_id FROM saved_posts ORDER BY post_id")
        .all(),
    ).toEqual([{ post_id: "one" }, { post_id: "three" }, { post_id: "two" }]);
    expect(fetchMetadataForUrl).toHaveBeenCalledTimes(3);
  });

  it("stops promptly when cancellation interrupts the inter-item delay", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const work = processItemsWithDelay([1, 2], async () => {}, {
      delayMs: 5_000,
      signal: controller.signal,
      delayFn: (ms) => abortableDelay(ms, controller.signal),
    });
    const rejected = expect(work).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await rejected;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not advance past an earliest failure with a null retry cursor", async () => {
    vi.useFakeTimers();
    const database = createNtfyDatabase();
    settings.set("ntfy_topic", "saved-links");
    const urls = [
      "https://example.com/one",
      "https://example.com/two",
      "https://example.com/three",
    ];
    mockNtfyResponse(
      urls.map((url, index) => ({ id: `message-${index + 1}`, url })),
    );
    fetchMetadataForUrl.mockImplementation(async (url: string) => {
      if (url === urls[0]) throw new Error("temporary failure");
      return post(url);
    });
    const controller = new AbortController();
    let successfulUnits = 0;
    const context = {
      key: "saved_posts",
      origin: "manual",
      signal: controller.signal,
      setTotal: () => {},
      unitDone: (committed = true) => {
        if (committed && ++successfulUnits === 1) controller.abort();
      },
      progress: { total: 0, completed: 0 },
    } as SyncContext;

    const poll = pollNtfy(database, "manual", context);
    await vi.runAllTimersAsync();
    await expect(poll).resolves.toMatchObject({ postsIngested: 1 });
    expect(
      database
        .prepare("SELECT value FROM settings WHERE key='ntfy_last_message_id'")
        .get(),
    ).toBeUndefined();
    expect(
      database.prepare("SELECT normalized_url FROM ingested_links").all(),
    ).toEqual([{ normalized_url: urls[1] }]);
  });

  it("releases a URL when cancellation is observed inside the persistence transaction", async () => {
    const database = createNtfyDatabase();
    settings.set("ntfy_topic", "saved-links");
    const url = "https://example.com/one";
    mockNtfyResponse([{ id: "message-1", url }]);
    fetchMetadataForUrl.mockResolvedValue(post(url));
    const controller = new AbortController();
    const originalTransaction = database.transaction.bind(database);
    vi.spyOn(database, "transaction").mockImplementation(((
      callback: () => unknown,
    ) => {
      const transaction = originalTransaction(callback as never);
      return (() => {
        controller.abort();
        return (transaction as () => unknown)();
      }) as never;
    }) as never);
    const context = {
      key: "saved_posts",
      origin: "manual",
      signal: controller.signal,
      setTotal: () => {},
      unitDone: () => {},
      progress: { total: 0, completed: 0 },
    } as SyncContext;

    await expect(pollNtfy(database, "manual", context)).resolves.toMatchObject({
      postsIngested: 0,
    });
    expect(
      database.prepare("SELECT normalized_url FROM ingested_links").all(),
    ).toEqual([]);
    expect(database.prepare("SELECT post_id FROM saved_posts").all()).toEqual(
      [],
    );
  });

  it("completes a normal run and saves every pending link", async () => {
    vi.useFakeTimers();
    const database = createNtfyDatabase();
    settings.set("ntfy_topic", "saved-links");
    const urls = ["https://example.com/one", "https://example.com/two"];
    mockNtfyResponse(
      urls.map((url, index) => ({ id: `message-${index + 1}`, url })),
    );
    fetchMetadataForUrl.mockImplementation(async (url: string) => post(url));
    const controller = new AbortController();
    const context = {
      key: "saved_posts",
      origin: "manual",
      signal: controller.signal,
      setTotal: () => {},
      unitDone: () => {},
      progress: { total: 0, completed: 0 },
    } as SyncContext;
    const poll = pollNtfy(database, "manual", context);
    await vi.runAllTimersAsync();
    await expect(poll).resolves.toMatchObject({ postsIngested: 2 });
    expect(
      database
        .prepare("SELECT post_id FROM saved_posts ORDER BY post_id")
        .all(),
    ).toEqual([{ post_id: "one" }, { post_id: "two" }]);
  });
});
