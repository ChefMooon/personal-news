import { BrowserWindow } from "electron";
import type Database from "better-sqlite3";
import type {
  IpcMutationResult,
  SportEvent,
  SportEventDetail,
  SportLeague,
  SportStandingRow,
  SportsSettings,
  SportsDataUpdatedEvent,
  SportsDataFetchWarningEvent,
  SportSyncStatus,
  SportTeamEvents,
  TeamSearchResult,
  TrackedTeam,
} from "../../../shared/ipc-types";
import { IPC } from "../../../shared/ipc-types";
import {
  DEFAULT_SPORT,
  DEFAULT_SPORTS_POLL_INTERVAL_MINUTES,
  DEFAULT_SPORTS_STARTUP_REFRESH_STALE_MINUTES,
  SUPPORTED_SPORTS,
  normalizeSportsPollIntervalMinutes,
  normalizeSportsStartupRefreshStaleMinutes,
  isSupportedSport,
  type SupportedSport,
} from "../../../shared/sports";
import { getSetting, setSetting } from "../../settings/store";
import { isElectronHarnessRun } from "../../harness-mode";
import { isDevTestDataActive } from "../../dev-test-data";
import { isFeatureEnabled } from "../../features/feature-state";
import {
  getSportsFixtureEventDetail,
  SPORTS_FIXTURE_LEAGUES,
} from "../../dev-test-data/definitions/sports";
import type { DataSourceModule } from "../registry";
import {
  fetchEventById,
  fetchEventDetails,
  fetchEspnEventDetails,
  fetchTeamBadgesForLeague,
  fetchTeamDetails,
  fetchLastEventsForTeam,
  fetchLeagueStandings,
  fetchLeagueEventsForDateWithFallback,
  fetchLeaguesForSport,
  fetchNextEventsForTeam,
  fetchTeamDetailsInLeague,
  searchTeams as searchTeamsFromApi,
  runWithSportsSignal,
} from "./api";
import {
  getAdjacentLocalDateKeys,
  getBadgeCacheMeta,
  getCacheMeta,
  getCachedEvent,
  getLeagueById,
  getLocalDateString,
  isCacheFresh,
  getOpponentBadge,
  getSportSyncStatus,
  getTeamEvents as readTeamEvents,
  getTodayEvents as readTodayEvents,
  getTrackedTeam,
  listEnabledLeagues,
  listLeagues,
  listTrackedTeams,
  removeTrackedTeam,
  setLeagueEnabled,
  setTrackedTeamEnabled,
  setTrackedTeamOrder,
  upsertBadgeCacheMeta,
  upsertCacheMeta,
  upsertEvents,
  upsertLeague,
  upsertOpponentBadge,
  upsertTrackedTeam,
} from "./cache";
import { isLiveSportEvent } from "./status";
import {
  syncRegistry,
  type SyncContext,
  type SyncOutcome,
} from "../../sync/registry";
import type { SyncKey } from "../../../shared/sync";

const SPORTS_POLL_INTERVAL_KEY = "sports_poll_interval_minutes";
const SPORTS_STARTUP_REFRESH_STALE_MINUTES_KEY =
  "sports_startup_refresh_stale_minutes";
const LIVE_REFRESH_INTERVAL_MS = 60_000;
const BADGE_REFRESH_INTERVAL_SECONDS = 7 * 24 * 60 * 60;
const DEFAULT_ENABLED_LEAGUE_IDS: Partial<Record<SupportedSport, Set<string>>> =
  {
    Baseball: new Set(["4424"]),
    Basketball: new Set(["4387"]),
  };
const DEFAULT_ENABLED_LEAGUE_PATTERNS: Partial<
  Record<SupportedSport, RegExp[]>
