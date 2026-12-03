import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  settings: new Map<string, string>(),
  fetch: vi.fn(),
}));

vi.mock("node-cron", () => ({
  default: { schedule: vi.fn(() => ({ stop: vi.fn(), destroy: vi.fn() })) },
}));
vi.mock("electron", () => ({
  BrowserWindow: { getAllWindows: vi.fn(() => []) },
  safeStorage: {
    isEncryptionAvailable: vi.fn(() => true),
    decryptString: vi.fn(() => "api-key"),
  },
}));
vi.mock("../../../settings/store", () => ({
  getSetting: (key: string) => state.settings.get(key) ?? null,
  setSetting: (key: string, value: string) => state.settings.set(key, value),
}));
vi.mock("../../../harness-mode", () => ({ isElectronHarnessRun: () => true }));
vi.mock("../../../dev-test-data", () => ({ isDevTestDataActive: () => false }));
vi.mock("../../../security/network", () => ({ fetchBoundedText: state.fetch }));
vi.mock("../../../notifications/notification-service", () => ({
  notifyYoutubeNewVideos: vi.fn(),
  notifyYoutubeLiveStart: vi.fn(),
}));

import { syncRegistry } from "../../../sync/registry";
import { notifyYoutubeNewVideos } from "../../../notifications/notification-service";
import { triggerYouTubePollNow, YouTubeModule } from "../index";

let db: Database.Database;

function createDatabase(): Database.Database {
  const database = new Database(":memory:");
  database.exec(`
    CREATE TABLE yt_channels (
      channel_id TEXT PRIMARY KEY, name TEXT, thumbnail_url TEXT,
      enabled INTEGER, sort_order INTEGER, notify_new_videos INTEGER,
      notify_live_start INTEGER
    );
    CREATE TABLE yt_videos (
      video_id TEXT PRIMARY KEY, channel_id TEXT, title TEXT, published_at INTEGER,
      thumbnail_url TEXT, duration_sec INTEGER, media_type TEXT,
      broadcast_status TEXT, scheduled_start INTEGER, actual_start_time INTEGER,
      actual_end_time INTEGER, is_livestream INTEGER, fetched_at INTEGER
    );
    CREATE TABLE yt_sync_retry_batches (
      poll_cycle_id TEXT, batch_index INTEGER, batch_size INTEGER,
      video_ids_json TEXT, source_channel_ids_json TEXT, request_path TEXT,
      response_path TEXT, normalized_preview_path TEXT, reason TEXT,
      attempt_count INTEGER, status TEXT, last_error TEXT, next_retry_at INTEGER,
      created_at INTEGER, updated_at INTEGER
    );
  `);
  database
    .prepare(`INSERT INTO yt_channels VALUES (?, ?, ?, 1, 0, 1, 1)`)
    .run("channel-1", "Test channel", "https://example.com/avatar.png");
  return database;
}

function rss(count: number): string {
  const entries = Array.from(
    { length: count },
    (_, i) =>
      `<entry><yt:videoId>video-${i}</yt:videoId><title>Video ${i}</title><link rel="alternate" href="https://youtube.com/watch?v=video-${i}"/><published>2026-01-01T00:00:00Z</published></entry>`,
  ).join("");
  return `<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015">${entries}</feed>`;
}

function videoResponse(url: string): { response: Response; text: string } {
  const ids = new URL(url).searchParams.get("id")?.split(",") ?? [];
  const items = ids.map((id) => ({
    id,
    snippet: {
      title: `Title ${id}`,
      channelId: "channel-1",
      publishedAt: "2026-01-01T00:00:00Z",
    },
    contentDetails: { duration: "PT2M" },
  }));
  return {
    response: new Response("", { status: 200 }),
    text: JSON.stringify({ items }),
  };
}

beforeEach(() => {
  state.settings.clear();
  state.settings.set("youtube_enabled", "true");
  state.settings.set("youtube_api_key_encrypted", "encrypted");
  state.fetch.mockReset();
  vi.mocked(notifyYoutubeNewVideos).mockClear();
  db = createDatabase();
  YouTubeModule.initialize(db);
});

