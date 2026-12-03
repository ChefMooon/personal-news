import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getLocalDateString, isCacheFresh } from "../cache";

const fetchEvents = vi.hoisted(() => vi.fn());
const fetchLastEvents = vi.hoisted(() => vi.fn().mockResolvedValue([]));
const fetchNextEvents = vi.hoisted(() => vi.fn().mockResolvedValue([]));
const settings = vi.hoisted(() => new Map<string, string>());

vi.mock("electron", () => ({ BrowserWindow: { getAllWindows: () => [] } }));
vi.mock("../../../harness-mode", () => ({ isElectronHarnessRun: () => true }));
vi.mock("../../../dev-test-data", () => ({ isDevTestDataActive: () => false }));
vi.mock("../../../settings/store", () => ({
  getSetting: (key: string): string | null => settings.get(key) ?? null,
  setSetting: (key: string, value: string): void => {
    settings.set(key, value);
  },
}));
vi.mock("../api", () => ({
  fetchEventById: vi.fn(),
  fetchEventDetails: vi.fn(),
  fetchEspnEventDetails: vi.fn(),
  fetchTeamBadgesForLeague: vi.fn().mockResolvedValue([]),
  fetchTeamDetails: vi.fn(),
  fetchLastEventsForTeam: fetchLastEvents,
  fetchLeagueStandings: vi.fn(),
  fetchLeagueEventsForDateWithFallback: fetchEvents,
  fetchLeaguesForSport: vi.fn().mockResolvedValue([]),
  fetchNextEventsForTeam: fetchNextEvents,
  fetchTeamDetailsInLeague: vi.fn(),
  searchTeams: vi.fn().mockResolvedValue([]),
}));

import { refreshSportsData, SportsModule } from "../index";

