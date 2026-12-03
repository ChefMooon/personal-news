import { BrowserWindow } from "electron";
import type Database from "better-sqlite3";
import { IPC } from "../../../shared/ipc-types";
import type {
  AstronomySnapshot,
  IpcMutationResult,
  WeatherAlert,
  WeatherCurrentConditions,
  WeatherDailyPoint,
  WeatherHourlyPoint,
  WeatherLocation,
  WeatherSearchResult,
  WeatherSettings,
  WeatherSnapshot,
  WeatherStatus,
} from "../../../shared/ipc-types";
import { getSetting, setSetting } from "../../settings/store";
import { isElectronHarnessRun } from "../../harness-mode";
import { isDevTestDataActive } from "../../dev-test-data";
import { notifyWeatherAlerts } from "../../notifications/notification-service";
import type { DataSourceModule } from "../registry";
import {
  isValidLatitude,
  isValidLongitude,
  isValidTimeZone,
} from "../../../shared/astronomy-utils";
import {
  onLocationRemoved as onAstronomyLocationRemoved,
  onLocationSaved as onAstronomyLocationSaved,
  onLocationChanged as onAstronomyLocationChanged,
  getAstronomySettings,
  triggerAstronomyRefresh,
} from "../astronomy/index";
import { readCachedSnapshot } from "../astronomy/cache";
import { fetchBoundedText } from "../../security/network";
import {
  syncRegistry,
  throwIfAborted,
  type SyncContext,
  type SyncOutcome,
} from "../../sync/registry";
import {
  floorUnixSecondsToHour,
  mapCurrentConditions,
  splitYesterdayFromDaily,
  takeUpcomingHourly,
} from "./forecast-utils";

const WEATHER_SETTINGS_KEY = "weather_settings_json";
const WEATHER_ENABLED_KEY = "weather_enabled";
const WEATHER_STALE_SECONDS = 60 * 60 * 3;

const DEFAULT_WEATHER_SETTINGS: WeatherSettings = {
  pollIntervalMinutes: 15,
  defaultLocationId: null,
  temperatureUnit: "celsius",
  windSpeedUnit: "kmh",
  precipitationUnit: "mm",
  timeFormat: "system",
  showAlertsInWidgets: true,
  thresholds: {
    rainMm: 10,
    snowCm: 5,
    windKph: 45,
    freezeTempC: 0,
    heatTempC: 32,
  },
};

let dbRef: Database.Database | null = null;
let pollTimer: NodeJS.Timeout | null = null;

type WeatherRefreshTrigger = "automatic" | "manual";

function emitWeatherUpdated(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(IPC.WEATHER_UPDATED);
  }
}

function isWeatherEnabled(): boolean {
  return getSetting(WEATHER_ENABLED_KEY) !== "false";
}

function getSettings(): WeatherSettings {
  const raw = getSetting(WEATHER_SETTINGS_KEY);
  if (!raw) {
    return { ...DEFAULT_WEATHER_SETTINGS };
  }

  try {
    const parsed = JSON.parse(raw) as Partial<WeatherSettings>;
    return {
      ...DEFAULT_WEATHER_SETTINGS,
      ...parsed,
      thresholds: {
        ...DEFAULT_WEATHER_SETTINGS.thresholds,
        ...parsed.thresholds,
      },
    };
  } catch {
    return { ...DEFAULT_WEATHER_SETTINGS };
  }
}

function setSettings(next: WeatherSettings): void {
  setSetting(WEATHER_SETTINGS_KEY, JSON.stringify(next));
}

function ensureDb(): Database.Database {
  if (!dbRef) {
    throw new Error("Weather module not initialized.");
  }

  return dbRef;
}

function toUnixSeconds(value: string | null | undefined): number | null {
  if (!value) {
    return null;
  }

  const millis = Date.parse(value);
  return Number.isNaN(millis) ? null : Math.floor(millis / 1000);
}

function toNullableNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function numberAt(source: unknown, index: number): number | null {
  return Array.isArray(source) ? toNullableNumber(source[index]) : null;
}

function unixSecondsAt(source: unknown, index: number): number | null {
  return Array.isArray(source)
    ? toUnixSeconds(String(source[index] ?? ""))
    : null;
}