> = {
  Baseball: [/major league baseball|\bmlb\b/i],
  Basketball: [/national basketball association|\bnba\b/i, /\bwnba\b/i],
  "Ice Hockey": [
    /national hockey league|\bnhl\b/i,
    /\bpwhl\b|professional women['’]s hockey league/i,
  ],
};

let dbRef: Database.Database | null = null;
const refreshPromises = new Map<
  string,
  { promise: Promise<void>; force: boolean }
>();
const queuedForcedRefreshes = new Map<string, Promise<SyncOutcome<void>>>();
const activeRefreshOutcomes = new Map<string, Promise<SyncOutcome<void>>>();
const liveRefreshPromises = new Map<string, Promise<void>>();
const badgeRefreshPromises = new Map<string, Promise<void>>();
let pollTimer: ReturnType<typeof setInterval> | null = null;
const liveRefreshTimers = new Map<string, ReturnType<typeof setTimeout>>();

function withSportsSignal<T>(
  signal: AbortSignal | undefined,
  task: () => Promise<T>,
): Promise<T> {
  if (!signal) return task();
  let run: typeof runWithSportsSignal | undefined;
  try {
    run = runWithSportsSignal;
  } catch {
    run = undefined;
  }
  return run ? run(signal, task) : task();
}

// Live refresh state tracking for exponential backoff and staleness detection
type LiveEventState = {
  lastRefresh: number; // timestamp in ms
  lastScore: { home: string | null; away: string | null };
  espnRetries: number; // consecutive ESPN fallback failures
  lastFailureTime: number | null; // timestamp of last ESPN failure
};
const liveEventState = new Map<string, LiveEventState>();
const STALENESS_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes
const ESPN_RETRY_MAX_ATTEMPTS = 4;
const ESPN_FAILURE_NOTIFICATION_THRESHOLD = 3;
const SPORTS_WITH_ESPN = new Set(["Baseball", "Basketball", "Ice Hockey"]);
type SportsRefreshTrigger = "automatic" | "manual";

function ensureDb(): Database.Database {
  if (!dbRef) {
    throw new Error("Sports module not initialized.");
  }

  return dbRef;
}

function isSportsEnabled(): boolean {
  return isFeatureEnabled("sports");
}

function getLiveRefreshIntervalMs(): number {
  if (isElectronHarnessRun()) {
    const override = Number.parseInt(
      process.env.PERSONAL_NEWS_HARNESS_SPORTS_LIVE_INTERVAL_MS ?? "",
      10,
    );
    if (Number.isFinite(override) && override >= 10 && override <= 10_000)
      return override;
  }
  return LIVE_REFRESH_INTERVAL_MS;
}

function getPollIntervalMinutes(): number {
  const raw = getSetting(SPORTS_POLL_INTERVAL_KEY);
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  if (!Number.isFinite(parsed)) {
    return DEFAULT_SPORTS_POLL_INTERVAL_MINUTES;
  }

  return normalizeSportsPollIntervalMinutes(parsed);
}

function getStartupRefreshStaleMinutes(): number {
  const raw = getSetting(SPORTS_STARTUP_REFRESH_STALE_MINUTES_KEY);
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  if (!Number.isFinite(parsed)) {
    return DEFAULT_SPORTS_STARTUP_REFRESH_STALE_MINUTES;
  }

  return normalizeSportsStartupRefreshStaleMinutes(parsed);
}

function clearLiveRefreshTimer(sport: string): void {
  const timer = liveRefreshTimers.get(sport);
  if (!timer) {
    return;
  }

  clearTimeout(timer);
  liveRefreshTimers.delete(sport);
}

function clearLiveRefreshTimers(): void {
  for (const timer of liveRefreshTimers.values()) {
    clearTimeout(timer);
  }
  liveRefreshTimers.clear();
}

function stopPollTimer(): void {
  if (pollTimer !== null) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function startPollTimer(): void {
  stopPollTimer();

  if (!dbRef || !isSportsEnabled()) {
    return;
  }

  pollTimer = setInterval(
    () => {
      if (!dbRef || !isSportsEnabled() || isDevTestDataActive(dbRef)) {
        return;
      }
      for (const sport of SUPPORTED_SPORTS) {
        void refreshSportInternal(sport, true, "automatic").catch((error) => {
          console.error(
            `[Sports] Scheduled refresh failed for ${sport}:`,
            error,
          );
        });
      }
    },
    getPollIntervalMinutes() * 60 * 1000,
  );
}

async function prefetchLeagueTeamBadges(
  db: Database.Database,
  leagueName: string,
  trigger: SportsRefreshTrigger = "manual",
): Promise<void> {
  try {
    const teams = await fetchTeamBadgesForLeague(leagueName);
    if (trigger === "automatic" && isDevTestDataActive(db)) {
      return;
    }
    for (const team of teams) {
      if (getTrackedTeam(db, team.teamId)?.badgeUrl) {
        continue;
      }
      upsertOpponentBadge(db, team.teamId, team.name, team.badgeUrl);
    }
  } catch (error) {
    console.warn(
      `[Sports] Failed to prefetch team badges for league "${leagueName}":`,
      error,
    );
  }
}

function normalizeTeamLookupKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function normalizeLeagueLookupKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function normalizeMatchKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function isSameMatch(left: SportEvent, right: SportEvent): boolean {
  const sameDate =
    left.eventDate === right.eventDate &&
    left.sport === right.sport &&
    left.leagueId === right.leagueId;
  if (!sameDate) {
    return false;
  }

  return (
    normalizeMatchKey(left.homeTeam) === normalizeMatchKey(right.homeTeam) &&
    normalizeMatchKey(left.awayTeam) === normalizeMatchKey(right.awayTeam)
  );
}

function pickBestLiveRefreshCandidate(
  current: SportEvent,
  candidates: SportEvent[],
): SportEvent | null {
  const exactById = candidates.find((item) => item.eventId === current.eventId);
  if (exactById) {
    return exactById;
  }

  const matchCandidates = candidates.filter((item) =>
    isSameMatch(current, item),
  );
  if (matchCandidates.length === 0) {
    return null;
  }

  // Prefer ESPN matchups when available because they are typically fresher for live data.
  const preferredEspn = matchCandidates.find((item) =>
    item.eventId.startsWith("espn:"),
  );
  return preferredEspn ?? matchCandidates[0];
}

async function searchTeamBadgeByName(
  teamName: string,
  sport: string,
  leagueName?: string,
): Promise<{ name: string; badgeUrl: string | null } | null> {
  const matches = await searchTeamsFromApi(teamName, sport);
  if (matches.length === 0) {
    return null;
  }

  const teamKey = normalizeTeamLookupKey(teamName);
  const leagueKey = leagueName ? normalizeLeagueLookupKey(leagueName) : null;
  const exactNameMatches = matches.filter(
    (match) => normalizeTeamLookupKey(match.name) === teamKey,
  );
  const preferred =
    (leagueKey
      ? exactNameMatches.find(
          (match) => normalizeLeagueLookupKey(match.leagueName) === leagueKey,
        )
      : null) ??
    exactNameMatches[0] ??
    (leagueKey
      ? matches.find(
          (match) => normalizeLeagueLookupKey(match.leagueName) === leagueKey,
        )
      : null) ??
    matches[0];

  return preferred
    ? { name: preferred.name, badgeUrl: preferred.badgeUrl }
    : null;
}

async function backfillEventTeamBadges(
  db: Database.Database,
  events: SportEvent[],
  sport: string,
  leagueName?: string,
  trigger: SportsRefreshTrigger = "manual",
): Promise<void> {
  const teamCandidates = new Map<string, string>();
  let leagueBadgeCatalogByName: Map<
    string,
    { name: string; badgeUrl: string | null }
  > | null = null;
  const searchedTeamNames = new Map<
    string,
    Promise<{ name: string; badgeUrl: string | null } | null>
  >();

  const getLeagueBadgeCatalogByName = async (): Promise<
    Map<string, { name: string; badgeUrl: string | null }>
  > => {
    if (leagueBadgeCatalogByName) {
      return leagueBadgeCatalogByName;
    }

    const teams = leagueName ? await fetchTeamBadgesForLeague(leagueName) : [];
    leagueBadgeCatalogByName = new Map(
      teams.map(
        (team) =>
          [
            normalizeTeamLookupKey(team.name),
            { name: team.name, badgeUrl: team.badgeUrl },
          ] as const,
      ),
    );
    return leagueBadgeCatalogByName;
  };

  for (const event of events) {
    if (event.homeTeamId) {
      teamCandidates.set(event.homeTeamId, event.homeTeam);
    }
    if (event.awayTeamId) {
      teamCandidates.set(event.awayTeamId, event.awayTeam);
    }
  }

  for (const [teamId, fallbackName] of teamCandidates) {
    if (trigger === "automatic" && isDevTestDataActive(db)) {
      return;
    }
    const trackedTeam = getTrackedTeam(db, teamId);
    const opponentBadge = getOpponentBadge(db, teamId);
    if (trackedTeam?.badgeUrl || opponentBadge) {
      continue;
    }

    const details = leagueName
      ? await fetchTeamDetailsInLeague(teamId, leagueName, sport)
      : await fetchTeamDetails(teamId, sport);

    const fallbackMatch =
      !details?.badgeUrl && leagueName
        ? (await getLeagueBadgeCatalogByName()).get(
            normalizeTeamLookupKey(fallbackName),
          )
        : null;
    let searchMatch: { name: string; badgeUrl: string | null } | null = null;
    if (!details?.badgeUrl && !fallbackMatch?.badgeUrl) {
      const searchKey = `${sport}:${leagueName ?? ""}:${normalizeTeamLookupKey(fallbackName)}`;
      const pending =
        searchedTeamNames.get(searchKey) ??
        searchTeamBadgeByName(fallbackName, sport, leagueName);
      searchedTeamNames.set(searchKey, pending);
      searchMatch = await pending;
    }

    const badgeUrl =
      details?.badgeUrl ??
      fallbackMatch?.badgeUrl ??
      searchMatch?.badgeUrl ??
      null;
    if (trigger === "automatic" && isDevTestDataActive(db)) {
      return;
    }
    const resolvedName =
      details?.name ?? fallbackMatch?.name ?? searchMatch?.name ?? fallbackName;

    if (!badgeUrl) {
      continue;
    }

    upsertOpponentBadge(db, teamId, resolvedName, badgeUrl);

    if (trackedTeam && !trackedTeam.badgeUrl) {
      upsertTrackedTeam(db, {
        teamId: trackedTeam.teamId,
        leagueId: trackedTeam.leagueId,
        sport: trackedTeam.sport,
        name: trackedTeam.name,
        shortName: trackedTeam.shortName,
        badgeUrl,
      });
    }
  }
}

function isBadgeRefreshStale(
  fetchedAt: number | null | undefined,
  nowSeconds: number,
): boolean {
  return (
    fetchedAt == null ||
    nowSeconds - fetchedAt >= BADGE_REFRESH_INTERVAL_SECONDS
  );
}

async function syncLeagueCatalog(
  sport: string,
  forceRefresh = false,
  trigger: SportsRefreshTrigger = "manual",
): Promise<SportLeague[]> {
  const db = ensureDb();
  const existing = listLeagues(db, sport);
  if (existing.length > 0 && !forceRefresh) {
    return existing;
  }

  const leagues = await fetchLeaguesForSport(sport, forceRefresh);
  if (trigger === "automatic" && isDevTestDataActive(db)) {
    return listLeagues(db, sport);
  }
  db.transaction(() => {
    for (const league of leagues) {
      upsertLeague(db, {
        leagueId: league.leagueId,
        sport: league.sport,
        name: league.name,
        country: league.country,
        logoUrl: league.logoUrl,
        enabled: defaultLeagueEnabled(sport, league),
      });
    }
  })();

  return listLeagues(db, sport);
}

async function refreshEnabledLeagueBadges(
  sport: string,
  force: boolean,
  trigger: SportsRefreshTrigger = "manual",
  context?: SyncContext,
): Promise<void> {
  const db = ensureDb();
  const nowSeconds = Math.floor(Date.now() / 1000);
  const existingEnabledLeagues = listEnabledLeagues(db, sport);

  if (existingEnabledLeagues.length === 0) {
    if (force) {
      await syncLeagueCatalog(sport, true, trigger);
    }
    return;
  }

  const shouldRefreshAny =
    force ||
    existingEnabledLeagues.some((league) => {
      const meta = getBadgeCacheMeta(db, league.sport, league.leagueId);
      return isBadgeRefreshStale(meta?.fetchedAt, nowSeconds);
    });

  if (!shouldRefreshAny) {
    return;
  }

  await syncLeagueCatalog(sport, true, trigger);
  const enabledLeagues = listEnabledLeagues(db, sport);
  const today = getLocalDateString();
  context?.setTotal(enabledLeagues.length);
  for (const league of enabledLeagues) {
    if (context?.signal.aborted) return;
    if (trigger === "automatic" && isDevTestDataActive(db)) {
      return;
    }
    const meta = getBadgeCacheMeta(db, league.sport, league.leagueId);
    if (!force && !isBadgeRefreshStale(meta?.fetchedAt, nowSeconds)) {
      continue;
    }

    try {
      await prefetchLeagueTeamBadges(db, league.name, trigger);
      const cachedLeagueEvents = readTodayEvents(
        db,
        league.sport,
        today,
      ).filter((event) => event.leagueId === league.leagueId);
      if (cachedLeagueEvents.length > 0) {
        await backfillEventTeamBadges(
          db,
          cachedLeagueEvents,
          league.sport,
          league.name,
        );
      }
      if (context?.signal.aborted) return;
      if (trigger === "automatic" && isDevTestDataActive(db)) {
        return;
      }
      upsertBadgeCacheMeta(db, league.sport, league.leagueId, nowSeconds);
      context?.unitDone();
    } catch (error) {
      if (context?.signal.aborted) return;
      context?.unitDone(false);
      throw error;
    }
  }
}

async function refreshSportsBadgesWork(
  sport: string,
  force: boolean,
  trigger: SportsRefreshTrigger = "manual",
  context?: SyncContext,
): Promise<void> {
  const promiseKey = `${trigger}:${sport}`;
  const existing = badgeRefreshPromises.get(promiseKey);
  if (existing) {
    return existing;
  }

  const task = withSportsSignal(context?.signal, () =>
    refreshEnabledLeagueBadges(sport, force, trigger, context),
  )
    .then(() => {
      emitSportsUpdated({ sport, ok: true, error: null });
    })
    .catch((error) => {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to refresh sports badges.";
      if (!context?.signal.aborted)
        emitSportsUpdated({ sport, ok: false, error: message });
      throw error;
    })
    .finally(() => {
      badgeRefreshPromises.delete(promiseKey);
    });

  badgeRefreshPromises.set(promiseKey, task);
  return task;
}

function refreshSportsBadgesInternal(
  sport: string,
  force: boolean,
  trigger: SportsRefreshTrigger = "manual",
): Promise<SyncOutcome<void>> {
  if (!isSupportedSport(sport)) {
    return refreshSportsBadgesWork(sport, force, trigger).then(() => ({
      status: "completed",
      value: undefined,
      progress: { total: 0, completed: 0 },
    }));
  }
  if (trigger === "automatic" && dbRef && isDevTestDataActive(dbRef)) {
    return Promise.resolve({
      status: "completed",
      value: undefined,
      progress: { total: 0, completed: 0 },
    });
  }
  return syncRegistry.runSync(
    `sports-badges:${sport}` as SyncKey,
    trigger === "automatic" ? "scheduled" : "manual",
    (context) => refreshSportsBadgesWork(sport, force, trigger, context),
  );
}

async function ensureLeagueCatalogLoaded(
  sport: string,
): Promise<SportLeague[]> {
  return syncLeagueCatalog(sport);
}

function isEventDataStale(event: SportEvent): boolean {
  const state = liveEventState.get(event.eventId);
  if (!state) {
    return false;
  }

  // Event is stale if scores haven't changed and enough time has passed
  const scoresUnchanged =
    state.lastScore.home === event.homeScore &&
    state.lastScore.away === event.awayScore;
  const timeSinceLastRefresh = Date.now() - state.lastRefresh;

  return scoresUnchanged && timeSinceLastRefresh > STALENESS_THRESHOLD_MS;
}

function shouldRetryEspnFallback(eventId: string): boolean {
  const state = liveEventState.get(eventId);
  if (!state || state.lastFailureTime === null) {
    return true;
  }

  if (state.espnRetries >= ESPN_RETRY_MAX_ATTEMPTS) {
    return false;
  }

  // Exponential backoff: 1s, 2s, 4s, 8s
  const backoffMs = Math.pow(2, state.espnRetries) * 1000;
  const timeSinceLastFailure = Date.now() - state.lastFailureTime;
  return timeSinceLastFailure >= backoffMs;
}

function updateLiveEventState(event: SportEvent): void {
  const state = liveEventState.get(event.eventId) ?? {
    lastRefresh: Date.now(),
    lastScore: { home: event.homeScore, away: event.awayScore },
    espnRetries: 0,
    lastFailureTime: null,
  };

  // Reset retry counter if scores changed
  if (
    state.lastScore.home !== event.homeScore ||
    state.lastScore.away !== event.awayScore
  ) {
    state.espnRetries = 0;
    state.lastFailureTime = null;
  }

  state.lastRefresh = Date.now();
  state.lastScore = { home: event.homeScore, away: event.awayScore };
  liveEventState.set(event.eventId, state);
}

function recordEspnFallbackFailure(eventId: string, sport: string): void {
  const state = liveEventState.get(eventId);
  if (!state) {
    return;
  }

  state.espnRetries++;
  state.lastFailureTime = Date.now();
  liveEventState.set(eventId, state);
  if (state.espnRetries === ESPN_FAILURE_NOTIFICATION_THRESHOLD) {
    emitSportsFetchWarning({
      sport,
      message:
        "Live sports data is temporarily unavailable; showing cached scores.",
      severity: "warning",
      timestamp: Date.now(),
    });
  }
}

function emitSportsUpdated(payload: SportsDataUpdatedEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(IPC.SPORTS_DATA_UPDATED, payload);
  }
}

function emitSportsFetchWarning(payload: SportsDataFetchWarningEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(IPC.SPORTS_FETCH_WARNING, payload);
  }
}

