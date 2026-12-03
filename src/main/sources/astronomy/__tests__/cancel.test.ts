import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  settings: new Map<string, string>(),
  calculate: vi.fn(),
}));

vi.mock("electron", () => ({ BrowserWindow: { getAllWindows: () => [] } }));
vi.mock("../../../settings/store", () => ({
  getSetting: (key: string) => state.settings.get(key) ?? null,
  setSetting: (key: string, value: string) => state.settings.set(key, value),
}));
vi.mock("../../../dev-test-data", () => ({ isDevTestDataActive: () => false }));
vi.mock("../../../harness-mode", () => ({ isElectronHarnessRun: () => true }));
vi.mock("../calculator", () => ({
  calculateGroupsForLocation: state.calculate,
}));

import { syncRegistry } from "../../../sync/registry";
import { AstronomyModule, triggerAstronomyRefresh } from "../index";

let db: Database.Database;

function createDatabase(): Database.Database {
  const database = new Database(":memory:");
  database.exec(`
    CREATE TABLE weather_locations (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, admin1 TEXT, country TEXT,
      country_code TEXT, latitude REAL NOT NULL, longitude REAL NOT NULL,
      timezone TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE weather_cache (
      location_id TEXT PRIMARY KEY, current_json TEXT NOT NULL,
      hourly_json TEXT NOT NULL, daily_json TEXT NOT NULL,
      alerts_json TEXT NOT NULL, fetched_at INTEGER NOT NULL
    );
    CREATE TABLE astronomy_cache (
      location_id TEXT PRIMARY KEY, payload_json TEXT, status TEXT NOT NULL,
      for_timestamp INTEGER, calculated_at INTEGER
    );
  `);
  const insertLocation = database.prepare(
    "INSERT INTO weather_locations VALUES (?, ?, NULL, NULL, NULL, ?, ?, 'UTC', ?)",
  );
  for (let i = 1; i <= 3; i += 1) {
    insertLocation.run(`loc${i}`, `Location ${i}`, i, i, i);
    database
      .prepare("INSERT INTO astronomy_cache VALUES (?, ?, 'prior', 10, 20)")
      .run(`loc${i}`, `old-payload-${i}`);
  }
  return database;
}

beforeEach(() => {
  state.settings.clear();
  state.calculate.mockReset().mockReturnValue({
    moon: { status: "unavailable", data: null },
    horizon: { status: "unavailable", data: null },
    planets: { status: "unavailable", data: [] },
    events: { status: "unavailable", data: [] },
  });
  db = createDatabase();
  AstronomyModule.initialize(db);
});

afterEach(() => {
  AstronomyModule.shutdown();
  db.close();
});

describe("Astronomy refresh cancellation", () => {
  it("commits one location and leaves later cached rows byte-identical", async () => {
    state.calculate.mockImplementationOnce(() => {
      syncRegistry.cancel("astronomy");
      return {
        moon: { status: "unavailable", data: null },
        horizon: { status: "unavailable", data: null },
        planets: { status: "unavailable", data: [] },
        events: { status: "unavailable", data: [] },
      };
    });
    const before = db
      .prepare(
        "SELECT * FROM astronomy_cache WHERE location_id != 'loc1' ORDER BY location_id",
      )
      .all();

    const outcome = await triggerAstronomyRefresh();

    expect(outcome).toMatchObject({
      ok: true,
      error: null,
      refreshedCount: 1,
      cancelled: true,
      progress: { total: 3, completed: 1 },
    });
    expect(
      db
        .prepare(
          "SELECT payload_json FROM astronomy_cache WHERE location_id = 'loc1'",
        )
        .get(),
    ).not.toEqual({ payload_json: "old-payload-1" });
    expect(
      db
        .prepare(
          "SELECT * FROM astronomy_cache WHERE location_id != 'loc1' ORDER BY location_id",
        )
        .all(),
    ).toEqual(before);
    expect(state.calculate).toHaveBeenCalledTimes(1);
  });

  it("returns an error for an unexpected rejected location task", async () => {
    db.exec(
      "ALTER TABLE weather_cache RENAME COLUMN current_json TO current_old",
    );

    const outcome = await triggerAstronomyRefresh("loc1");

    expect(outcome).toMatchObject({ ok: false, refreshedCount: 0 });
    expect(outcome.error).toContain("current_json");
  });
});
