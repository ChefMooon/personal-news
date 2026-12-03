import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";

const send = vi.fn();
const { isHarness } = vi.hoisted(() => ({ isHarness: vi.fn(() => true) }));
vi.mock("electron", () => ({
  BrowserWindow: { getAllWindows: () => [{ webContents: { send } }] },
}));
vi.mock("../../../harness-mode", () => ({ isElectronHarnessRun: isHarness }));
vi.mock("../../../dev-test-data", () => ({ isDevTestDataActive: () => false }));
vi.mock("../../../settings/store", () => ({
  getSetting: (): null => null,
  setSetting: vi.fn(),
}));
vi.mock("../../../features/feature-state", () => ({
  isFeatureEnabled: () => true,
}));
vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api")>()),
  fetchLeagueEventsForDateWithFallback: vi.fn(),
  fetchLeaguesForSport: vi.fn(),
  fetchTeamBadgesForLeague: vi.fn().mockResolvedValue([]),
}));

import { IPC } from "../../../../shared/ipc-types";
import { syncRegistry } from "../../../sync/registry";
import {
  fetchLeagueEventsForDateWithFallback,
  fetchLeaguesForSport,
  fetchTeamBadgesForLeague,
} from "../api";
import {
  addSportsLeague,
  refreshSportsBadges,
  refreshSportsData,
  SportsModule,
} from "..";