function normalizeLocationId(result: WeatherSearchResult): string {
  return (
    result.id ||
    `${result.latitude.toFixed(4)},${result.longitude.toFixed(4)}:${result.timezone}`
  );
}

function mapLocationRow(row: {
  id: string;
  name: string;
  admin1: string | null;
  country: string | null;
  country_code: string | null;
  latitude: number;
  longitude: number;
  timezone: string;
  created_at: number;
  last_fetched_at: number | null;
}): WeatherLocation {
  return {
    id: row.id,
    name: row.name,
    admin1: row.admin1,
    country: row.country,
    countryCode: row.country_code,
    latitude: row.latitude,
    longitude: row.longitude,
    timezone: row.timezone,
    createdAt: row.created_at,
    lastFetchedAt: row.last_fetched_at,
  };
}

function listLocations(): WeatherLocation[] {
  const db = ensureDb();
  const rows = db
    .prepare(
      `SELECT wl.id, wl.name, wl.admin1, wl.country, wl.country_code, wl.latitude, wl.longitude,
              wl.timezone, wl.created_at, wc.fetched_at AS last_fetched_at
         FROM weather_locations wl
         LEFT JOIN weather_cache wc ON wc.location_id = wl.id
        ORDER BY wl.created_at ASC`,
    )
    .all() as Array<{
    id: string;
    name: string;
    admin1: string | null;
    country: string | null;
    country_code: string | null;
    latitude: number;
    longitude: number;
    timezone: string;
    created_at: number;
    last_fetched_at: number | null;
  }>;

  return rows.map(mapLocationRow);
}

async function fetchGeocodingResults(
  query: string,
): Promise<WeatherSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }

  const params = new URLSearchParams({
    name: trimmed,
    count: "8",
    language: "en",
    format: "json",
  });

  const { response, text } = await fetchBoundedText(
    `https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`,
    {
      timeoutMs: 10_000,
      maxBytes: 256_000,
      maxRedirects: 3,
      validateRedirect: (_from, to) =>
        to.protocol === "https:" &&
        to.hostname === "geocoding-api.open-meteo.com",
    },
  );
  if (!response.ok) {
    throw new Error(
      `Weather location search failed with HTTP ${response.status}.`,
    );
  }

  const payload = JSON.parse(text) as {
    results?: Array<{
      id?: number;
      name?: string;
      admin1?: string;
      country?: string;
      country_code?: string;
      latitude?: number;
      longitude?: number;
      timezone?: string;
    }>;
  };

  return (payload.results ?? [])
    .filter((entry) => {
      return (
        typeof entry.name === "string" &&
        isValidLatitude(entry.latitude) &&
        isValidLongitude(entry.longitude) &&
        isValidTimeZone(entry.timezone)
      );
    })
    .map((entry) => ({
      id: String(
        entry.id ?? `${entry.latitude},${entry.longitude}:${entry.timezone}`,
      ),
      name: entry.name!,
      admin1: entry.admin1 ?? null,
      country: entry.country ?? null,
      countryCode: entry.country_code ?? null,
      latitude: entry.latitude!,
      longitude: entry.longitude!,
      timezone: entry.timezone!,
    }));
}

function saveLocation(location: WeatherSearchResult): WeatherLocation {
  const db = ensureDb();
  if (
    !isValidLatitude(location.latitude) ||
    !isValidLongitude(location.longitude) ||
    !isValidTimeZone(location.timezone)
  ) {
    throw new Error("Invalid Weather location coordinates or timezone.");
  }
  const id = normalizeLocationId(location);
  const prior = db
    .prepare(
      "SELECT latitude, longitude, timezone FROM weather_locations WHERE id = ?",
    )
    .get(id) as
    { latitude: number; longitude: number; timezone: string } | undefined;
  const createdAt = Math.floor(Date.now() / 1000);

  db.prepare(
    `INSERT INTO weather_locations (id, name, admin1, country, country_code, latitude, longitude, timezone, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       admin1 = excluded.admin1,
       country = excluded.country,
       country_code = excluded.country_code,
       latitude = excluded.latitude,
       longitude = excluded.longitude,
       timezone = excluded.timezone`,
  ).run(
    id,
    location.name,
    location.admin1,
    location.country,
    location.countryCode,
    location.latitude,
    location.longitude,
    location.timezone,
    createdAt,
  );

  const settings = getSettings();
  if (!settings.defaultLocationId) {
    setSettings({ ...settings, defaultLocationId: id });
  }

  const saved = listLocations().find((item) => item.id === id);
  if (!saved) {
    throw new Error("Failed to save weather location.");
  }

  if (
    prior &&
    (prior.latitude !== location.latitude ||
      prior.longitude !== location.longitude ||
      prior.timezone !== location.timezone)
  ) {
    onAstronomyLocationChanged(id);
  } else {
    onAstronomyLocationSaved(id);
  }

  return saved;
}

