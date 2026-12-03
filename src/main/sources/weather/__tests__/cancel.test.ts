import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  settings: new Map<string, string>(),
  fetch: vi.fn(),
  send: vi.fn(),
  astronomy: vi.fn(),
}));

vi.mock("electron", () => ({
  BrowserWindow: {
    getAllWindows: () => [{ webContents: { send: state.send } }],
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
  notifyWeatherAlerts: vi.fn(),
}));
vi.mock("../../astronomy/index", () => ({
  onLocationRemoved: vi.fn(),
  onLocationSaved: vi.fn(),
  onLocationChanged: vi.fn(),
  getAstronomySettings: vi.fn(() => ({ enabled: true })),
  triggerAstronomyRefresh: state.astronomy,
}));

import { IPC } from "../../../../shared/ipc-types";
import { syncRegistry } from "../../../sync/registry";
import { WeatherModule, triggerWeatherRefresh } from "../index";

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
    CREATE TABLE weather_alert_state (
      location_id TEXT PRIMARY KEY, alert_hash TEXT, last_notified_at INTEGER
    );
  `);
  const insert = database.prepare(
    "INSERT INTO weather_locations VALUES (?, ?, NULL, NULL, NULL, ?, ?, 'UTC', ?)",
  );
  for (let i = 1; i <= 3; i += 1) {
    insert.run(`loc${i}`, `Location ${i}`, i, i, i);
    database
      .prepare("INSERT INTO weather_cache VALUES (?, ?, ?, ?, ?, ?)")
      .run(
        `loc${i}`,
        `old-current-${i}`,
        `old-hourly-${i}`,
        `old-daily-${i}`,
        `old-alerts-${i}`,
        i,
      );
  }
  return database;
}

function weatherResponse(): { response: Response; text: string } {
  return {
    response: new Response("", { status: 200 }),
    text: JSON.stringify({
      current: {
        time: "2026-11-19T12:00",
        temperature_2m: 18,
        apparent_temperature: 18,
        relative_humidity_2m: 50,
        precipitation: 0,
        weather_code: 0,
        is_day: 1,
        wind_speed_10m: 2,
        wind_gusts_10m: 3,
      },
      hourly: {
        time: [],
        temperature_2m: [],
        precipitation: [],
        precipitation_probability: [],
        weather_code: [],
        wind_speed_10m: [],
        relative_humidity_2m: [],
      },
      daily: { time: [] },
    }),
  };
}

beforeEach(() => {
  state.settings.clear();
  state.settings.set("weather_enabled", "true");
  state.fetch.mockReset();
  state.send.mockClear();
  state.astronomy
    .mockReset()
    .mockResolvedValue({ ok: true, error: null, refreshedCount: 1 });
  db = createDatabase();
  WeatherModule.initialize(db);
});

afterEach(() => {
  WeatherModule.shutdown();
  db.close();
});

describe("Weather refresh cancellation", () => {
  it("keeps the first location committed and leaves later cached rows untouched", async () => {
    let forecasts = 0;
    state.fetch.mockImplementation(async (url: string) => {
      if (url.includes("/forecast?")) {
        forecasts += 1;
        if (forecasts === 2) syncRegistry.cancel("weather");
        return weatherResponse();
      }
      return {
        response: new Response("", { status: 200 }),
        text: '{"current":{"us_aqi":20}}',
      };
    });
    const before = db
      .prepare(
        "SELECT * FROM weather_cache WHERE location_id != 'loc1' ORDER BY location_id",
      )
      .all();

    const outcome = await triggerWeatherRefresh();

    expect(outcome).toMatchObject({
      status: "cancelled",
      value: 1,
      progress: { total: 3, completed: 1 },
    });
    expect(
      db
        .prepare(
          "SELECT current_json FROM weather_cache WHERE location_id = 'loc1'",
        )
        .get(),
    ).not.toEqual({ current_json: "old-current-1" });
    expect(
      db
        .prepare(
          "SELECT * FROM weather_cache WHERE location_id != 'loc1' ORDER BY location_id",
        )
        .all(),
    ).toEqual(before);
    expect(state.astronomy).toHaveBeenCalledTimes(1);
    expect(state.send).toHaveBeenCalledTimes(1);
    expect(state.send).toHaveBeenCalledWith(IPC.WEATHER_UPDATED);
  });

  it("does not swallow an air quality abort", async () => {
    state.fetch.mockImplementation(async (url: string) => {
      if (url.includes("/forecast?")) return weatherResponse();
      syncRegistry.cancel("weather");
      throw new DOMException("The operation was aborted", "AbortError");
    });

    const outcome = await triggerWeatherRefresh("loc1");

    expect(outcome).toMatchObject({
      status: "cancelled",
      progress: { total: 1, completed: 0 },
    });
    expect(
      db
        .prepare(
          "SELECT current_json FROM weather_cache WHERE location_id = 'loc1'",
        )
        .get(),
    ).toEqual({ current_json: "old-current-1" });
    expect(state.astronomy).not.toHaveBeenCalled();
    expect(state.send).not.toHaveBeenCalled();
  });

  it("propagates a non-cancellation location failure", async () => {
    state.fetch.mockRejectedValue(new Error("forecast unavailable"));

    await expect(triggerWeatherRefresh("loc1")).rejects.toThrow(
      "forecast unavailable",
    );

    expect(
      db
        .prepare(
          "SELECT current_json FROM weather_cache WHERE location_id = 'loc1'",
        )
        .get(),
    ).toEqual({ current_json: "old-current-1" });
    expect(state.send).not.toHaveBeenCalled();
  });
});