function defaultLeagueEnabled(sport: string, league: SportLeague): boolean {
  if (DEFAULT_ENABLED_LEAGUE_IDS[sport]?.has(league.leagueId)) {
    return true;
  }

  return (
    DEFAULT_ENABLED_LEAGUE_PATTERNS[sport]?.some((pattern) =>
      pattern.test(league.name),
    ) ?? false
  );
}

async function refreshTrackedTeam(
  team: TrackedTeam,
  fetchedDate: string,
  trigger: SportsRefreshTrigger = "manual",
): Promise<void> {
  const db = ensureDb();
  if (trigger === "automatic" && isDevTestDataActive(db)) {
    return;
  }
  const [lastResult, nextResult] = await Promise.allSettled([
    fetchLastEventsForTeam(team.teamId),
    fetchNextEventsForTeam(team.teamId),
  ]);
  const events = [
    ...(lastResult.status === "fulfilled" ? lastResult.value : []),
    ...(nextResult.status === "fulfilled" ? nextResult.value : []),
  ];

  if (lastResult.status === "rejected" || nextResult.status === "rejected") {
    const errors = [lastResult, nextResult]
      .filter(
        (result): result is PromiseRejectedResult =>
          result.status === "rejected",
      )
      .map((result) =>
        result.reason instanceof Error
          ? result.reason.message
          : String(result.reason),
      );
    console.warn(
      `[Sports] Team refresh incomplete for ${team.name}; retaining cached data:`,
      errors.join("; "),
    );
    emitSportsFetchWarning({
      sport: team.sport,
      message: `Some data for ${team.name} is temporarily unavailable; using cached data`,
      severity: "warning",
      timestamp: Date.now(),
    });
  }

  if (events.length === 0) {
    return;
  }

  if (trigger === "automatic" && isDevTestDataActive(db)) {
    return;
  }
  const leagueName = getLeagueById(db, team.leagueId)?.name;
  await backfillEventTeamBadges(db, events, team.sport, leagueName, trigger);
  if (trigger === "automatic" && isDevTestDataActive(db)) {
    return;
  }
  upsertEvents(db, events, fetchedDate, () => {
    return trigger !== "automatic" || !isDevTestDataActive(db);
  });
}