function removeLocation(locationId: string): IpcMutationResult {
  const db = ensureDb();
  const result = db
    .prepare("DELETE FROM weather_locations WHERE id = ?")
    .run(locationId);
  if (result.changes === 0) {
    return { ok: false, error: "Weather location not found." };
  }

  const settings = getSettings();
  if (settings.defaultLocationId === locationId) {
    setSettings({ ...settings, defaultLocationId: null });
  }

  onAstronomyLocationRemoved(locationId);

  emitWeatherUpdated();
  schedulePolling();

  return { ok: true, error: null };
}

function getSnapshot(locationId: string): WeatherSnapshot | null {
  const db = ensureDb();
  const row = db
    .prepare(
      `SELECT wl.id, wl.name, wl.admin1, wl.country, wl.country_code, wl.latitude, wl.longitude,
              wl.timezone, wl.created_at, wc.current_json, wc.hourly_json, wc.daily_json,
              wc.alerts_json, wc.fetched_at
         FROM weather_locations wl
         LEFT JOIN weather_cache wc ON wc.location_id = wl.id
        WHERE wl.id = ?`,
    )
    .get(locationId) as
    | {
        id: string;
        name: string;
        admin1: string | null;
        country: string | null;
        country_code: string | null;
        latitude: number;
        longitude: number;
        timezone: string;
        created_at: number;
        current_json: string | null;
        hourly_json: string | null;
        daily_json: string | null;
        alerts_json: string | null;
        fetched_at: number | null;
      }
    | undefined;

  if (!row) {
    return null;
  }

  const location = mapLocationRow({
    id: row.id,
    name: row.name,
    admin1: row.admin1,
    country: row.country,
    country_code: row.country_code,
    latitude: row.latitude,
    longitude: row.longitude,
    timezone: row.timezone,
    created_at: row.created_at,
    last_fetched_at: row.fetched_at,
  });

  const cachedCurrent = row.current_json
    ? (JSON.parse(row.current_json) as WeatherCurrentConditions & {
        yesterday?: WeatherDailyPoint | null;
      })
    : null;
  const yesterday = cachedCurrent?.yesterday ?? null;
  const current = cachedCurrent
    ? ({ ...cachedCurrent, yesterday: undefined } as WeatherCurrentConditions)
    : null;
  const now = Math.floor(Date.now() / 1000);

  // Astronomy enrichment: absent or failed astronomy never invalidates weather.
  let astronomy: AstronomySnapshot | null = null;
  try {
    astronomy = getAstronomySettings().enabled
      ? readCachedSnapshot(db, locationId)
      : null;
  } catch (error) {
    console.error("[Weather] Astronomy enrichment failed:", error);
    astronomy = null;
  }

  return {
    location,
    fetchedAt: row.fetched_at,
    stale:
      row.fetched_at == null
        ? true
        : now - row.fetched_at > WEATHER_STALE_SECONDS,
    current,
    hourly: row.hourly_json
      ? (JSON.parse(row.hourly_json) as WeatherHourlyPoint[])
      : [],
    daily: row.daily_json
      ? (JSON.parse(row.daily_json) as WeatherDailyPoint[])
      : [],
    yesterday,
    airQuality: current?.airQuality ?? null,
    alerts: row.alerts_json
      ? (JSON.parse(row.alerts_json) as WeatherAlert[])
      : [],
    astronomy,
  };
}

