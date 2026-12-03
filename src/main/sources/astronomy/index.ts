import { BrowserWindow } from "electron";
import type Database from "better-sqlite3";
import {
  DEFAULT_ASTRONOMY_SETTINGS,
  IPC,
  normalizeAstronomySettings,
  type AstronomyRefreshResult,
  type AstronomySettings,
  type AstronomyStatus,
} from "../../../shared/ipc-types";
import { getSetting, setSetting } from "../../settings/store";
import { isDevTestDataActive } from "../../dev-test-data";
import { isElectronHarnessRun } from "../../harness-mode";
import type { DataSourceModule } from "../registry";
import { listWeatherLocationsWithDb } from "../weather/locations";
export { localDayIntervalUtc } from "./time";
import {
  deleteAstronomyCache,
  getLastCalculatedAt,
  listCachedLocationIds,
  markStale,
  readCachedSnapshot,
  upsertAstronomySnapshot,
} from "./cache";
import { calculateGroupsForLocation } from "./calculator";
import {
  cancelFields,
  syncRegistry,
  type SyncContext,
} from "../../sync/registry";

const ASTRONOMY_SETTINGS_KEY = "astronomy_settings_json";

let dbRef: Database.Database | null = null;
let pollTimer: NodeJS.Timeout | null = null;
let shuttingDown = false;
const inFlight = new Map<string, Promise<boolean>>();
type AstronomyRefreshTrigger = "automatic" | "manual";

function ensureDb(): Database.Database {
  if (!dbRef) {
    throw new Error("Astronomy module not initialized.");
  }
  return dbRef;
}

function listWeatherLocations() {
  return listWeatherLocationsWithDb(ensureDb());
}

export function getAstronomySettings(): AstronomySettings {
  const raw = getSetting(ASTRONOMY_SETTINGS_KEY);
  if (!raw) {
    return { ...DEFAULT_ASTRONOMY_SETTINGS };
  }
  try {
    return normalizeAstronomySettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_ASTRONOMY_SETTINGS };
  }
}

export function updateAstronomySettings(
  next: Partial<AstronomySettings>,
): AstronomySettings {
  const normalized = normalizeAstronomySettings({
    ...getAstronomySettings(),
    ...next,
  });
  setSetting(ASTRONOMY_SETTINGS_KEY, JSON.stringify(normalized));
  schedulePolling();
  emitAstronomyUpdated([]);
  return normalized;
}

function isAstronomyEnabled(): boolean {
  return getAstronomySettings().enabled;
}

function emitAstronomyUpdated(locationIds: string[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(IPC.ASTRONOMY_UPDATED, {
      locationIds,
      ok: true,
    });
  }
}

/** Local YYYY-MM-DD for a Unix timestamp in the given IANA timezone. */
export function localDateString(unixSeconds: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(unixSeconds * 1000));
}

async function refreshLocationInternal(
  locationId: string,
  weatherTimestamp?: number,
  trigger: AstronomyRefreshTrigger = "manual",
): Promise<boolean> {
  if (shuttingDown) {
    return false;
  }
  const db = ensureDb();
  if (trigger === "automatic" && isDevTestDataActive(db)) {
    return false;
  }
  const location = listWeatherLocations().find(
    (candidate) => candidate.id === locationId,
  );
  if (!location) {
    return false;
  }

  const forTimestamp =
    weatherTimestamp ??
    (() => {
      const row = db
        .prepare("SELECT current_json FROM weather_cache WHERE location_id = ?")
        .get(locationId) as { current_json?: string } | undefined;
      try {
        const current = row?.current_json
          ? (JSON.parse(row.current_json) as { time?: unknown })
          : null;
        return typeof current?.time === "number" &&
          Number.isFinite(current.time)
          ? Math.floor(current.time)
          : Math.floor(Date.now() / 1000);
      } catch {
        return Math.floor(Date.now() / 1000);
      }
    })();
  try {
    const groups = calculateGroupsForLocation(location, forTimestamp);
    if (trigger === "automatic" && isDevTestDataActive(db)) {
      return false;
    }
    upsertAstronomySnapshot(db, locationId, forTimestamp, forTimestamp, groups);
    emitAstronomyUpdated([locationId]);
    return true;
  } catch (error) {
    console.error(`[Astronomy] Calculation failed for ${locationId}:`, error);
    if (trigger === "automatic" && isDevTestDataActive(db)) {
      return false;
    }
    // Leave prior data intact; only mark stale.
    markStale(db, locationId);
    return false;
  }
}