function scheduleLiveRefreshIfNeeded(sport: string): void {
  if (!isSportsEnabled()) {
    clearLiveRefreshTimer(sport);
    return;
  }
  const db = ensureDb();
  if (isDevTestDataActive(db)) {
    clearLiveRefreshTimer(sport);
    return;
  }
  const today = getLocalDateString();
  const todayEvents = readTodayEvents(db, sport, today);
  const liveEvents = todayEvents.filter((event) => isLiveSportEvent(event));

  if (liveEvents.length === 0) {
    clearLiveRefreshTimer(sport);
    return;
  }

  if (liveRefreshTimers.has(sport)) {
    return;
  }

  const timer = setTimeout(() => {
    if (!isSportsEnabled()) return;
    liveRefreshTimers.delete(sport);
    if (!isDevTestDataActive(db)) {
      void runLiveRefresh(sport, "automatic")
        .catch((error) => {
          console.warn(
            `[Sports] Live refresh failed for ${sport}; retaining cached scores:`,
            error,
          );
          emitSportsFetchWarning({
            sport,
            message:
              "Live sports data is temporarily unavailable; showing cached scores.",
            severity: "warning",
            timestamp: Date.now(),
          });
        })
        .finally(() => {
          if (dbRef && !isDevTestDataActive(db))
            scheduleLiveRefreshIfNeeded(sport);
        });
    }
  }, getLiveRefreshIntervalMs());

  liveRefreshTimers.set(sport, timer);
}