function mapDailyPoint(
  payload: Record<string, unknown>,
  date: unknown,
  index: number,
): WeatherDailyPoint {
  return {
    date: String(date),
    weatherCode: numberAt(payload.weather_code, index),
    tempMin: numberAt(payload.temperature_2m_min, index),
    tempMax: numberAt(payload.temperature_2m_max, index),
    precipitationSum: numberAt(payload.precipitation_sum, index),
    snowfallSum: numberAt(payload.snowfall_sum, index),
    precipitationProbabilityMax: numberAt(
      payload.precipitation_probability_max,
      index,
    ),
    windSpeedMax: numberAt(payload.wind_speed_10m_max, index),
    sunrise: unixSecondsAt(payload.sunrise, index),
    sunset: unixSecondsAt(payload.sunset, index),
  };
}

function buildAlertHash(alerts: WeatherAlert[]): string {
  return JSON.stringify(
    alerts.map((alert) => `${alert.kind}:${alert.title}:${alert.message}`),
  );
}

function classifySeverity(
  actual: number,
  threshold: number,
): "warning" | "error" {
  if (threshold === 0) {
    return actual < threshold - 3 ? "error" : "warning";
  }

  return actual >= threshold * 1.5 ? "error" : "warning";
}

function evaluateAlerts(
  location: WeatherLocation,
  current: WeatherCurrentConditions,
  daily: WeatherDailyPoint[],
  settings: WeatherSettings,
): WeatherAlert[] {
  const alerts: WeatherAlert[] = [];
  const today = daily[0];

  if (
    today?.precipitationSum != null &&
    today.precipitationSum >= settings.thresholds.rainMm
  ) {
    alerts.push({
      id: `${location.id}:rain:${today.date}`,
      kind: "rain",
      severity: classifySeverity(
        today.precipitationSum,
        settings.thresholds.rainMm,
      ),
      title: "Heavy rain expected",
      message: `${location.name} may see about ${today.precipitationSum.toFixed(0)} mm of rain today.`,
    });
  }

  if (
    today?.snowfallSum != null &&
    today.snowfallSum >= settings.thresholds.snowCm
  ) {
    alerts.push({
      id: `${location.id}:snow:${today.date}`,
      kind: "snow",
      severity: classifySeverity(today.snowfallSum, settings.thresholds.snowCm),
      title: "Snow expected",
      message: `${location.name} may see about ${today.snowfallSum.toFixed(0)} cm of snow today.`,
    });
  }

  if (
    current.windGusts != null &&
    current.windGusts >= settings.thresholds.windKph
  ) {
    alerts.push({
      id: `${location.id}:wind:${current.time}`,
      kind: "wind",
      severity: classifySeverity(
        current.windGusts,
        settings.thresholds.windKph,
      ),
      title: "Strong wind conditions",
      message: `${location.name} currently has gusts around ${current.windGusts.toFixed(0)} km/h.`,
    });
  }

  if (
    current.temperature != null &&
    current.temperature <= settings.thresholds.freezeTempC
  ) {
    alerts.push({
      id: `${location.id}:freeze:${current.time}`,
      kind: "freeze",
      severity:
        current.temperature <= settings.thresholds.freezeTempC - 5
          ? "error"
          : "warning",
      title: "Freezing temperatures",
      message: `${location.name} is at ${current.temperature.toFixed(0)}°C.`,
    });
  }

  if (
    current.temperature != null &&
    current.temperature >= settings.thresholds.heatTempC
  ) {
    alerts.push({
      id: `${location.id}:heat:${current.time}`,
      kind: "heat",
      severity:
        current.temperature >= settings.thresholds.heatTempC + 5
          ? "error"
          : "warning",
      title: "High heat conditions",
      message: `${location.name} is at ${current.temperature.toFixed(0)}°C.`,
    });
  }

  return alerts;
}