function freshDb(leagueIds = ["L1"]): Database.Database {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE sports_leagues (league_id TEXT PRIMARY KEY, sport TEXT, name TEXT, country TEXT, logo_url TEXT, enabled INTEGER, sort_order INTEGER, added_at INTEGER);
    CREATE TABLE sports_teams (team_id TEXT PRIMARY KEY, league_id TEXT, sport TEXT, name TEXT, short_name TEXT, badge_url TEXT, enabled INTEGER, sort_order INTEGER, added_at INTEGER);
    CREATE TABLE sports_opponent_cache (team_id TEXT PRIMARY KEY, name TEXT, badge_url TEXT, fetched_at INTEGER);
    CREATE TABLE sports_events (event_id TEXT PRIMARY KEY, league_id TEXT, sport TEXT, home_team_id TEXT, away_team_id TEXT, home_team TEXT, away_team TEXT, home_team_normalized TEXT, away_team_normalized TEXT, home_score TEXT, away_score TEXT, event_date TEXT, event_time TEXT, status TEXT, venue TEXT, venue_city TEXT, venue_region TEXT, venue_country TEXT, fetched_date TEXT);
    CREATE TABLE sports_cache_meta (sport TEXT NOT NULL, fetch_date TEXT NOT NULL, fetched_at INTEGER NOT NULL, PRIMARY KEY (sport, fetch_date));
  `);
  for (const [index, id] of leagueIds.entries()) {
    db.prepare(
      "INSERT INTO sports_leagues VALUES (?, 'Basketball', ?, NULL, NULL, 1, ?, 0)",
    ).run(id, id, index);
    db.prepare(
      "INSERT INTO sports_cache_meta VALUES (?, 'badge-sync', 9999999999)",
    ).run(`badge:Basketball:${id}`);
  }
  return db;
}

let db: Database.Database;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-03T17:00:00.000Z"));
  settings.clear();
  settings.set("sports_enabled", "true");
  settings.set("sports_startup_refresh_stale_minutes", "30");
  fetchEvents.mockReset().mockResolvedValue([]);
  fetchLastEvents.mockReset().mockResolvedValue([]);
  fetchNextEvents.mockReset().mockResolvedValue([]);
  db = freshDb();
  SportsModule.initialize(db);
});
afterEach(() => {
  SportsModule.shutdown();
  db.close();
  vi.useRealTimers();
});

describe("sports startup cache freshness", () => {
  it("uses the stale threshold boundary with second-based cache timestamps", () => {
    const meta = { fetchedAt: 1_000 };
    expect(isCacheFresh(meta, 1_000_000 + 30 * 60_000 - 1, 30)).toBe(true);
    expect(isCacheFresh(meta, 1_000_000 + 30 * 60_000, 30)).toBe(false);
    expect(isCacheFresh(null, 1_000_000, 30)).toBe(false);
  });

  it("skips a fresh same-day cache and refreshes a stale one", async () => {
    const now = Math.floor(Date.now() / 1000);
    db.prepare("INSERT INTO sports_cache_meta VALUES ('Basketball', ?, ?)").run(
      getLocalDateString(),
      now,
    );
    await refreshSportsData("Basketball", false);
    expect(fetchEvents).not.toHaveBeenCalled();

    db.prepare(
      "UPDATE sports_cache_meta SET fetched_at = ? WHERE sport = 'Basketball'",
    ).run(now - 31 * 60);
    await refreshSportsData("Basketball", false);
    expect(fetchEvents).toHaveBeenCalled();
  });

  it("records partial success as an attempt and retries only after the freshness window", async () => {
    SportsModule.shutdown();
    db.close();
    db = freshDb(["L1", "L2"]);
    SportsModule.initialize(db);
    fetchEvents.mockImplementation(async (_date: string, leagueId: string) => {
      if (leagueId === "L2") throw new Error("league unavailable");
      return [];
    });
    const date = getLocalDateString();
    await refreshSportsData("Basketball", false);
    const recorded = db
      .prepare(
        "SELECT fetched_at FROM sports_cache_meta WHERE sport = 'Basketball' AND fetch_date = ?",
      )
      .get(date) as { fetched_at: number };
    expect(recorded.fetched_at).toBe(Math.floor(Date.now() / 1000));
    const callsAfterPartial = fetchEvents.mock.calls.length;
    await refreshSportsData("Basketball", false);
    expect(fetchEvents).toHaveBeenCalledTimes(callsAfterPartial);
    vi.advanceTimersByTime(30 * 60_000);
    await refreshSportsData("Basketball", false);
    expect(fetchEvents.mock.calls.length).toBeGreaterThan(callsAfterPartial);
  });

  it("marks a tracked-team-only refresh fresh so the next start skips its fetches", async () => {
    SportsModule.shutdown();
    db.close();
    db = freshDb([]);
    db.prepare(
      "INSERT INTO sports_teams VALUES ('T1', 'L1', 'Basketball', 'Team', NULL, NULL, 1, 0, 0)",
    ).run();
    SportsModule.initialize(db);

    await refreshSportsData("Basketball", false);
    const callsAfterFirstRefresh =
      fetchLastEvents.mock.calls.length + fetchNextEvents.mock.calls.length;
    expect(callsAfterFirstRefresh).toBeGreaterThan(0);
    await refreshSportsData("Basketball", false);
    expect(
      fetchLastEvents.mock.calls.length + fetchNextEvents.mock.calls.length,
    ).toBe(callsAfterFirstRefresh);
  });

  it("marks a zero-league refresh fresh so the next start skips provider fetches", async () => {
    SportsModule.shutdown();
    db.close();
    db = freshDb([]);
    SportsModule.initialize(db);

    await refreshSportsData("Basketball", false);
    await refreshSportsData("Basketball", false);
    expect(fetchEvents).not.toHaveBeenCalled();
  });

  it("leaves all-failed attempts unmarked so the next startup retries", async () => {
    fetchEvents.mockRejectedValue(new Error("offline"));
    await expect(refreshSportsData("Basketball", false)).rejects.toThrow(
      "failed for all enabled",
    );
    expect(
      db
        .prepare(
          "SELECT fetched_at FROM sports_cache_meta WHERE sport = 'Basketball'",
        )
        .get(),
    ).toBeUndefined();
    await expect(refreshSportsData("Basketball", false)).rejects.toThrow(
      "failed for all enabled",
    );
    expect(fetchEvents).toHaveBeenCalledTimes(2);
  });

  it("keeps forced refreshes, and ignores yesterday's cache on a new local date", async () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60_000);
    const yesterdayKey = getLocalDateString(yesterday);
    db.prepare("INSERT INTO sports_cache_meta VALUES ('Basketball', ?, ?)").run(
      yesterdayKey,
      Math.floor(Date.now() / 1000),
    );
    await refreshSportsData("Basketball", false);
    expect(fetchEvents).toHaveBeenCalled();
    fetchEvents.mockClear();
    db.prepare(
      "INSERT OR REPLACE INTO sports_cache_meta VALUES ('Basketball', ?, ?)",
    ).run(getLocalDateString(), Math.floor(Date.now() / 1000));
    await refreshSportsData("Basketball", true);
    expect(fetchEvents).toHaveBeenCalled();
  });
});