async function runLiveRefresh(
  sport: string,
  trigger: SportsRefreshTrigger,
): Promise<void> {
  const fullRefresh = refreshPromises.get(sport)?.promise;
  if (fullRefresh) {
    await fullRefresh.catch(() => undefined);
    return;
  }
  const existing = liveRefreshPromises.get(sport);
  if (existing) return existing;
  const task = doLiveRefresh(sport, trigger).finally(() => {
    liveRefreshPromises.delete(sport);
  });
  liveRefreshPromises.set(sport, task);
  return task;
}

async function doLiveRefresh(
  sport: string,
  trigger: SportsRefreshTrigger,
): Promise<void> {
  const db = ensureDb();
  if (trigger === "automatic" && isDevTestDataActive(db)) {
    return;
  }
  const fetchDate = getLocalDateString();
  const liveEvents = readTodayEvents(db, sport, fetchDate).filter((event) =>
    isLiveSportEvent(event),
  );
  const refreshedEvents: SportEvent[] = [];
  const leagueNamesById = new Map(
    listEnabledLeagues(db, sport).map(
      (league) => [league.leagueId, league.name] as const,
    ),
  );

  const fallbackGroups = new Map<
    string,
    { date: string; leagueId: string; name: string; events: SportEvent[] }
  >();
  for (const event of liveEvents) {
    const isEspnBackedEvent = event.eventId.startsWith("espn:");
    let refreshedEvent: SportEvent | null = null;
    if (!isEspnBackedEvent) {
      try {
        refreshedEvent = await fetchEventById(event.eventId);
      } catch (error) {
        console.warn(
          `[Sports] Event refresh failed for ${event.eventId}:`,
          error,
        );
      }
    }
    const shouldAttemptFallback =
      SPORTS_WITH_ESPN.has(sport) &&
      shouldRetryEspnFallback(event.eventId) &&
      (refreshedEvent == null ||
        isEspnBackedEvent ||
        isEventDataStale(refreshedEvent));

    if (shouldAttemptFallback) {
      const key = `${event.leagueId}:${event.eventDate}`;
      const group = fallbackGroups.get(key) ?? {
        date: event.eventDate,
        leagueId: event.leagueId,
        name: leagueNamesById.get(event.leagueId) ?? "",
        events: [],
      };
      group.events.push(refreshedEvent ?? event);
      fallbackGroups.set(key, group);
    }
    if (refreshedEvent) {
      refreshedEvents.push(refreshedEvent);
    }
  }

  for (const group of fallbackGroups.values()) {
    try {
      const mergedEvents = await fetchLeagueEventsForDateWithFallback(
        group.date,
        group.leagueId,
        sport,
        group.name,
        { forceMergeEspn: true },
      );
      for (const event of group.events) {
        const match = pickBestLiveRefreshCandidate(event, mergedEvents);
        if (match) {
          const prior = refreshedEvents.findIndex(
            (item) =>
              item.eventId === event.eventId || isSameMatch(item, event),
          );
          if (prior >= 0) refreshedEvents.splice(prior, 1);
          refreshedEvents.push(match);
        } else if (
          event.eventId.startsWith("espn:") ||
          !refreshedEvents.some((item) => item.eventId === event.eventId)
        ) {
          recordEspnFallbackFailure(event.eventId, sport);
        }
      }
    } catch (error) {
      console.warn("[Sports] Batched live fallback failed:", error);
      for (const event of group.events)
        recordEspnFallbackFailure(event.eventId, sport);
    }
  }

  if (refreshedEvents.length > 0) {
    if (trigger === "automatic" && isDevTestDataActive(db)) {
      return;
    }
    const eventsByLeague = new Map<string, SportEvent[]>();
    for (const item of refreshedEvents) {
      const existing = eventsByLeague.get(item.leagueId);
      if (existing) {
        existing.push(item);
      } else {
        eventsByLeague.set(item.leagueId, [item]);
      }
    }
    for (const [leagueId, leagueEvents] of eventsByLeague) {
      try {
        await backfillEventTeamBadges(
          db,
          leagueEvents,
          sport,
          leagueNamesById.get(leagueId),
          trigger,
        );
      } catch (error) {
        console.warn(
          `[Sports] Badge enrichment failed for league ${leagueId}; retaining live scores:`,
          error,
        );
      }
    }
    if (trigger === "automatic" && isDevTestDataActive(db)) {
      return;
    }
    upsertEvents(db, refreshedEvents, fetchDate, () => {
      return trigger !== "automatic" || !isDevTestDataActive(db);
    });
    for (const event of refreshedEvents) {
      updateLiveEventState(event);
    }
  }

  if (trigger === "automatic" && isDevTestDataActive(db)) {
    return;
  }
  if (refreshedEvents.length > 0 || liveEvents.length === 0)
    upsertCacheMeta(db, sport, fetchDate, Math.floor(Date.now() / 1000));
  emitSportsUpdated({ sport, ok: true, error: null });
  scheduleLiveRefreshIfNeeded(sport);
}