describe("Sports refresh cancellation", () => {
  let db: Database.Database | undefined;
  afterEach(() => {
    SportsModule.shutdown();
    isHarness.mockReturnValue(true);
    db?.close();
    db = undefined;
    vi.clearAllMocks();
  });

  it("keeps committed leagues and the dropped league cache when cancelled", async () => {
    db = new Database(":memory:");
    db.exec(`
      CREATE TABLE sports_leagues (league_id TEXT PRIMARY KEY, sport TEXT, name TEXT, country TEXT, logo_url TEXT, enabled INTEGER, sort_order INTEGER, added_at INTEGER);
      CREATE TABLE sports_teams (team_id TEXT PRIMARY KEY, league_id TEXT, sport TEXT, name TEXT, short_name TEXT, badge_url TEXT, enabled INTEGER, sort_order INTEGER, added_at INTEGER);
      CREATE TABLE sports_opponent_cache (team_id TEXT PRIMARY KEY, name TEXT, badge_url TEXT, fetched_at INTEGER);
      CREATE TABLE sports_events (event_id TEXT PRIMARY KEY, league_id TEXT, sport TEXT, home_team_id TEXT, away_team_id TEXT, home_team TEXT, away_team TEXT, home_team_normalized TEXT, away_team_normalized TEXT, home_score TEXT, away_score TEXT, event_date TEXT, event_time TEXT, status TEXT, venue TEXT, venue_city TEXT, venue_region TEXT, venue_country TEXT, fetched_date TEXT);
      CREATE TABLE sports_cache_meta (sport TEXT, fetch_date TEXT, fetched_at INTEGER, PRIMARY KEY (sport, fetch_date));
      INSERT INTO sports_leagues VALUES ('L1', 'Basketball', 'League 1', NULL, NULL, 1, 0, 0), ('L2', 'Basketball', 'League 2', NULL, NULL, 1, 1, 0), ('L3', 'Basketball', 'League 3', NULL, NULL, 1, 2, 0);
      INSERT INTO sports_cache_meta VALUES ('badge:Basketball:L1', 'badge-sync', 9999999999), ('badge:Basketball:L2', 'badge-sync', 9999999999), ('badge:Basketball:L3', 'badge-sync', 9999999999);
      INSERT INTO sports_events VALUES ('old-l2', 'L2', 'Basketball', NULL, NULL, 'Old Home', 'Old Away', 'oldhome', 'oldaway', '1', '0', '2026-11-19', NULL, 'Scheduled', NULL, NULL, NULL, NULL, '2026-11-19');
    `);
    SportsModule.initialize(db);
    let release!: (events: []) => void;
    vi.mocked(fetchLeagueEventsForDateWithFallback).mockImplementation(
      async (_date, leagueId) => {
        if (leagueId === "L1")
          return [
            {
              eventId: "new-l1",
              leagueId: "L1",
              sport: "Basketball",
              homeTeamId: null,
              awayTeamId: null,
              homeTeam: "One",
              awayTeam: "Two",
              homeTeamBadgeUrl: null,
              awayTeamBadgeUrl: null,
              homeScore: null,
              awayScore: null,
              eventDate: "2026-11-19",
              eventTime: null,
              status: "Scheduled",
              venue: null,
            },
          ];
        if (leagueId === "L2")
          return new Promise((resolve) => {
            release = resolve as (events: []) => void;
          });
        return [];
      },
    );

    const outcomePromise = refreshSportsData("Basketball", true);
    await vi.waitFor(() => expect(release).toBeDefined());
    expect(
      db
        .prepare("SELECT event_id FROM sports_events WHERE league_id = 'L1'")
        .all(),
    ).toEqual([{ event_id: "new-l1" }]);
    expect(syncRegistry.cancel("sports:Basketball")).toBe(true);
    release([]);
    const outcome = await outcomePromise;

    expect(outcome).toMatchObject({
      status: "cancelled",
      progress: { total: 3, completed: 1 },
    });
    expect(
      db
        .prepare("SELECT event_id FROM sports_events WHERE league_id = 'L2'")
        .all(),
    ).toEqual([{ event_id: "old-l2" }]);
    expect(
      db
        .prepare(
          "SELECT count(*) AS count FROM sports_cache_meta WHERE fetch_date != 'badge-sync'",
        )
        .get(),
    ).toEqual({ count: 0 });
    expect(
      send.mock.calls.filter(
        ([channel, payload]) =>
          channel === IPC.SPORTS_DATA_UPDATED &&
          (payload as { ok?: boolean }).ok,
      ),
    ).not.toHaveLength(0);
    expect(
      send.mock.calls.filter(
        ([channel]) => channel === IPC.SPORTS_FETCH_WARNING,
      ),
    ).toHaveLength(0);
  });

  it("does not run a queued forced refresh after its predecessor is cancelled", async () => {
    db = new Database(":memory:");
    db.exec(`
      CREATE TABLE sports_leagues (league_id TEXT PRIMARY KEY, sport TEXT, name TEXT, country TEXT, logo_url TEXT, enabled INTEGER, sort_order INTEGER, added_at INTEGER);
      CREATE TABLE sports_teams (team_id TEXT PRIMARY KEY, league_id TEXT, sport TEXT, name TEXT, short_name TEXT, badge_url TEXT, enabled INTEGER, sort_order INTEGER, added_at INTEGER);
      CREATE TABLE sports_opponent_cache (team_id TEXT PRIMARY KEY, name TEXT, badge_url TEXT, fetched_at INTEGER);
      CREATE TABLE sports_events (event_id TEXT PRIMARY KEY, league_id TEXT, sport TEXT, home_team_id TEXT, away_team_id TEXT, home_team TEXT, away_team TEXT, home_team_normalized TEXT, away_team_normalized TEXT, home_score TEXT, away_score TEXT, event_date TEXT, event_time TEXT, status TEXT, venue TEXT, venue_city TEXT, venue_region TEXT, venue_country TEXT, fetched_date TEXT);
      CREATE TABLE sports_cache_meta (sport TEXT, fetch_date TEXT, fetched_at INTEGER, PRIMARY KEY (sport, fetch_date));
      INSERT INTO sports_leagues VALUES ('L1', 'Basketball', 'League 1', NULL, NULL, 1, 0, 0);
      INSERT INTO sports_cache_meta VALUES ('badge:Basketball:L1', 'badge-sync', 9999999999);
    `);
    SportsModule.initialize(db);
    let eventFetchCount = 0;
    let release!: (events: []) => void;
    vi.mocked(fetchLeagueEventsForDateWithFallback).mockImplementation(() => {
      eventFetchCount++;
      return new Promise((resolve) => {
        release = resolve as (events: []) => void;
      });
    });

    const predecessor = refreshSportsData("Basketball", false);
    await vi.waitFor(() => expect(release).toBeDefined());
    const queuedForcedRefresh = refreshSportsData("Basketball", true);
    expect(syncRegistry.cancel("sports:Basketball")).toBe(true);
    release([]);

    await expect(predecessor).resolves.toMatchObject({ status: "cancelled" });
    await expect(queuedForcedRefresh).resolves.toMatchObject({
      status: "cancelled",
    });
    expect(eventFetchCount).toBe(1);
  });

  it("enables a league while a stopping sync prevents its background refresh", async () => {
    db = new Database(":memory:");
    db.exec(`
      CREATE TABLE sports_leagues (league_id TEXT PRIMARY KEY, sport TEXT, name TEXT, country TEXT, logo_url TEXT, enabled INTEGER, sort_order INTEGER, added_at INTEGER);
      INSERT INTO sports_leagues VALUES ('L1', 'Basketball', 'League 1', NULL, NULL, 0, 0, 0);
    `);
    SportsModule.initialize(db);
    let release!: () => void;
    const activeSync = syncRegistry.runSync(
      "sports:Basketball",
      "manual",
      async () => {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      },
    );
    expect(syncRegistry.cancel("sports:Basketball")).toBe(true);

    await expect(addSportsLeague("L1", "Basketball")).resolves.toMatchObject({
      leagueId: "L1",
      enabled: true,
    });
    release();
    await expect(activeSync).resolves.toMatchObject({ status: "cancelled" });
  });

  it("queues a forced manual refresh behind a scheduled non-forced refresh", async () => {
    db = new Database(":memory:");
    db.exec(`
      CREATE TABLE sports_leagues (league_id TEXT PRIMARY KEY, sport TEXT, name TEXT, country TEXT, logo_url TEXT, enabled INTEGER, sort_order INTEGER, added_at INTEGER);
      CREATE TABLE sports_teams (team_id TEXT PRIMARY KEY, league_id TEXT, sport TEXT, name TEXT, short_name TEXT, badge_url TEXT, enabled INTEGER, sort_order INTEGER, added_at INTEGER);
      CREATE TABLE sports_opponent_cache (team_id TEXT PRIMARY KEY, name TEXT, badge_url TEXT, fetched_at INTEGER);
      CREATE TABLE sports_events (event_id TEXT PRIMARY KEY, league_id TEXT, sport TEXT, home_team_id TEXT, away_team_id TEXT, home_team TEXT, away_team TEXT, home_team_normalized TEXT, away_team_normalized TEXT, home_score TEXT, away_score TEXT, event_date TEXT, event_time TEXT, status TEXT, venue TEXT, venue_city TEXT, venue_region TEXT, venue_country TEXT, fetched_date TEXT);
      CREATE TABLE sports_cache_meta (sport TEXT, fetch_date TEXT, fetched_at INTEGER, PRIMARY KEY (sport, fetch_date));
      INSERT INTO sports_leagues VALUES ('L1', 'Basketball', 'League 1', NULL, NULL, 1, 0, 0);
      INSERT INTO sports_cache_meta VALUES ('badge:Basketball:L1', 'badge-sync', 9999999999);
    `);
    let eventFetchCount = 0;
    let release!: (events: []) => void;
    vi.mocked(fetchLeagueEventsForDateWithFallback).mockImplementation(() => {
      eventFetchCount++;
      return new Promise((resolve) => {
        release = resolve as (events: []) => void;
      });
    });
    isHarness.mockReturnValue(false);
    SportsModule.initialize(db);
    await vi.waitFor(() => expect(release).toBeDefined());
    const queuedForcedRefresh = refreshSportsData("Basketball", true);
    expect(syncRegistry.cancel("sports:Basketball")).toBe(true);
    release([]);

    await expect(queuedForcedRefresh).resolves.toMatchObject({
      status: "cancelled",
    });
    expect(eventFetchCount).toBe(1);
  });

  it("leaves a cancelled badge league's metadata unchanged and emits a successful update", async () => {
    db = new Database(":memory:");
    db.exec(`
      CREATE TABLE sports_leagues (league_id TEXT PRIMARY KEY, sport TEXT, name TEXT, country TEXT, logo_url TEXT, enabled INTEGER, sort_order INTEGER, added_at INTEGER);
      CREATE TABLE sports_teams (team_id TEXT PRIMARY KEY, league_id TEXT, sport TEXT, name TEXT, short_name TEXT, badge_url TEXT, enabled INTEGER, sort_order INTEGER, added_at INTEGER);
      CREATE TABLE sports_opponent_cache (team_id TEXT PRIMARY KEY, name TEXT, badge_url TEXT, fetched_at INTEGER);
      CREATE TABLE sports_events (event_id TEXT PRIMARY KEY, league_id TEXT, sport TEXT, home_team_id TEXT, away_team_id TEXT, home_team TEXT, away_team TEXT, home_team_normalized TEXT, away_team_normalized TEXT, home_score TEXT, away_score TEXT, event_date TEXT, event_time TEXT, status TEXT, venue TEXT, venue_city TEXT, venue_region TEXT, venue_country TEXT, fetched_date TEXT);
      CREATE TABLE sports_cache_meta (sport TEXT, fetch_date TEXT, fetched_at INTEGER, PRIMARY KEY (sport, fetch_date));
      INSERT INTO sports_leagues VALUES ('L1', 'Basketball', 'League 1', NULL, NULL, 1, 0, 0);
      INSERT INTO sports_cache_meta VALUES ('badge:Basketball:L1', 'badge-sync', 123);
    `);
    SportsModule.initialize(db);
    vi.mocked(fetchLeaguesForSport).mockResolvedValue([
      {
        leagueId: "L1",
        sport: "Basketball",
        name: "League 1",
        country: null,
        logoUrl: null,
        enabled: true,
        sortOrder: 0,
      },
    ]);
    let rejectBadgeFetch!: (error: Error) => void;
    vi.mocked(fetchTeamBadgesForLeague).mockReturnValue(
      new Promise((_, reject) => {
        rejectBadgeFetch = reject;
      }),
    );

    const outcomePromise = refreshSportsBadges("Basketball", true);
    await vi.waitFor(() => expect(fetchTeamBadgesForLeague).toHaveBeenCalled());
    expect(syncRegistry.cancel("sports-badges:Basketball")).toBe(true);
    rejectBadgeFetch(new DOMException("aborted", "AbortError"));
    const outcome = await outcomePromise;

    expect(outcome).toMatchObject({
      status: "cancelled",
      progress: { total: 1, completed: 0 },
    });
    expect(
      db
        .prepare(
          "SELECT fetched_at FROM sports_cache_meta WHERE sport = 'badge:Basketball:L1'",
        )
        .get(),
    ).toEqual({ fetched_at: 123 });
    expect(
      send.mock.calls.filter(
        ([channel, payload]) =>
          channel === IPC.SPORTS_DATA_UPDATED &&
          (payload as { ok?: boolean }).ok,
      ),
    ).not.toHaveLength(0);
  });
});
