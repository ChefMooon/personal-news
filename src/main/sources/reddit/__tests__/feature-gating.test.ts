import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cronState = vi.hoisted(() => ({
  tasks: [] as Array<{
    stop: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
  }>,
}));
const integrationState = vi.hoisted(() => ({
  windows: [] as Array<{ webContents: { send: ReturnType<typeof vi.fn> } }>,
  notifySavedPostsSync: vi.fn(),
  pollNtfy: vi.fn(),
}));

vi.mock("node-cron", () => ({
  default: {
    schedule: vi.fn(() => {
      const task = { stop: vi.fn(), destroy: vi.fn() };
      cronState.tasks.push(task);
      return task;
    }),
  },
}));
vi.mock("electron", () => ({
  BrowserWindow: { getAllWindows: vi.fn(() => integrationState.windows) },
}));

const settingsMap = new Map<string, string>();
vi.mock("../../../settings/store", () => ({
  getSetting: (key: string): string | null => settingsMap.get(key) ?? null,
}));
vi.mock("../../../harness-mode", () => ({
  isElectronHarnessRun: (): boolean => false,
}));
vi.mock("../../../dev-test-data", () => ({
  isDevTestDataActive: (): boolean => true,
}));
vi.mock("../../../sources/reddit/ntfy", () => ({
  pollNtfy: integrationState.pollNtfy.mockResolvedValue({
    postsIngested: 0,
    messagesReceived: 0,
    linkOnlyCount: 0,
  }),
}));
vi.mock("../../../notifications/notification-service", () => ({
  notifySavedPostsSync: integrationState.notifySavedPostsSync,
}));

import { IPC } from "../../../../shared/ipc-types";
import {
  applyNtfyPollInterval,
  applySavedPostsEnabled,
  RedditModule,
  triggerNtfyPoll,
} from "../index";
import { syncRegistry } from "../../../sync/registry";

let db: Database.Database;

beforeEach(() => {
  settingsMap.clear();
  cronState.tasks.length = 0;
  integrationState.windows.length = 0;
  integrationState.notifySavedPostsSync.mockClear();
  integrationState.pollNtfy.mockReset();
  integrationState.pollNtfy.mockResolvedValue({
    postsIngested: 0,
    messagesReceived: 0,
    linkOnlyCount: 0,
  });
  db = new Database(":memory:");
});

afterEach(() => {
  RedditModule.shutdown();
  db.close();
});

function activeTaskCount(): number {
  return cronState.tasks.filter((task) => task.stop.mock.calls.length === 0)
    .length;
}

describe("Saved Posts feature gating", () => {
  it("does not start a scheduler or restart one on interval changes while disabled", () => {
    settingsMap.set("saved_posts_enabled", "false");
    RedditModule.initialize(db);

    expect(cronState.tasks).toHaveLength(0);

    applyNtfyPollInterval(30);
    expect(cronState.tasks).toHaveLength(0);
  });

  it("stops ntfy polling when disabled and restarts exactly one scheduler when enabled", () => {
    settingsMap.set("saved_posts_enabled", "true");
    RedditModule.initialize(db);
    expect(activeTaskCount()).toBe(1);

    settingsMap.set("saved_posts_enabled", "false");
    applySavedPostsEnabled(false);
    expect(activeTaskCount()).toBe(0);

    settingsMap.set("saved_posts_enabled", "true");
    applySavedPostsEnabled(true);
    expect(cronState.tasks).toHaveLength(2);
    expect(activeTaskCount()).toBe(1);
  });

  it("rejects manual ntfy polling while Saved Posts is disabled", async () => {
    settingsMap.set("saved_posts_enabled", "false");
    RedditModule.initialize(db);

    await expect(triggerNtfyPoll()).rejects.toThrow("Saved Posts is disabled.");
  });

  it("emits and notifies committed posts when a manual poll is cancelled", async () => {
    settingsMap.set("saved_posts_enabled", "true");
    const send = vi.fn();
    integrationState.windows.push({ webContents: { send } });
    RedditModule.initialize(db);
    integrationState.pollNtfy.mockImplementation(
      async (_database, _trigger, context) => {
        context.setTotal(2);
        context.unitDone(true);
        syncRegistry.cancel("saved_posts");
        return { postsIngested: 1, messagesReceived: 2, linkOnlyCount: 0 };
      },
    );

    await expect(triggerNtfyPoll()).resolves.toMatchObject({
      cancelled: true,
      postsIngested: 1,
    });
    expect(integrationState.notifySavedPostsSync).toHaveBeenCalledWith(1);
    expect(send).toHaveBeenCalledWith(
      IPC.REDDIT_NTFY_INGEST_COMPLETE,
      expect.objectContaining({
        postsIngested: 1,
        error: undefined,
        summary: null,
      }),
    );
  });
});