async function fetchForecast(
  location: WeatherLocation,
  settings: WeatherSettings,
  signal: AbortSignal,
): Promise<{
  current: WeatherCurrentConditions;
  hourly: WeatherHourlyPoint[];
  daily: WeatherDailyPoint[];
  yesterday: WeatherDailyPoint | null;
  alerts: WeatherAlert[];
}> {
  const params = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    timezone: location.timezone,
    current:
      "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,is_day,wind_speed_10m,wind_gusts_10m,surface_pressure,visibility,uv_index,dew_point_2m",
    hourly:
      "temperature_2m,precipitation,precipitation_probability,weather_code,wind_speed_10m,relative_humidity_2m",
    daily:
      "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,snowfall_sum,wind_speed_10m_max,sunrise,sunset",
    forecast_days: "7",
    past_days: "1",
    temperature_unit: settings.temperatureUnit,
    wind_speed_unit: settings.windSpeedUnit,
    precipitation_unit: settings.precipitationUnit,
  });

  const { response, text } = await fetchBoundedText(
    `https://api.open-meteo.com/v1/forecast?${params.toString()}`,
    {
      timeoutMs: 15_000,
      maxBytes: 1_000_000,
      maxRedirects: 3,
      signal,
      validateRedirect: (_from, to) =>
        to.protocol === "https:" && to.hostname === "api.open-meteo.com",
    },
  );
  if (!response.ok) {
    throw new Error(
      `Weather forecast request failed with HTTP ${response.status}.`,
    );
  }

  const payload = JSON.parse(text) as {
    current?: Record<string, unknown>;
    hourly?: Record<string, unknown>;
    daily?: Record<string, unknown>;
  };

  const hourlyTimes = Array.isArray(payload.hourly?.time)
    ? payload.hourly.time
    : [];
  const currentTime =
    toUnixSeconds(String(payload.current?.time ?? "")) ??
    Math.floor(Date.now() / 1000);
  const currentHour = floorUnixSecondsToHour(currentTime);
  const currentHourlyIndex = hourlyTimes.findIndex(
    (time) => toUnixSeconds(String(time)) === currentHour,
  );
  throwIfAborted(signal);
  const airQuality = await fetchAirQuality(location, signal);

  const current = mapCurrentConditions(
    payload.current,
    {
      surfacePressure:
        currentHourlyIndex >= 0
          ? numberAt(payload.hourly?.surface_pressure, currentHourlyIndex)
          : null,
      visibility:
        currentHourlyIndex >= 0
          ? numberAt(payload.hourly?.visibility, currentHourlyIndex)
          : null,
      uvIndex:
        currentHourlyIndex >= 0
          ? numberAt(payload.hourly?.uv_index, currentHourlyIndex)
          : null,
      dewPoint:
        currentHourlyIndex >= 0
          ? numberAt(payload.hourly?.dew_point_2m, currentHourlyIndex)
          : null,
    },
    airQuality,
    currentTime,
  );

  const mappedHourly = hourlyTimes.map((time, index) => ({
    time: toUnixSeconds(String(time)) ?? Math.floor(Date.now() / 1000),
    temperature: numberAt(payload.hourly?.temperature_2m, index),
    precipitation: numberAt(payload.hourly?.precipitation, index),
    precipitationProbability: numberAt(
      payload.hourly?.precipitation_probability,
      index,
    ),
    weatherCode: numberAt(payload.hourly?.weather_code, index),
    windSpeed: numberAt(payload.hourly?.wind_speed_10m, index),
    relativeHumidity: numberAt(payload.hourly?.relative_humidity_2m, index),
  }));
  const hourly = takeUpcomingHourly(mappedHourly, current.time, 24);

  const dailyTimes = Array.isArray(payload.daily?.time)
    ? payload.daily.time
    : [];
  const mappedDaily = dailyTimes.map((date, index) =>
    mapDailyPoint(payload.daily ?? {}, date, index),
  );
  const { yesterday, daily } = splitYesterdayFromDaily(mappedDaily, 7);

  return {
    current,
    hourly,
    daily,
    yesterday,
    alerts: evaluateAlerts(location, current, daily, settings),
  };
}

async function fetchAirQuality(
  location: WeatherLocation,
  signal: AbortSignal,
): Promise<number | null> {
  const params = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    timezone: location.timezone,
    current: "us_aqi",
  });

  try {
    const { response, text } = await fetchBoundedText(
      `https://air-quality-api.open-meteo.com/v1/air-quality?${params.toString()}`,
      {
        timeoutMs: 10_000,
        maxBytes: 256_000,
        maxRedirects: 3,
        signal,
        validateRedirect: (_from, to) =>
          to.protocol === "https:" &&
          to.hostname === "air-quality-api.open-meteo.com",
      },
    );
    if (!response.ok) {
      console.error(
        `[Weather] Air quality request failed with HTTP ${response.status}.`,
      );
      return null;
    }

    const payload = JSON.parse(text) as {
      current?: Record<string, unknown>;
    };
    return toNullableNumber(payload.current?.us_aqi);
  } catch (error) {
    if (signal.aborted) {
      throw error;
    }
    console.error("[Weather] Air quality request failed:", error);
    return null;
  }
}