/** Coalesced refresh: reuses in-flight work per location. */
export async function triggerAstronomyRefresh(
  locationId?: string,
  weatherTimestamp?: number,
  trigger: AstronomyRefreshTrigger = "manual",
  parent?: SyncContext,
): Promise<AstronomyRefreshResult> {
  if (!isAstronomyEnabled()) {
    return { ok: false, error: "Astronomy is disabled.", refreshedCount: 0 };
  }

  const db = ensureDb();
  const allLocations = listWeatherLocations();
  const targets = locationId
    ? allLocations.filter((location) => location.id === locationId)
    : allLocations;

  if (locationId && targets.length === 0) {
    return { ok: false, error: "Location not found.", refreshedCount: 0 };
  }
  if (!parent && trigger === "automatic" && isDevTestDataActive(db)) {
    return { ok: true, error: null, refreshedCount: 0 };
  }

  const refresh = async (
    context: SyncContext,
    trackProgress: boolean,
  ): Promise<AstronomyRefreshResult> => {
    let refreshedCount = 0;
    if (trackProgress) context.setTotal(targets.length);
    for (let index = 0; index < targets.length; index += 1) {
      if (index > 0) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      if (context.signal.aborted) break;
      const target = targets[index];
      const flightKey = `${trigger}:${target.id}`;
      let task = inFlight.get(flightKey);
      if (!task) {
        task = refreshLocationInternal(
          target.id,
          weatherTimestamp,
          trigger,
        ).finally(() => {
          inFlight.delete(flightKey);
        });
        inFlight.set(flightKey, task);
      }
      let committed: boolean;
      try {
        committed = await task;
      } catch (error) {
        console.error(`[Astronomy] Refresh failed for ${target.id}:`, error);
        if (context.signal.aborted) {
          return {
            ok: true,
            error: null,
            refreshedCount,
            cancelled: true,
            progress: context.progress,
          };
        }
        if (trackProgress) context.unitDone(false);
        return { ok: false, error: String(error), refreshedCount };
      }
      if (trackProgress) context.unitDone(committed);
      if (committed) refreshedCount += 1;
    }

    void getLastCalculatedAt(db);
    return {
      ok: true,
      error: null,
      refreshedCount,
      ...(context.signal.aborted
        ? { cancelled: true, progress: context.progress }
        : {}),
    };
  };

  if (parent) return refresh(parent, false);
  const outcome = await syncRegistry.runSync(
    "astronomy",
    trigger === "automatic" ? "scheduled" : "manual",
    (context) => refresh(context, true),
  );
  if (outcome.status === "skipped")
    return { ok: true, error: null, refreshedCount: 0 };
  const value = outcome.value;
  return {
    ok: value?.ok ?? true,
    error: value?.error ?? null,
    refreshedCount: value?.refreshedCount ?? 0,
    ...cancelFields(outcome),
  };
}

export function getAstronomySnapshot(locationId: string) {
  const db = ensureDb();
  if (!isAstronomyEnabled()) {
    return null;
  }
  const exists = listWeatherLocations().some(
    (location) => location.id === locationId,
  );
  if (!exists) {
    return null;
  }
  return readCachedSnapshot(db, locationId);
}

export function getAstronomyStatus(): AstronomyStatus {
  const db = ensureDb();
  const locations = listWeatherLocations();
  const cached = listCachedLocationIds(db);
  return {
    locationCount: locations.length,
    cachedLocationCount: cached.length,
    lastCalculatedAt: getLastCalculatedAt(db),
    enabled: isAstronomyEnabled(),
  };
}

function schedulePolling(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (!isAstronomyEnabled()) {
    return;
  }
  const settings = getAstronomySettings();
  if (listWeatherLocations().length === 0) {
    return;
  }
  pollTimer = setInterval(
    () => {
      void triggerAstronomyRefresh(undefined, undefined, "automatic").catch(
        (error) => {
          console.error("[Astronomy] Scheduled refresh failed:", error);
        },
      );
    },
    settings.pollIntervalMinutes * 60 * 1000,
  );
}

export function applyAstronomyEnabled(enabled: boolean): void {
  if (enabled && !isElectronHarnessRun()) {
    void triggerAstronomyRefresh().catch((error) => {
      console.error("[Astronomy] Refresh after enabling failed:", error);
    });
  }
}

// --- Location lifecycle hooks (called by Weather module) -------------------

export function onLocationSaved(locationId: string): void {
  if (!dbRef || !isAstronomyEnabled()) {
    return;
  }
  void triggerAstronomyRefresh(locationId).catch((error) => {
    console.error("[Astronomy] Post-save refresh failed:", error);
  });
}

export function onLocationRemoved(locationId: string): void {
  if (!dbRef) {
    return;
  }
  deleteAstronomyCache(ensureDb(), locationId);
  emitAstronomyUpdated([locationId]);
}

export function onLocationChanged(locationId: string): void {
  // Coordinate or timezone change invalidates the cache row.
  if (!dbRef) {
    return;
  }
  deleteAstronomyCache(ensureDb(), locationId);
  onLocationSaved(locationId);
}

export const AstronomyModule: DataSourceModule = {
  id: "astronomy",
  displayName: "Astronomy",
  initialize(db: Database.Database): void {
    dbRef = db;
    shuttingDown = false;
  },
  start(): void {
    if (isElectronHarnessRun()) {
      return;
    }
    schedulePolling();
    if (isAstronomyEnabled() && listWeatherLocations().length > 0) {
      void triggerAstronomyRefresh(undefined, undefined, "automatic").catch(
        (error) => {
          console.error("[Astronomy] Startup refresh failed:", error);
        },
      );
    }
  },
  shutdown(): void {
    shuttingDown = true;
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    inFlight.clear();
    dbRef = null;
  },
};