async function doRefreshSport(
  sport: string,
  force: boolean,
  trigger: SportsRefreshTrigger,
  context?: SyncContext,
): Promise<void> {
  const db = ensureDb();
  if (trigger === "automatic" && isDevTestDataActive(db)) {
    return;
  }
  const fetchDate = getLocalDateString();

  if (
    !force &&
    isCacheFresh(
      getCacheMeta(db, sport, fetchDate),
      Date.now(),
      getStartupRefreshStaleMinutes(),
    )
  ) {
    return;
  }

  await syncLeagueCatalog(sport, false, trigger);
  if (context?.signal.aborted) return;
  if (trigger === "automatic" && isDevTestDataActive(db)) {
    return;
  }
  await refreshEnabledLeagueBadges(sport, false, trigger);
  if (context?.signal.aborted) return;

  const enabledLeagues = listEnabledLeagues(db, sport);
  const trackedTeams = listTrackedTeams(db, sport);
  context?.setTotal(enabledLeagues.length + trackedTeams.length);
  const fetchDates = getAdjacentLocalDateKeys(fetchDate);
  let successfulLeagues = 0;
  const failedLeagues: string[] = [];
  for (const league of enabledLeagues) {
    if (context?.signal.aborted) return;
    if (trigger === "automatic" && isDevTestDataActive(db)) {
      return;
    }
    try {
      const eventsById = new Map<string, SportEvent>();
      for (const eventDate of fetchDates) {
        const eventsForDate = await fetchLeagueEventsForDateWithFallback(
          eventDate,
          league.leagueId,
          league.sport,
          league.name,
        );
        if (context?.signal.aborted) return;
        for (const event of eventsForDate) eventsById.set(event.eventId, event);
      }

      // Retain both providers' rows for team identity inference. Cache readers
      // deduplicate matchups before returning events to the renderer.
      const events = Array.from(eventsById.values());
      try {
        await backfillEventTeamBadges(db, events, sport, league.name, trigger);
      } catch (error) {
        console.warn(
          `[Sports] Badge enrichment failed for ${league.name}; retaining event scores:`,
          error,
        );
      }
      if (trigger === "automatic" && isDevTestDataActive(db)) return;
      upsertEvents(
        db,
        events,
        fetchDate,
        () => trigger !== "automatic" || !isDevTestDataActive(db),
      );
      successfulLeagues += 1;
      context?.unitDone();
    } catch (error) {
      if (context?.signal.aborted) return;
      failedLeagues.push(league.name);
      context?.unitDone(false);
      console.warn(
        `[Sports] League refresh failed for ${league.name}; retaining cached events:`,
        error,
      );
    }
  }

  if (
    !context?.signal.aborted &&
    enabledLeagues.length > 0 &&
    successfulLeagues === 0
  ) {
    throw new Error(
      `Sports refresh failed for all enabled ${sport} leagues: ${failedLeagues.join(", ")}`,
    );
  }
  if (!context?.signal.aborted && failedLeagues.length > 0) {
    emitSportsFetchWarning({
      sport,
      message: `Some ${sport} league data could not be refreshed (${failedLeagues.join(", ")}); cached results were kept.`,
      severity: "warning",
      timestamp: Date.now(),
    });
  }

  for (const team of trackedTeams) {
    if (context?.signal.aborted) return;
    if (trigger === "automatic" && isDevTestDataActive(db)) {
      return;
    }
    try {
      await refreshTrackedTeam(team, fetchDate, trigger);
      if (context?.signal.aborted) return;
      context?.unitDone();
    } catch (error) {
      if (context?.signal.aborted) return;
      context?.unitDone(false);
      throw error;
    }
  }

  if (trigger === "automatic" && isDevTestDataActive(db)) {
    return;
  }
  if (context?.signal.aborted) return;
  if (enabledLeagues.length === 0 || successfulLeagues > 0) {
    // Record the attempt after any useful league succeeds so startup retries
    // do not repeatedly hammer a failing provider during the stale window.
    upsertCacheMeta(db, sport, fetchDate, Math.floor(Date.now() / 1000));
  }
  scheduleLiveRefreshIfNeeded(sport);
}

async function refreshSportWork(
  sport: string,
  force: boolean,
  trigger: SportsRefreshTrigger = "manual",
  context?: SyncContext,
): Promise<void> {
  if (trigger === "automatic" && dbRef && isDevTestDataActive(dbRef)) {
    return;
  }
  const promiseKey = sport;

  const liveTask = liveRefreshPromises.get(sport);
  const task = withSportsSignal(context?.signal, async () => {
    if (liveTask) await liveTask;
    await doRefreshSport(sport, force, trigger, context);
  })
    .then(() => {
      emitSportsUpdated({ sport, ok: true, error: null });
    })
    .catch((error) => {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to refresh sports data.";
      if (!context?.signal.aborted)
        emitSportsUpdated({ sport, ok: false, error: message });
      throw error;
    })
    .finally(() => {
      refreshPromises.delete(promiseKey);
    });

  refreshPromises.set(promiseKey, { promise: task, force });
  return task;
}

function refreshSportInternal(
  sport: string,
  force: boolean,
  trigger: SportsRefreshTrigger = "manual",
): Promise<SyncOutcome<void>> {
  if (trigger === "automatic" && dbRef && isDevTestDataActive(dbRef)) {
    return Promise.resolve({
      status: "completed",
      value: undefined,
      progress: { total: 0, completed: 0 },
    });
  }
  if (!isSupportedSport(sport)) {
    return refreshSportWork(sport, force, trigger).then(() => ({
      status: "completed",
      value: undefined,
      progress: { total: 0, completed: 0 },
    }));
  }
  const existing = refreshPromises.get(sport);
  const key = `sports:${sport}` as SyncKey;
  const activeRun = syncRegistry
    .getSnapshot()
    .runs.find((run) => run.key === key);
  if (trigger === "manual" && activeRun?.status === "stopping") {
    return syncRegistry.runSync(key, "manual", async () => undefined);
  }
  if (
    trigger === "manual" &&
    activeRun?.status === "running" &&
    existing &&
    force &&
    !existing.force
  ) {
    const queued = queuedForcedRefreshes.get(sport);
    if (queued) return queued;
    const predecessor = activeRefreshOutcomes.get(sport);
    const forcedTask = (
      predecessor ??
      existing.promise.then(
        () =>
          ({
            status: "completed",
            value: undefined,
            progress: { total: 0, completed: 0 },
          }) as SyncOutcome<void>,
      )
    )
      .catch(() => null)
      .then((outcome) =>
        outcome?.status === "cancelled"
          ? outcome
          : refreshSportInternal(sport, true, trigger),
      )
      .finally(() => queuedForcedRefreshes.delete(sport));
    queuedForcedRefreshes.set(sport, forcedTask);
    return forcedTask;
  }
  const outcomePromise = syncRegistry.runSync(
    key,
    trigger === "automatic" ? "scheduled" : "manual",
    (context) => refreshSportWork(sport, force, trigger, context),
  );
  activeRefreshOutcomes.set(sport, outcomePromise);
  const clearOutcome = () => {
    if (activeRefreshOutcomes.get(sport) === outcomePromise)
      activeRefreshOutcomes.delete(sport);
  };
  void outcomePromise.then(clearOutcome, clearOutcome);
  return outcomePromise;
}