async function refreshLocation(
  location: WeatherLocation,
  settings: WeatherSettings,
  trigger: WeatherRefreshTrigger,
  context: SyncContext,
): Promise<boolean> {
  const db = ensureDb();
  if (trigger === "automatic" && isDevTestDataActive(db)) {
    return false;
  }

  const result = await fetchForecast(location, settings, context.signal);
  throwIfAborted(context.signal);
  const fetchedAt = Math.floor(Date.now() / 1000);

  const shouldNotify = db.transaction(() => {
    if (trigger === "automatic" && isDevTestDataActive(db)) {
      return null;
    }

    db.prepare(
      `INSERT INTO weather_cache (location_id, current_json, hourly_json, daily_json, alerts_json, fetched_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(location_id) DO UPDATE SET
         current_json = excluded.current_json,
         hourly_json = excluded.hourly_json,
         daily_json = excluded.daily_json,
         alerts_json = excluded.alerts_json,
         fetched_at = excluded.fetched_at`,
    ).run(
      location.id,
      JSON.stringify({ ...result.current, yesterday: result.yesterday }),
      JSON.stringify(result.hourly),
      JSON.stringify(result.daily),
      JSON.stringify(result.alerts),
      fetchedAt,
    );

    const alertHash = buildAlertHash(result.alerts);
    const prior = db
      .prepare(
        "SELECT alert_hash FROM weather_alert_state WHERE location_id = ?",
      )
      .get(location.id) as { alert_hash: string | null } | undefined;

    db.prepare(
      `INSERT INTO weather_alert_state (location_id, alert_hash, last_notified_at)
       VALUES (?, ?, ?)
       ON CONFLICT(location_id) DO UPDATE SET
         alert_hash = excluded.alert_hash,
         last_notified_at = CASE WHEN excluded.last_notified_at IS NULL THEN weather_alert_state.last_notified_at ELSE excluded.last_notified_at END`,
    ).run(location.id, alertHash, null);

    const changed =
      result.alerts.length > 0 && alertHash !== (prior?.alert_hash ?? "");
    if (changed) {
      db.prepare(
        "UPDATE weather_alert_state SET last_notified_at = ? WHERE location_id = ?",
      ).run(fetchedAt, location.id);
    }
    return changed;
  })();

  if (shouldNotify !== null) {
    context.unitDone();
  }

  if (shouldNotify === null) {
    return false;
  }

  if (shouldNotify) {
    notifyWeatherAlerts(location.name, result.alerts);
  }

  if (trigger === "automatic" && isDevTestDataActive(db)) {
    return true;
  }

  // Astronomy enrichment after successful Weather persistence. Astronomy
  // failure must never reject or roll back the Weather refresh.
  if (context.signal.aborted) {
    return true;
  }
  try {
    await triggerAstronomyRefresh(
      location.id,
      result.current.time,
      trigger === "automatic" ? "automatic" : "manual",
      context,
    );
  } catch (error) {
    console.error(
      `[Astronomy] Post-weather refresh failed for ${location.id}:`,
      error,
    );
  }
  return true;
}

async function doRefresh(
  locationId: string | undefined,
  trigger: WeatherRefreshTrigger,
  context: SyncContext,
): Promise<number> {
  const settings = getSettings();
  const locations = locationId
    ? listLocations().filter((location) => location.id === locationId)
    : listLocations();
  context.setTotal(locations.length);
  let committed = 0;

  for (const location of locations) {
    if (context.signal.aborted) break;
    if (trigger === "automatic" && isDevTestDataActive(ensureDb())) {
      break;
    }
    try {
      if (await refreshLocation(location, settings, trigger, context)) {
        committed += 1;
      } else {
        context.unitDone(false);
      }
    } catch (error) {
      if (context.signal.aborted) break;
      context.unitDone(false);
      throw error;
    }
  }

  if (committed > 0) emitWeatherUpdated();
  return committed;
}