afterEach(() => {
  YouTubeModule.shutdown();
  db.close();
});

describe("YouTube sync cancellation", () => {
  it("keeps completed video batches and avoids retries or later notifications", async () => {
    let apiCall = 0;
    state.fetch.mockImplementation(async (url: string) => {
      if (url.includes("feeds/videos"))
        return { response: new Response(""), text: rss(120) };
      apiCall += 1;
      if (apiCall === 2) syncRegistry.cancel("youtube");
      return videoResponse(url);
    });

    const outcome = await triggerYouTubePollNow();
    expect(outcome).toMatchObject({
      status: "cancelled",
      progress: { total: 3, completed: 1 },
    });
    expect(
      db.prepare("SELECT video_id FROM yt_videos ORDER BY video_id").all(),
    ).toHaveLength(50);
    expect(
      db.prepare("SELECT * FROM yt_sync_retry_batches").all(),
    ).toHaveLength(0);
    expect(notifyYoutubeNewVideos).toHaveBeenCalledTimes(1);
    expect(vi.mocked(notifyYoutubeNewVideos).mock.calls[0][0]).toHaveLength(50);
    expect(apiCall).toBe(2);
  });

  it("returns zero progress without writes when RSS is cancelled", async () => {
    state.fetch.mockImplementation(async () => {
      syncRegistry.cancel("youtube");
      return { response: new Response(""), text: rss(1) };
    });
    const outcome = await triggerYouTubePollNow();
    expect(outcome).toMatchObject({
      status: "cancelled",
      progress: { total: 0, completed: 0 },
    });
    expect(db.prepare("SELECT * FROM yt_videos").all()).toHaveLength(0);
    expect(vi.mocked(notifyYoutubeNewVideos)).not.toHaveBeenCalled();
  });

  it("leaves a cancelled snapshot marked ok", async () => {
    state.fetch.mockImplementation(async (url: string) => {
      if (url.includes("feeds/videos"))
        return { response: new Response(""), text: rss(120) };
      syncRegistry.cancel("youtube");
      return videoResponse(url);
    });
    await triggerYouTubePollNow();
    const { getYouTubePollDebug } = await import("../index");
    expect(getYouTubePollDebug()[0]).toMatchObject({
      status: "ok",
      cancelled: true,
    });
  });

  it("rejects a manual start while stopping and accepts one after settlement", async () => {
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    state.fetch.mockImplementation(async (url: string) => {
      if (url.includes("feeds/videos"))
        return { response: new Response(""), text: rss(1) };
      syncRegistry.cancel("youtube");
      await blocked;
      return videoResponse(url);
    });
    const stopping = triggerYouTubePollNow();
    await vi.waitFor(() =>
      expect(syncRegistry.getSnapshot().runs[0]?.status).toBe("stopping"),
    );
    await expect(triggerYouTubePollNow()).rejects.toThrow(
      "previous sync is still stopping",
    );
    release();
    await stopping;

    state.fetch.mockImplementation(async (url: string) =>
      url.includes("feeds/videos")
        ? { response: new Response(""), text: rss(1) }
        : videoResponse(url),
    );
    await expect(triggerYouTubePollNow()).resolves.toMatchObject({
      status: "completed",
    });
  });

  it("counts a failed batch as processed before a late cancellation", async () => {
    let apiCall = 0;
    state.fetch.mockImplementation(async (url: string) => {
      if (url.includes("feeds/videos"))
        return { response: new Response(""), text: rss(100) };
      apiCall += 1;
      if (apiCall === 1)
        return { response: new Response("", { status: 500 }), text: "{}" };
      return videoResponse(url);
    });
    vi.mocked(notifyYoutubeNewVideos).mockImplementation(() => {
      syncRegistry.cancel("youtube");
    });

    const outcome = await triggerYouTubePollNow();
    expect(outcome).toMatchObject({
      status: "completed",
      progress: { total: 2, completed: 1 },
    });
    expect(db.prepare("SELECT video_id FROM yt_videos").all()).toHaveLength(50);
    expect(
      db.prepare("SELECT * FROM yt_sync_retry_batches").all(),
    ).toHaveLength(1);
  });
});