export function getSportsTodayEvents(sport: string): SportEvent[] {
  const db = ensureDb();
  return readTodayEvents(db, sport, getLocalDateString());
}

export function getSportsTeamEvents(teamId: string): SportTeamEvents {
  const db = ensureDb();
  return readTeamEvents(db, teamId, getLocalDateString());
}

export function getSportsTrackedTeams(): TrackedTeam[] {
  return listTrackedTeams(ensureDb());
}

export async function getSportsStandings(
  leagueId: string,
  season: string,
  sport: string,
  leagueName?: string,
): Promise<SportStandingRow[]> {
  if (leagueId.startsWith("pn_dev_fixture_") && isDevTestDataActive(ensureDb()))
    return [];
  return fetchLeagueStandings(leagueId, season, sport, leagueName);
}

export async function getSportsEventDetails(
  eventId: string,
): Promise<SportEventDetail | null> {
  if (
    eventId.startsWith("pn_dev_fixture_") &&
    isDevTestDataActive(ensureDb())
  ) {
    const event = getCachedEvent(ensureDb(), eventId);
    return event ? { ...event, ...getSportsFixtureEventDetail(event) } : null;
  }
  if (eventId.startsWith("espn:")) {
    const event = getCachedEvent(ensureDb(), eventId);
    return event
      ? fetchEspnEventDetails(
          event,
          getLeagueById(ensureDb(), event.leagueId)?.name,
        )
      : null;
  }
  return fetchEventDetails(eventId);
}

export function getSportsSettings(): SportsSettings {
  return {
    pollIntervalMinutes: getPollIntervalMinutes(),
    startupRefreshStaleMinutes: getStartupRefreshStaleMinutes(),
  };
}

export function updateSportsSettings(
  settings: Partial<SportsSettings>,
): SportsSettings {
  if (settings.pollIntervalMinutes !== undefined) {
    const clamped = normalizeSportsPollIntervalMinutes(
      settings.pollIntervalMinutes,
    );
    setSetting(SPORTS_POLL_INTERVAL_KEY, String(clamped));
  }

  if (settings.startupRefreshStaleMinutes !== undefined) {
    const clamped = normalizeSportsStartupRefreshStaleMinutes(
      settings.startupRefreshStaleMinutes,
    );
    setSetting(SPORTS_STARTUP_REFRESH_STALE_MINUTES_KEY, String(clamped));
  }

  if (isSportsEnabled()) {
    startPollTimer();
  }

  return getSportsSettings();
}

export async function addSportsTeam(
  teamId: string,
  leagueId: string,
  sport: string,
  fallback?: {
    teamName?: string;
    leagueName?: string;
    badgeUrl?: string | null;
  },
): Promise<TrackedTeam> {
  const db = ensureDb();
  const fixtureLeague = isDevTestDataActive(db)
    ? SPORTS_FIXTURE_LEAGUES.find(
        (item) => item.leagueId === leagueId && item.sport === sport,
      )
    : undefined;
  const fixtureTeam =
    fixtureLeague &&
    [fixtureLeague.home, fixtureLeague.away].find(
      (item) => item.teamId === teamId,
    );
  if (fixtureTeam) {
    const team = upsertTrackedTeam(db, {
      ...fixtureTeam,
      leagueId,
      sport,
      badgeUrl: null,
    });
    emitSportsUpdated({ sport, ok: true, error: null });
    return team;
  }
  const leagues = await ensureLeagueCatalogLoaded(sport);
  const league = leagues.find((item) => item.leagueId === leagueId);
  const details = league
    ? await fetchTeamDetailsInLeague(teamId, league.name, sport)
    : await fetchTeamDetails(teamId, sport);

  if (!details && fallback?.teamName) {
    if (!league && fallback.leagueName) {
      upsertLeague(db, {
        leagueId,
        sport,
        name: fallback.leagueName,
        country: null,
        logoUrl: null,
        enabled: defaultLeagueEnabled(sport, {
          leagueId,
          sport,
          name: fallback.leagueName,
          country: null,
          logoUrl: null,
          enabled: false,
          sortOrder: 0,
        }),
      });
    }

    const team = upsertTrackedTeam(db, {
      teamId,
      leagueId,
      sport,
      name: fallback.teamName,
      shortName: null,
      badgeUrl: fallback.badgeUrl ?? null,
    });

    void refreshTrackedTeam(team, getLocalDateString())
      .then(() => {
        scheduleLiveRefreshIfNeeded(team.sport);
        emitSportsUpdated({ sport, ok: true, error: null });
      })
      .catch((error) => {
        emitSportsUpdated({
          sport,
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : "Failed to fetch team sports data.",
        });
      });

    return team;
  }

  if (!details) {
    throw new Error("Unable to find that team in the selected league.");
  }

  const team = upsertTrackedTeam(db, details);
  void refreshTrackedTeam(team, getLocalDateString())
    .then(() => {
      scheduleLiveRefreshIfNeeded(team.sport);
      emitSportsUpdated({ sport, ok: true, error: null });
    })
    .catch((error) => {
      emitSportsUpdated({
        sport,
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to fetch team sports data.",
      });
    });

  return team;
}