function schedulePolling(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  if (!isWeatherEnabled()) {
    return;
  }

  const settings = getSettings();
  if (listLocations().length === 0) {
    return;
  }

  pollTimer = setInterval(
    () => {
      void triggerWeatherRefresh(undefined, "automatic").catch((error) => {
        console.error("[Weather] Scheduled refresh failed:", error);
      });
    },
    Math.max(1, settings.pollIntervalMinutes) * 60 * 1000,
  );
}

export function getWeatherSettings(): WeatherSettings {
  return getSettings();
}

export function updateWeatherSettings(next: WeatherSettings): WeatherSettings {
  const normalized: WeatherSettings = {
    ...DEFAULT_WEATHER_SETTINGS,
    ...next,
    pollIntervalMinutes: Math.max(
      5,
      Math.min(1440, Math.round(next.pollIntervalMinutes)),
    ),
    thresholds: {
      ...DEFAULT_WEATHER_SETTINGS.thresholds,
      ...next.thresholds,
      rainMm: Math.max(1, next.thresholds.rainMm),
      snowCm: Math.max(1, next.thresholds.snowCm),
      windKph: Math.max(5, next.thresholds.windKph),
      freezeTempC: next.thresholds.freezeTempC,
      heatTempC: next.thresholds.heatTempC,
    },
  };

  setSettings(normalized);
  schedulePolling();
  emitWeatherUpdated();
  return normalized;
}

export function applyWeatherPollSettings(): void {
  schedulePolling();
}

export function applyWeatherEnabled(enabled: boolean): void {
  schedulePolling();
  if (enabled) {
    void triggerWeatherRefresh().catch((error) => {
      console.error(
        "[Weather] Failed to refresh after enabling feature:",
        error,
      );
    });
  }
}

export function getWeatherLocations(): WeatherLocation[] {
  return listLocations();
}

export async function searchWeatherLocations(
  query: string,
): Promise<WeatherSearchResult[]> {
  return fetchGeocodingResults(query);
}

export function saveWeatherLocation(
  location: WeatherSearchResult,
): WeatherLocation {
  const saved = saveLocation(location);
  emitWeatherUpdated();
  schedulePolling();
  return saved;
}

export function deleteWeatherLocation(locationId: string): IpcMutationResult {
  return removeLocation(locationId);
}

export function getWeatherSnapshot(locationId: string): WeatherSnapshot | null {
  return getSnapshot(locationId);
}

export async function triggerWeatherRefresh(
  locationId?: string,
  trigger: WeatherRefreshTrigger = "manual",
): Promise<SyncOutcome<number>> {
  if (trigger === "manual" && !isWeatherEnabled()) {
    throw new Error("Weather is disabled.");
  }
  if (trigger === "automatic" && dbRef && isDevTestDataActive(dbRef)) {
    return {
      status: "completed",
      value: 0,
      progress: { total: 0, completed: 0 },
    };
  }

  return syncRegistry.runSync(
    "weather",
    trigger === "automatic" ? "scheduled" : "manual",
    (context) => doRefresh(locationId, trigger, context),
  );
}

export function getWeatherStatus(): WeatherStatus {
  const snapshots = listLocations()
    .map((location) => getSnapshot(location.id))
    .filter(Boolean) as WeatherSnapshot[];
  const lastFetchedAt = snapshots.reduce<number | null>((latest, snapshot) => {
    if (snapshot.fetchedAt == null) {
      return latest;
    }

    return latest == null
      ? snapshot.fetchedAt
      : Math.max(latest, snapshot.fetchedAt);
  }, null);

  const staleLocationCount = snapshots.filter(
    (snapshot) => snapshot.stale,
  ).length;
  return {
    locationCount: snapshots.length,
    lastFetchedAt,
    staleLocationCount,
  };
}

export const WeatherModule: DataSourceModule = {
  id: "weather",
  displayName: "Weather",
  initialize(db: Database.Database): void {
    dbRef = db;
    if (!isElectronHarnessRun()) {
      schedulePolling();
    }
  },
  start(): void {
    if (
      !isElectronHarnessRun() &&
      isWeatherEnabled() &&
      listLocations().length > 0
    ) {
      void triggerWeatherRefresh(undefined, "automatic").catch((error) => {
        console.error("[Weather] Initial refresh failed:", error);
      });
    }
  },
  shutdown(): void {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    dbRef = null;
  },
};