export function removeSportsTeam(teamId: string): IpcMutationResult {
  const team = getTrackedTeam(ensureDb(), teamId);
  const removed = removeTrackedTeam(ensureDb(), teamId);
  if (!removed) {
    return { ok: false, error: "Tracked team not found." };
  }

  emitSportsUpdated({
    sport: team?.sport ?? DEFAULT_SPORT,
    ok: true,
    error: null,
  });
  return { ok: true, error: null };
}

export function setSportsTeamEnabled(
  teamId: string,
  enabled: boolean,
): IpcMutationResult {
  const team = getTrackedTeam(ensureDb(), teamId);
  const updated = setTrackedTeamEnabled(ensureDb(), teamId, enabled);
  if (!updated) {
    return { ok: false, error: "Tracked team not found." };
  }

  emitSportsUpdated({
    sport: team?.sport ?? DEFAULT_SPORT,
    ok: true,
    error: null,
  });
  return { ok: true, error: null };
}

export function setSportsTeamOrder(orderedIds: string[]): IpcMutationResult {
  setTrackedTeamOrder(ensureDb(), orderedIds);
  const updatedSport = orderedIds[0]
    ? (getTrackedTeam(ensureDb(), orderedIds[0])?.sport ?? DEFAULT_SPORT)
    : DEFAULT_SPORT;
  emitSportsUpdated({ sport: updatedSport, ok: true, error: null });
  return { ok: true, error: null };
}

export async function getSportsLeagues(sport: string): Promise<SportLeague[]> {
  const db = ensureDb();
  if (isDevTestDataActive(db)) {
    return listLeagues(db, sport);
  }
  return ensureLeagueCatalogLoaded(sport);
}

export async function addSportsLeague(
  leagueId: string,
  sport: string,
): Promise<SportLeague> {
  const db = ensureDb();
  if (leagueId.startsWith("pn_dev_fixture_") && isDevTestDataActive(db)) {
    const existing = getLeagueById(db, leagueId);
    if (!existing || existing.sport !== sport)
      throw new Error("League not found.");
    setLeagueEnabled(db, leagueId, true);
    emitSportsUpdated({ sport, ok: true, error: null });
    return getLeagueById(db, leagueId) as SportLeague;
  }
  const existing = (await ensureLeagueCatalogLoaded(sport)).find(
    (league) => league.leagueId === leagueId,
  );
  if (!existing) {
    throw new Error("League not found.");
  }

  setLeagueEnabled(db, leagueId, true);
  const updated = listLeagues(db, sport).find(
    (league) => league.leagueId === leagueId,
  );
  if (!updated) {
    throw new Error("Failed to enable sports league.");
  }

  try {
    void refreshSportInternal(sport, true, "automatic").catch(() => {});
  } catch {
    // Enabling a league should succeed even if a sync is already stopping.
  }
  return updated;
}

export function removeSportsLeague(leagueId: string): IpcMutationResult {
  const league = getLeagueById(ensureDb(), leagueId);
  const updated = setLeagueEnabled(ensureDb(), leagueId, false);
  if (!updated) {
    return { ok: false, error: "League not found." };
  }

  emitSportsUpdated({
    sport: league?.sport ?? DEFAULT_SPORT,
    ok: true,
    error: null,
  });
  return { ok: true, error: null };
}

export async function searchSportsTeams(
  query: string,
  sport: string,
): Promise<TeamSearchResult[]> {
  if (
    isDevTestDataActive(ensureDb()) &&
    query.trim().toLowerCase().startsWith("fixture")
  ) {
    const needle = query.trim().toLowerCase();
    return SPORTS_FIXTURE_LEAGUES.filter(
      (league) => league.sport === sport,
    ).flatMap((league) =>
      [league.home, league.away]
        .filter((team) => team.name.toLowerCase().includes(needle))
        .map((team) => ({
          teamId: team.teamId,
          name: team.name,
          leagueId: league.leagueId,
          leagueName: league.name,
          sport: league.sport,
          badgeUrl: null,
        })),
    );
  }
  return searchTeamsFromApi(query, sport);
}

export async function refreshSportsData(
  sport: string,
  force = true,
): Promise<SyncOutcome<void>> {
  if (!isSportsEnabled()) {
    throw new Error("Sports is disabled.");
  }
  return refreshSportInternal(sport, force, "manual");
}

export async function refreshSportsBadges(
  sport: string,
  force = true,
): Promise<SyncOutcome<void>> {
  if (!isSportsEnabled()) {
    throw new Error("Sports is disabled.");
  }
  return refreshSportsBadgesInternal(sport, force, "manual");
}

export function applySportsEnabled(enabled: boolean): void {
  if (!enabled) {
    stopPollTimer();
    clearLiveRefreshTimers();
    return;
  }
  if (isElectronHarnessRun()) {
    return;
  }

  if (dbRef && !isDevTestDataActive(dbRef)) {
    for (const sport of SUPPORTED_SPORTS) {
      void refreshSportInternal(sport, false, "automatic").catch((error) => {
        console.error(`[Sports] Initial refresh failed for ${sport}:`, error);
      });
    }
  }
  startPollTimer();
}

export function getSportsStatus(): SportSyncStatus[] {
  const db = ensureDb();
  return SUPPORTED_SPORTS.map((sport) => getSportSyncStatus(db, sport));
}

export const SportsModule: DataSourceModule = {
  id: "sports",
  displayName: "Sports",
  initialize(db: Database.Database): void {
    dbRef = db;

    if (isElectronHarnessRun()) {
      console.log("[Sports] Startup polling disabled in the Electron harness");
      return;
    }
    if (isDevTestDataActive(db)) {
      startPollTimer();
      return;
    }

    if (!isSportsEnabled()) {
      return;
    }

    for (const sport of SUPPORTED_SPORTS) {
      void refreshSportInternal(sport, false, "automatic").catch((error) => {
        console.error(`[Sports] Initial refresh failed for ${sport}:`, error);
      });
    }

    startPollTimer();
  },
  shutdown(): void {
    stopPollTimer();
    clearLiveRefreshTimers();
    dbRef = null;
    badgeRefreshPromises.clear();
    refreshPromises.clear();
    queuedForcedRefreshes.clear();
    liveRefreshPromises.clear();
  },
};
