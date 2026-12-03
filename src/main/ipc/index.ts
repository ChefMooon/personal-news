import {
  app,
  BrowserWindow,
  dialog,
  ipcMain as electronIpcMain,
  safeStorage,
  shell,
} from "electron";
import { readFile, realpath, stat, writeFile } from "node:fs/promises";
import { realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import { XMLParser } from "fast-xml-parser";
import { getDb } from "../db/database";
import {
  completeOnboarding,
  getOnboardingState,
  markFeaturesSeen,
} from "../onboarding/onboarding-state";
import { isElectronHarnessRun } from "../harness-mode";
import { dispatchFeatureEnabledChangeWithRollback } from "../features/feature-dispatcher";
import { isFeatureEnabled } from "../features/feature-state";
import {
  isAllowedGenericSettingKey,
  isExactHttpsHost,
  isTrustedIpcSenderIdentity,
  isTrustedRendererUrl,
  isValidGenericSettingValue,
  parseExternalHttpUrl,
  sameCanonicalPath,
  setSyncIpcRejectionResult,
} from "../security/ipc-policy";
import { fetchBoundedText } from "../security/network";
import {
  clearDevTestData,
  createDevTestDataMutationHandler,
  getDevTestDataStatus,
  resetDevTestData,
  updateDevTestData,
  seedDevTestData,
} from "../dev-test-data";
import { SPORTS_FIXTURE_SPORTS } from "../dev-test-data/definitions/sports";
import { WEATHER_FIXTURE_LOCATION_ID } from "../dev-test-data/weather";
import { deleteSetting, getSetting, setSetting } from "../settings/store";
import {
  IPC,
  DEFAULT_SIDEBAR_CONFIG,
  normalizeSidebarConfig,
} from "../../shared/ipc-types";
import { getFeatureIdForSettingKey } from "../../shared/feature-manifest";
import { isSyncKey, type SyncKey } from "../../shared/sync";
import { cancelFields, syncRegistry } from "../sync/registry";
import { initSyncBridge } from "../sync/electron-bridge";
import {
  DEFAULT_LARGE_VISIBLE_CHANNEL_COUNT,
  normalizeLargeVisibleChannelCount,
} from "../../shared/youtube-view-config";
import type {
  AstronomyRefreshResult,
  AstronomySettings,
  AstronomySnapshot,
  AstronomyStatus,
  WeatherSearchResult,
  WeatherSettings,
  WeatherStatus,
  WeatherLocation,
  WeatherSnapshot,
  YtChannel,
  YtVideo,
  DigestPost,
  DigestWeekSummary,
  RedditDigestPostsRequest,
  RedditDigestBulkSetViewedRequest,
  RedditDigestViewedAnalyticsRequest,
  RedditDigestExportResult,
  PruneDigestOptions,
  SavedPostSummary,
  SavedPost,
  SavedPostsBulkSetViewedRequest,
  SelectedSavedPostsBulkSetViewedRequest,
  SavedPostsBulkSetViewedResult,
  SavedPostsViewedAnalyticsRequest,
  ViewedAnalytics,
  CreateSavedPostRequest,
  CreateSavedPostResult,
  PreviewSavedPostMetadataRequest,
  SavedPostMetadataPreview,
  ViewedTrendPoint,
  NtfyStaleness,
  NtfyPollResult,
  ScriptWithLastRun,
  ScriptRunRecord,
  ScriptOutputChunk,
  ScriptNotification,
  ScriptNotificationsReadResult,
  DashboardViewsMutation,
  DashboardViewsState,
  SidebarConfig,
  WidgetLayout,
  WidgetInstance,
  ThemeInfo,
  ThemeRow,
  ThemeImportResult,
  IpcMutationResult,
  OnboardingState,
  YouTubeCacheClearResult,
  YouTubeApiKeyStatus,
  YouTubeViewConfig,
  YouTubeVideosFilterOptions,
  YouTubeVideosFilterResult,
  ScriptScheduleInput,
  ScriptUpdateInput,
  ScriptRunCompleteEvent,
  MediaType,
  NotificationPreferences,
  DigestViewedChangedEvent,
  YoutubeVideoWatchedChangedEvent,
  UpdateStatusEvent,
  WhatsNewPayload,
  SimulateUpdateStatusRequest,
  DevTestDataStatus,
  WindowState,
} from "../../shared/ipc-types";
import {
  applyYouTubePollInterval,
  triggerYouTubePollNow,
} from "../sources/youtube/index";
import {
  fetchMetadataForUrl,
  normalizeManualSavedPostInput,
  previewSavedPostMetadata,
} from "../sources/link-sources";
import {
  applyNtfyPollInterval,
  triggerNtfyPoll,
} from "../sources/reddit/index";
import { createNtfyDedupeTracker } from "../sources/reddit/dedupe";
import {
  buildRedditDigestExportPayload,
  getRedditDigestExportDefaultFilename,
} from "../sources/reddit/digest-export";
import { persistSavedPost } from "../sources/saved-post-persistence";
import {
  deleteWeatherLocation,
  getWeatherLocations,
  getWeatherSettings,
  getWeatherSnapshot,
  getWeatherStatus,
  saveWeatherLocation,
  searchWeatherLocations,
  triggerWeatherRefresh,
  updateWeatherSettings,
} from "../sources/weather/index";
import {
  getAstronomySettings,
  getAstronomySnapshot,
  getAstronomyStatus,
  triggerAstronomyRefresh,
  updateAstronomySettings,
} from "../sources/astronomy/index";
import { registerSportsIpcHandlers } from "../sources/sports/ipc";
import {
  activeRuns,
  ensureBundledRedditDigestScript,
  getScriptWithLastRun,
  isBundledRedditDigestScript,
  refreshScriptSchedule,
  runScriptById,
  setScriptEmitters,
  syncScriptsFromHomeDir,
} from "../sources/scripts/index";
import {
  isPathWithinDirectory,
  isPythonScriptFilePath,
  isScriptScheduleInputShape,
  validateScriptUpdateFields,
} from "../sources/scripts/policy";
import {
  getNotificationPreferences,
  setNotificationPreferences,
} from "../notifications/notification-service";
import {
  checkForAppUpdates,
  getCurrentUpdateStatus,
  installDownloadedUpdate,
  setUpdateStatusListener,
  simulateDownloadedUpdateForHarness,
} from "../updates/service";
import {
  acknowledgeWhatsNew,
  getCurrentReleaseNotes,
  getPendingWhatsNew,
} from "../updates/whats-new";

const YOUTUBE_API_KEY_SETTING = "youtube_api_key_encrypted";
const YOUTUBE_VIEW_CONFIG_KEY_PREFIX = "youtube_view_config:";
const SAVED_POSTS_VIEW_CONFIG_KEY_PREFIX = "saved_posts_view_config:";
const REDDIT_DIGEST_VIEW_CONFIG_KEY_PREFIX = "reddit_digest_view_config:";
const DASHBOARD_VIEWS_SETTING = "dashboard_views_state";
const SIDEBAR_CONFIG_SETTING = "sidebar_config";
const REDDIT_DIGEST_SUBREDDITS_SETTING = "reddit_digest_subreddits";
const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
});
const BUILT_IN_THEME_IDS = new Set(["system", "light", "dark"]);
const THEME_TOKEN_KEY_PATTERN = /^--[a-z0-9-]+$/i;
let trustedIpcWebContents: Electron.WebContents | null = null;

export function setTrustedIpcWebContents(
  webContents: Electron.WebContents,
): void {
  trustedIpcWebContents = webContents;
}

function isProviderHost(url: URL, domains: string[]): boolean {
  return domains.some(
    (domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`),
  );
}

function providerRedirectPolicy(domains: string[]) {
  return (_from: URL, to: URL): boolean => isProviderHost(to, domains);
}

function exactHttpsRedirectPolicy(hostname: string) {
  return (_from: URL, to: URL): boolean => isExactHttpsHost(to, hostname);
}

function isTrustedIpcSender(
  event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent,
): boolean {
  const frame = event.senderFrame;
  if (
    !frame ||
    event.sender.isDestroyed() ||
    !isTrustedIpcSenderIdentity(
      event.sender,
      event.sender.mainFrame,
      frame,
      trustedIpcWebContents,
    )
  )
    return false;
  try {
    return isTrustedRendererUrl(
      frame.url,
      app.isPackaged,
      process.env["ELECTRON_RENDERER_URL"],
      join(__dirname, "../renderer/index.html"),
    );
  } catch {
    return false;
  }
  return false;
}

const guardedIpcMain = {
  handle: (
    channel: string,
    listener: (event: Electron.IpcMainInvokeEvent, ...args: any[]) => any,
  ) =>
    electronIpcMain.handle(channel, (event, ...args) => {
      if (!isTrustedIpcSender(event)) throw new Error("Untrusted IPC sender.");
      return listener(event, ...args);
    }),
  on: (
    channel: string,
    listener: (event: Electron.IpcMainEvent, ...args: any[]) => void,
  ) =>
    electronIpcMain.on(channel, (event, ...args) => {
      if (!isTrustedIpcSender(event)) {
        if (
          channel === IPC.SETTINGS_GET_THEME_SYNC ||
          channel === IPC.SETTINGS_GET_SIDEBAR_CONFIG_SYNC
        ) {
          setSyncIpcRejectionResult(event);
        }
        return;
      }
      listener(event, ...args);
    }),
};
const ipcMain = guardedIpcMain;

function getDesktopPlatform(): "darwin" | "win32" | "linux" {
  if (process.platform === "darwin" || process.platform === "win32") {
    return process.platform;
  }
  return "linux";
}

function normalizeDigestSubredditList(input: unknown): string[] {
  if (!Array.isArray(input)) {
    return [];
  }

  return input
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim().toLowerCase())
    .filter(
      (value, index, values) =>
        /^[a-z0-9_]+$/.test(value) && values.indexOf(value) === index,
    );
}

function logYouTubeResolveDebug(
  _message: string,
  _payload?: Record<string, unknown>,
): void {}

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function getChannelInitials(channelName: string, channelId: string): string {
  const words = channelName
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);

  const fromName = words
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  if (fromName.length > 0) {
    return fromName;
  }

  const fallback = channelId.replace(/^UC/, "").slice(0, 2).toUpperCase();
  return fallback.length > 0 ? fallback : "YT";
}

function buildTemporaryChannelThumbnail(
  channelId: string,
  channelName: string,
): string {
  const palettes: Array<{ bg: string; fg: string; ring: string }> = [
    { bg: "#0f766e", fg: "#ecfeff", ring: "#5eead4" },
    { bg: "#1d4ed8", fg: "#eff6ff", ring: "#93c5fd" },
    { bg: "#be123c", fg: "#fff1f2", ring: "#fda4af" },
    { bg: "#7c2d12", fg: "#fff7ed", ring: "#fdba74" },
    { bg: "#14532d", fg: "#f0fdf4", ring: "#86efac" },
    { bg: "#581c87", fg: "#faf5ff", ring: "#d8b4fe" },
  ];

  const palette = palettes[hashString(channelId) % palettes.length];
  const initials = getChannelInitials(channelName, channelId);
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='96' height='96' viewBox='0 0 96 96'><desc>pn-temp-channel-avatar</desc><rect width='96' height='96' rx='48' fill='${palette.bg}'/><circle cx='48' cy='48' r='43' fill='none' stroke='${palette.ring}' stroke-width='2'/><text x='48' y='56' text-anchor='middle' fill='${palette.fg}' font-size='30' font-family='Segoe UI, Arial, sans-serif' font-weight='700'>${initials}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function emitYoutubeUpdated(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(IPC.YOUTUBE_UPDATED);
  }
}

function emitYoutubeVideoWatchedChanged(
  event: YoutubeVideoWatchedChangedEvent,
): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(IPC.YOUTUBE_VIDEO_WATCHED_CHANGED, event);
  }
}

function emitRedditUpdated(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(IPC.REDDIT_UPDATED);
  }
}

function emitDigestViewedChanged(event: DigestViewedChangedEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(IPC.REDDIT_DIGEST_VIEWED_CHANGED, event);
  }
}

function buildDigestWhereClause(options?: {
  week_start_date?: string | null;
  week_start_dates?: string[];
  subreddit_filter?: string[];
  search?: string;
  hide_viewed?: boolean;
}): { whereClause: string; params: unknown[] } {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (options?.week_start_date) {
    conditions.push("week_start_date = ?");
    params.push(options.week_start_date);
  }

  if (options?.week_start_dates && options.week_start_dates.length > 0) {
    const placeholders = options.week_start_dates.map(() => "?").join(", ");
    conditions.push(`week_start_date IN (${placeholders})`);
    params.push(...options.week_start_dates);
  }

  if (options?.subreddit_filter && options.subreddit_filter.length > 0) {
    const placeholders = options.subreddit_filter.map(() => "?").join(", ");
    conditions.push(`subreddit IN (${placeholders})`);
    params.push(...options.subreddit_filter);
  }

  if (options?.search && options.search.trim().length > 0) {
    conditions.push("LOWER(title) LIKE ?");
    params.push(`%${options.search.trim().toLowerCase()}%`);
  }

  if (options?.hide_viewed) {
    conditions.push("viewed_at IS NULL");
  }

  return {
    whereClause:
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "",
    params,
  };
}

function buildSavedPostsQueryParts(options?: {
  search?: string;
  subreddit_filter?: string[];
  tag_filter?: string[];
  no_tags_only?: boolean;
  source_filter?: string[];
  hide_viewed?: boolean;
}): { fromClause: string; whereClause: string; params: unknown[] } {
  const conditions: string[] = [];
  const params: unknown[] = [];
  const joinFts = Boolean(options?.search);

  if (options?.search) {
    conditions.push("saved_posts_fts MATCH ?");
    params.push(options.search);
  }

  if (options?.subreddit_filter && options.subreddit_filter.length > 0) {
    const placeholders = options.subreddit_filter.map(() => "?").join(", ");
    conditions.push(`sp.subreddit IN (${placeholders})`);
    params.push(...options.subreddit_filter);
  }

  if (options?.source_filter && options.source_filter.length > 0) {
    const placeholders = options.source_filter.map(() => "?").join(", ");
    conditions.push(`sp.source IN (${placeholders})`);
    params.push(...options.source_filter);
  }

  if (options?.tag_filter && options.tag_filter.length > 0) {
    const tagConditions = options.tag_filter
      .map(() => "EXISTS (SELECT 1 FROM json_each(sp.tags) WHERE value = ?)")
      .join(" OR ");
    conditions.push(`(${tagConditions})`);
    params.push(...options.tag_filter);
  }

  if (options?.no_tags_only) {
    conditions.push(
      "(sp.tags IS NULL OR sp.tags = '[]' OR json_array_length(sp.tags) = 0)",
    );
  }

  if (options?.hide_viewed) {
    conditions.push("sp.viewed_at IS NULL");
  }

  const fromClause = joinFts
    ? "FROM saved_posts sp JOIN saved_posts_fts ON sp.rowid = saved_posts_fts.rowid"
    : "FROM saved_posts sp";

  return {
    fromClause,
    whereClause:
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "",
    params,
  };
}

function buildViewedAnalytics(
  total: number,
  viewed: number,
  trendRows: Array<{ day: string; viewed_count: number }>,
): ViewedAnalytics {
  const unviewed = Math.max(0, total - viewed);
  const viewedRate = total > 0 ? viewed / total : 0;
  return {
    total,
    viewed,
    unviewed,
    viewed_rate: viewedRate,
    trend: trendRows as ViewedTrendPoint[],
  };
}

const DEFAULT_YOUTUBE_VIEW_CONFIG: YouTubeViewConfig = {
  showVideos: true,
  showShorts: true,
  showUpcomingStreams: true,
  showLiveNow: true,
  showPastLivestreams: true,
  channelMode: "all",
  selectedChannelIds: [],
  channelOrder: [],
  pinnedChannelIds: [],
  largeVisibleChannelCount: DEFAULT_LARGE_VISIBLE_CHANNEL_COUNT,
  showUpcomingPanel: true,
  maxVideosPerChannel: 15,
  videoSortDirection: "newest",
  cardDensity: "detailed",
  showChannelHeaders: true,
  collapseChannelsByDefault: false,
  hideWatched: false,
  perChannelMediaOverrides: {},
};

const DASHBOARD_CONFIG_KEY_PREFIXES = [
  YOUTUBE_VIEW_CONFIG_KEY_PREFIX,
  SAVED_POSTS_VIEW_CONFIG_KEY_PREFIX,
  REDDIT_DIGEST_VIEW_CONFIG_KEY_PREFIX,
] as const;

const LEGACY_INSTANCE_CONFIG_KEYS: Partial<
  Record<(typeof DASHBOARD_CONFIG_KEY_PREFIXES)[number], string>
> = {
  [YOUTUBE_VIEW_CONFIG_KEY_PREFIX]: "youtube_view_config",
  [REDDIT_DIGEST_VIEW_CONFIG_KEY_PREFIX]: "reddit_digest_view_config",
};

function getDefaultWidgetLayout(): WidgetLayout {
  return {
    widget_order: ["youtube_1", "reddit_digest_1", "saved_posts_1"],
    widget_visibility: {
      youtube_1: true,
      reddit_digest_1: true,
      saved_posts_1: true,
    },
    widget_instances: {
      youtube_1: {
        instanceId: "youtube_1",
        moduleId: "youtube",
        label: null,
        size: "large",
      },
      reddit_digest_1: {
        instanceId: "reddit_digest_1",
        moduleId: "reddit_digest",
        label: null,
        size: "large",
      },
      saved_posts_1: {
        instanceId: "saved_posts_1",
        moduleId: "saved_posts",
        label: null,
        size: "large",
      },
    },
  };
}

function getLegacyWidgetLayout(): WidgetLayout {
  const orderRaw =
    getSetting("widget_order") ?? '["youtube","reddit_digest","saved_posts"]';
  const visibilityRaw =
    getSetting("widget_visibility") ??
    '{"youtube":true,"reddit_digest":true,"saved_posts":true}';
  const instancesRaw = getSetting("widget_instances") ?? "{}";

  return {
    widget_order: JSON.parse(orderRaw) as string[],
    widget_visibility: JSON.parse(visibilityRaw) as Record<string, boolean>,
    widget_instances: JSON.parse(instancesRaw) as Record<
      string,
      WidgetInstance
    >,
  };
}

function getDefaultDashboardViewsState(): DashboardViewsState {
  return {
    view_order: ["dashboard_home"],
    views: {
      dashboard_home: {
        id: "dashboard_home",
        name: "Home",
        icon: null,
        layout: getDefaultWidgetLayout(),
      },
    },
  };
}

function getDashboardViewsState(): DashboardViewsState {
  const raw = getSetting(DASHBOARD_VIEWS_SETTING);
  if (raw) {
    return JSON.parse(raw) as DashboardViewsState;
  }

  return {
    view_order: ["dashboard_home"],
    views: {
      dashboard_home: {
        id: "dashboard_home",
        name: "Home",
        icon: null,
        layout: getLegacyWidgetLayout(),
      },
    },
  };
}

function readInstanceConfigForClone(
  prefix: (typeof DASHBOARD_CONFIG_KEY_PREFIXES)[number],
  instanceId: string,
): string | null {
  const specificKey = `${prefix}${instanceId}`;
  const specificValue = getSetting(specificKey);
  if (specificValue !== null) {
    return specificValue;
  }

  const legacyKey = LEGACY_INSTANCE_CONFIG_KEYS[prefix];
  if (!legacyKey) {
    return null;
  }

  return getSetting(legacyKey);
}

function deleteWidgetInstanceConfigs(instanceIds: string[]): void {
  const uniqueIds = Array.from(
    new Set(instanceIds.filter((value) => value.trim().length > 0)),
  );
  for (const instanceId of uniqueIds) {
    for (const prefix of DASHBOARD_CONFIG_KEY_PREFIXES) {
      deleteSetting(`${prefix}${instanceId}`);
    }
  }
}

function cloneWidgetInstanceConfigs(
  cloneOperations: DashboardViewsMutation["cloneInstanceConfigs"],
): void {
  if (!cloneOperations || cloneOperations.length === 0) {
    return;
  }

  for (const operation of cloneOperations) {
    if (!operation.sourceInstanceId || !operation.targetInstanceId) {
      continue;
    }

    for (const prefix of DASHBOARD_CONFIG_KEY_PREFIXES) {
      const value = readInstanceConfigForClone(
        prefix,
        operation.sourceInstanceId,
      );
      if (value !== null) {
        setSetting(`${prefix}${operation.targetInstanceId}`, value);
      }
    }
  }
}

function persistDashboardViewsMutation(mutation: DashboardViewsMutation): void {
  setSetting(DASHBOARD_VIEWS_SETTING, JSON.stringify(mutation.state));
  cloneWidgetInstanceConfigs(mutation.cloneInstanceConfigs);
  deleteWidgetInstanceConfigs(mutation.deleteInstanceIds ?? []);
}

function getDecryptedYouTubeApiKey(): string | null {
  const encrypted = getSetting(YOUTUBE_API_KEY_SETTING);
  if (!encrypted) {
    return null;
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error(
      "Secure credential storage is unavailable on this machine.",
    );
  }
  const raw = Buffer.from(encrypted, "base64");
  return safeStorage.decryptString(raw);
}

async function validateYouTubeApiKey(
  apiKey: string,
): Promise<IpcMutationResult> {
  const params = new URLSearchParams({
    part: "id",
    id: "dQw4w9WgXcQ",
    key: apiKey,
  });
  const { response, text } = await fetchBoundedText(
    `https://www.googleapis.com/youtube/v3/videos?${params.toString()}`,
    {
      timeoutMs: 10_000,
      maxBytes: 256_000,
      maxRedirects: 2,
      validateRedirect: exactHttpsRedirectPolicy("www.googleapis.com"),
    },
  );
  const payload = JSON.parse(text) as { error?: { message?: string } };
  if (!response.ok || payload.error) {
    return {
      ok: false,
      error: payload.error?.message ?? "YouTube API key validation failed.",
    };
  }
  return { ok: true, error: null };
}

async function validateRedditDigestSubreddit(
  subreddit: string,
): Promise<IpcMutationResult> {
  const normalized = subreddit.trim().replace(/^r\//i, "").toLowerCase();
  if (!normalized) {
    return { ok: false, error: "Subreddit name is required." };
  }
  if (!/^[a-z0-9_]+$/i.test(normalized)) {
    return {
      ok: false,
      error: "Subreddits may contain letters, numbers, and underscores only.",
    };
  }

  const params = new URLSearchParams({ t: "week", limit: "1" });
  const response = await fetch(
    `https://www.reddit.com/r/${normalized}/top.json?${params.toString()}`,
    {
      headers: { "User-Agent": "personal-news-digest/1.0" },
    },
  );

  if (!response.ok) {
    return {
      ok: false,
      error:
        response.status === 404
          ? `r/${normalized} was not found.`
          : `Reddit returned HTTP ${response.status} for r/${normalized}.`,
    };
  }

  const payload = (await response.json()) as {
    data?: { children?: Array<unknown> };
  };
  const children = payload.data?.children;
  if (!Array.isArray(children) || children.length === 0) {
    return {
      ok: false,
      error: `r/${normalized} currently returned no top posts for the default digest window.`,
    };
  }

  return { ok: true, error: null };
}

function parseChannelInput(input: string): {
  channelId: string | null;
  query: string | null;
} {
  const trimmed = input.trim();
  if (!trimmed) {
    return { channelId: null, query: null };
  }

  if (/^UC[\w-]{22}$/.test(trimmed)) {
    return { channelId: trimmed, query: null };
  }

  if (/^@[\w.-]+$/.test(trimmed)) {
    return { channelId: null, query: trimmed };
  }

  try {
    const url = new URL(trimmed);
    const pathSegments = url.pathname.split("/").filter(Boolean);
    if (pathSegments.length >= 2 && pathSegments[0] === "channel") {
      const id = pathSegments[1];
      if (/^UC[\w-]{22}$/.test(id)) {
        return { channelId: id, query: null };
      }
    }
    if (pathSegments.length >= 1 && /^@[\w.-]+$/.test(pathSegments[0])) {
      return { channelId: null, query: pathSegments[0] };
    }

    // Accept YouTube URLs even when they are not direct /channel/<id> or /@handle forms.
    if (
      url.hostname.includes("youtube.com") ||
      url.hostname.includes("youtu.be")
    ) {
      return { channelId: null, query: trimmed };
    }
  } catch {
    // Non-URL inputs continue to strict format validation below.
  }

  return { channelId: null, query: null };
}

async function fetchChannelById(
  apiKey: string,
  channelId: string,
): Promise<YtChannel | null> {
  const params = new URLSearchParams({
    part: "snippet",
    id: channelId,
    key: apiKey,
  });
  const { response, text } = await fetchBoundedText(
    `https://www.googleapis.com/youtube/v3/channels?${params.toString()}`,
    {
      timeoutMs: 10_000,
      maxBytes: 512_000,
      maxRedirects: 2,
      validateRedirect: exactHttpsRedirectPolicy("www.googleapis.com"),
    },
  );
  const payload = JSON.parse(text) as {
    items?: Array<{
      id: string;
      snippet: {
        title: string;
        thumbnails?: {
          default?: { url?: string };
          medium?: { url?: string };
          high?: { url?: string };
        };
      };
    }>;
    error?: { message?: string };
  };
  if (!response.ok || payload.error) {
    throw new Error(
      payload.error?.message ??
        "Failed to fetch channel details from YouTube API.",
    );
  }
  const item = payload.items?.[0];
  if (!item) {
    return null;
  }
  const thumb =
    item.snippet.thumbnails?.high?.url ??
    item.snippet.thumbnails?.medium?.url ??
    item.snippet.thumbnails?.default?.url ??
    null;

  return {
    channel_id: item.id,
    name: item.snippet.title,
    thumbnail_url: thumb,
    added_at: Math.floor(Date.now() / 1000),
    enabled: 1,
    sort_order: 0,
    notify_new_videos: 1,
    notify_live_start: 1,
  };
}

async function fetchChannelFromRss(
  channelId: string,
): Promise<YtChannel | null> {
  const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
  const { response, text: xml } = await fetchBoundedText(feedUrl, {
    timeoutMs: 10_000,
    maxBytes: 1_000_000,
    maxRedirects: 3,
    validateRedirect: providerRedirectPolicy(["youtube.com"]),
  });
  if (!response.ok) {
    return null;
  }

  const parsed = xmlParser.parse(xml) as {
    feed?: {
      author?: { name?: string } | Array<{ name?: string }>;
      entry?:
        | {
            "media:group"?: {
              "media:thumbnail"?: { url?: string } | Array<{ url?: string }>;
            };
          }
        | Array<{
            "media:group"?: {
              "media:thumbnail"?: { url?: string } | Array<{ url?: string }>;
            };
          }>;
    };
  };

  const authorRaw = parsed.feed?.author;
  const author = Array.isArray(authorRaw)
    ? authorRaw[0]?.name
    : authorRaw?.name;
  const entriesRaw = parsed.feed?.entry;
  const firstEntry = Array.isArray(entriesRaw) ? entriesRaw[0] : entriesRaw;
  const thumbnailRaw = firstEntry?.["media:group"]?.["media:thumbnail"];
  const thumbnailUrl = Array.isArray(thumbnailRaw)
    ? (thumbnailRaw[0]?.url ?? null)
    : (thumbnailRaw?.url ?? null);

  return {
    channel_id: channelId,
    name: author?.trim() || channelId,
    thumbnail_url: thumbnailUrl,
    added_at: Math.floor(Date.now() / 1000),
    enabled: 1,
    sort_order: 0,
    notify_new_videos: 1,
    notify_live_start: 1,
  };
}

function extractMetaContent(html: string, property: string): string | null {
  const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(
    `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`,
    "i",
  );
  const match = html.match(regex);
  return match?.[1]?.trim() ?? null;
}

function extractChannelIdFromHtml(html: string): {
  channelId: string | null;
  matchedBy: string | null;
} {
  // Priority 1: og:url is always the canonical URL for the page-owner's channel.
  // This is the most reliable signal because it reflects what YouTube set for THIS page,
  // whereas JSON channelId fields can belong to any embedded/recommended channel.
  const ogUrl = extractMetaContent(html, "og:url");
  if (ogUrl) {
    const ogUrlMatch = ogUrl.match(/\/channel\/(UC[\w-]{22})/);
    if (ogUrlMatch?.[1]) {
      return { channelId: ogUrlMatch[1], matchedBy: "og-url" };
    }
  }

  // Priority 2: canonical link href also uniquely identifies the page owner.
  const canonicalMatch = html.match(
    /<link[^>]+rel=["']canonical["'][^>]+href=["']https?:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})["']/i,
  );
  if (canonicalMatch?.[1]) {
    return {
      channelId: canonicalMatch[1],
      matchedBy: "canonical-link-channel",
    };
  }

  // Priority 3: JSON patterns — less precise because these can match channels
  // referenced anywhere on the page (sidebar, recommendations, embeds, etc.).
  const fallbackPatterns: Array<{ key: string; regex: RegExp }> = [
    { key: "channelId-json", regex: /"channelId"\s*:\s*"(UC[\w-]{22})"/ },
    {
      key: "channelId-escaped-json",
      regex: /channelId\\":\\"(UC[\w-]{22})\\"/,
    },
    { key: "channel-url-fragment", regex: /\/channel\/(UC[\w-]{22})/ },
  ];

  for (const pattern of fallbackPatterns) {
    const match = html.match(pattern.regex);
    if (match?.[1]) {
      return { channelId: match[1], matchedBy: pattern.key };
    }
  }

  return { channelId: null, matchedBy: null };
}

async function resolveChannelIdFromPage(url: string): Promise<{
  channelId: string | null;
  title: string | null;
  thumbnailUrl: string | null;
}> {
  logYouTubeResolveDebug("resolveChannelIdFromPage:start", { url });
  const initialUrl = new URL(url);
  const allowedYoutubeDomains = ["youtube.com", "youtu.be"];
  if (!isProviderHost(initialUrl, allowedYoutubeDomains)) {
    return { channelId: null, title: null, thumbnailUrl: null };
  }
  const { response, text: html } = await fetchBoundedText(url, {
    timeoutMs: 12_000,
    maxBytes: 2_000_000,
    maxRedirects: 4,
    validateRedirect: providerRedirectPolicy(allowedYoutubeDomains),
  });
  logYouTubeResolveDebug("resolveChannelIdFromPage:response", {
    url,
    ok: response.ok,
    status: response.status,
  });
  if (!response.ok) {
    return { channelId: null, title: null, thumbnailUrl: null };
  }
  const extracted = extractChannelIdFromHtml(html);
  const channelId = extracted.channelId;
  const title = extractMetaContent(html, "og:title");
  const thumbnailUrl = extractMetaContent(html, "og:image");

  logYouTubeResolveDebug("resolveChannelIdFromPage:parsed", {
    url,
    hasChannelId: Boolean(channelId),
    channelId,
    matchedBy: extracted.matchedBy,
    title,
    hasThumbnailUrl: Boolean(thumbnailUrl),
  });

  return { channelId, title, thumbnailUrl };
}

async function resolveChannelWithoutApiKey(
  input: string,
  parsed: { channelId: string | null; query: string | null },
): Promise<YtChannel> {
  logYouTubeResolveDebug("resolveWithoutApiKey:start", {
    input,
    parsedChannelId: parsed.channelId,
    parsedQuery: parsed.query,
  });
  if (parsed.channelId) {
    const found = await fetchChannelFromRss(parsed.channelId);
    logYouTubeResolveDebug("resolveWithoutApiKey:channelIdPath", {
      parsedChannelId: parsed.channelId,
      rssFound: Boolean(found),
    });
    if (!found) {
      throw new Error(
        "Could not load channel feed. Verify the channel ID and try again.",
      );
    }
    return found;
  }

  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error(
      "Enter a channel ID, @handle, or full YouTube channel URL.",
    );
  }

  let candidateUrl: string | null = null;
  if (trimmed.startsWith("@")) {
    candidateUrl = `https://www.youtube.com/${trimmed}`;
  } else {
    try {
      const parsedUrl = new URL(trimmed);
      if (
        parsedUrl.hostname.includes("youtube.com") ||
        parsedUrl.hostname.includes("youtu.be")
      ) {
        candidateUrl = parsedUrl.toString();
      }
    } catch {
      candidateUrl = null;
    }
  }

  if (!candidateUrl) {
    logYouTubeResolveDebug("resolveWithoutApiKey:noCandidateUrl", { input });
    throw new Error(
      "Enter a channel ID, @handle, or full YouTube channel URL.",
    );
  }

  logYouTubeResolveDebug("resolveWithoutApiKey:candidateUrl", { candidateUrl });

  const pageResolved = await resolveChannelIdFromPage(candidateUrl);
  logYouTubeResolveDebug("resolveWithoutApiKey:pageResolved", {
    candidateUrl,
    channelId: pageResolved.channelId,
    title: pageResolved.title,
  });
  if (!pageResolved.channelId) {
    throw new Error(
      "Could not resolve a channel from that URL. Use a channel ID, @handle, or channel URL.",
    );
  }

  const fromRss = await fetchChannelFromRss(pageResolved.channelId);
  logYouTubeResolveDebug("resolveWithoutApiKey:rssFromPage", {
    channelId: pageResolved.channelId,
    rssFound: Boolean(fromRss),
  });
  if (!fromRss) {
    return {
      channel_id: pageResolved.channelId,
      name: pageResolved.title || pageResolved.channelId,
      thumbnail_url: pageResolved.thumbnailUrl,
      added_at: Math.floor(Date.now() / 1000),
      enabled: 1,
      sort_order: 0,
      notify_new_videos: 1,
      notify_live_start: 1,
    };
  }

  return {
    ...fromRss,
    name:
      fromRss.name === fromRss.channel_id
        ? pageResolved.title || fromRss.name
        : fromRss.name,
    thumbnail_url: fromRss.thumbnail_url || pageResolved.thumbnailUrl,
  };
}

async function resolveChannelFromInput(input: string): Promise<YtChannel> {
  const parsed = parseChannelInput(input);
  logYouTubeResolveDebug("resolveFromInput:start", {
    input,
    parsedChannelId: parsed.channelId,
    parsedQuery: parsed.query,
  });
  if (!parsed.channelId && !parsed.query) {
    logYouTubeResolveDebug("resolveFromInput:rejectedInputFormat", { input });
    throw new Error(
      "Enter a channel ID, @handle, or full YouTube channel URL.",
    );
  }

  let apiKey: string | null = null;
  try {
    apiKey = getDecryptedYouTubeApiKey();
  } catch {
    apiKey = null;
  }

  logYouTubeResolveDebug("resolveFromInput:apiKeyStatus", {
    hasApiKey: Boolean(apiKey),
  });

  if (!apiKey) {
    return resolveChannelWithoutApiKey(input, parsed);
  }

  if (parsed.channelId) {
    const found = await fetchChannelById(apiKey, parsed.channelId);
    logYouTubeResolveDebug("resolveFromInput:channelIdPath", {
      channelId: parsed.channelId,
      apiFound: Boolean(found),
    });
    if (!found) {
      const rssFound = await fetchChannelFromRss(parsed.channelId);
      logYouTubeResolveDebug("resolveFromInput:channelIdPathRssFallback", {
        channelId: parsed.channelId,
        rssFound: Boolean(rssFound),
      });
      if (!rssFound) {
        throw new Error("No channel found for that channel ID.");
      }
      return rssFound;
    }
    return found;
  }

  const trimmed = input.trim();
  let candidateUrl: string | null = null;
  if (parsed.query?.startsWith("@")) {
    candidateUrl = `https://www.youtube.com/${parsed.query}`;
  } else {
    try {
      const parsedUrl = new URL(trimmed);
      if (
        parsedUrl.hostname.includes("youtube.com") ||
        parsedUrl.hostname.includes("youtu.be")
      ) {
        candidateUrl = parsedUrl.toString();
      }
    } catch {
      candidateUrl = null;
    }
  }

  if (!candidateUrl) {
    logYouTubeResolveDebug("resolveFromInput:noCandidateUrl", {
      input,
      parsedQuery: parsed.query,
    });
    throw new Error(
      "Enter a channel ID, @handle, or full YouTube channel URL.",
    );
  }

  logYouTubeResolveDebug("resolveFromInput:candidateUrl", { candidateUrl });

  const pageResolved = await resolveChannelIdFromPage(candidateUrl);
  logYouTubeResolveDebug("resolveFromInput:pageResolved", {
    candidateUrl,
    channelId: pageResolved.channelId,
    title: pageResolved.title,
  });
  if (!pageResolved.channelId) {
    throw new Error(
      "Could not resolve a channel from that URL. Use a channel ID, @handle, or channel URL.",
    );
  }

  const found = await fetchChannelById(apiKey, pageResolved.channelId);
  logYouTubeResolveDebug("resolveFromInput:apiFetchByResolvedId", {
    channelId: pageResolved.channelId,
    apiFound: Boolean(found),
  });
  if (found) {
    return found;
  }

  const fromRss = await fetchChannelFromRss(pageResolved.channelId);
  logYouTubeResolveDebug("resolveFromInput:rssFallbackByResolvedId", {
    channelId: pageResolved.channelId,
    rssFound: Boolean(fromRss),
  });
  if (fromRss) {
    return {
      ...fromRss,
      name:
        fromRss.name === fromRss.channel_id
          ? pageResolved.title || fromRss.name
          : fromRss.name,
      thumbnail_url: fromRss.thumbnail_url || pageResolved.thumbnailUrl,
    };
  }

  return {
    channel_id: pageResolved.channelId,
    name: pageResolved.title || pageResolved.channelId,
    thumbnail_url: pageResolved.thumbnailUrl,
    added_at: Math.floor(Date.now() / 1000),
    enabled: 1,
    sort_order: 0,
    notify_new_videos: 1,
    notify_live_start: 1,
  };
}

interface ScheduleDef {
  type:
    "on_app_start" | "interval" | "daily" | "weekly" | "monthly" | "fixed_time";
  minutes?: number;
  run_on_app_start?: boolean;
  hour?: number;
  minute?: number;
  days_of_week?: number[];
  day_of_month?: number;
}

function normalizeDaysOfWeek(input: number[] | undefined): number[] {
  const source = Array.isArray(input) ? input : [];
  const unique = new Set<number>();
  for (const value of source) {
    const day = Math.floor(value);
    if (Number.isFinite(day) && day >= 0 && day <= 6) {
      unique.add(day);
    }
  }
  return [...unique].sort((a, b) => a - b);
}

function getNormalizedTime(
  input: ScriptScheduleInput,
):
  | { hour: number; minute: number; error: null }
  | { hour: null; minute: null; error: string } {
  const hour = Math.floor(input.hour ?? -1);
  const minute = Math.floor(input.minute ?? -1);
  if (!Number.isFinite(hour) || hour < 0 || hour > 23) {
    return {
      hour: null,
      minute: null,
      error: "Hour must be between 0 and 23.",
    };
  }
  if (!Number.isFinite(minute) || minute < 0 || minute > 59) {
    return {
      hour: null,
      minute: null,
      error: "Minute must be between 0 and 59.",
    };
  }
  return { hour, minute, error: null };
}

function normalizeScriptSchedule(input: ScriptScheduleInput): {
  scheduleJson: string | null;
  isManual: boolean;
  error: string | null;
} {
  if (input.type === "manual") {
    return { scheduleJson: null, isManual: true, error: null };
  }

  if (input.type === "on_app_start") {
    return {
      scheduleJson: JSON.stringify({
        type: "on_app_start" satisfies ScheduleDef["type"],
      }),
      isManual: false,
      error: null,
    };
  }

  if (input.type === "interval") {
    const minutes = Math.floor(input.minutes ?? 0);
    const runOnAppStart = Boolean(input.runOnAppStart);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) {
      return {
        scheduleJson: null,
        isManual: false,
        error: "Interval minutes must be between 1 and 1440.",
      };
    }
    return {
      scheduleJson: JSON.stringify({
        type: "interval" satisfies ScheduleDef["type"],
        minutes,
        run_on_app_start: runOnAppStart,
      }),
      isManual: false,
      error: null,
    };
  }

  if (input.type === "fixed_time" || input.type === "daily") {
    const time = getNormalizedTime(input);
    if (time.error) {
      return { scheduleJson: null, isManual: false, error: time.error };
    }
    return {
      scheduleJson: JSON.stringify({
        type: "daily" satisfies ScheduleDef["type"],
        hour: time.hour,
        minute: time.minute,
      }),
      isManual: false,
      error: null,
    };
  }

  if (input.type === "weekly") {
    const time = getNormalizedTime(input);
    if (time.error) {
      return { scheduleJson: null, isManual: false, error: time.error };
    }
    const days = normalizeDaysOfWeek(input.daysOfWeek);
    if (days.length === 0) {
      return {
        scheduleJson: null,
        isManual: false,
        error: "Select at least one day of week.",
      };
    }
    return {
      scheduleJson: JSON.stringify({
        type: "weekly" satisfies ScheduleDef["type"],
        hour: time.hour,
        minute: time.minute,
        days_of_week: days,
      }),
      isManual: false,
      error: null,
    };
  }

  if (input.type === "monthly") {
    const time = getNormalizedTime(input);
    if (time.error) {
      return { scheduleJson: null, isManual: false, error: time.error };
    }
    const dayOfMonth = Math.floor(input.dayOfMonth ?? 1);
    if (!Number.isFinite(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
      return {
        scheduleJson: null,
        isManual: false,
        error: "Day of month must be between 1 and 31.",
      };
    }
    return {
      scheduleJson: JSON.stringify({
        type: "monthly" satisfies ScheduleDef["type"],
        hour: time.hour,
        minute: time.minute,
        day_of_month: dayOfMonth,
      }),
      isManual: false,
      error: null,
    };
  }

  return {
    scheduleJson: null,
    isManual: false,
    error: "Unsupported schedule type.",
  };
}

function computeIsStale(
  schedule: string | null,
  lastSuccessFinishedAt: number | null,
  now: number,
): boolean {
  if (!schedule) return false;
  if (lastSuccessFinishedAt === null) return false;
  let def: ScheduleDef;
  try {
    def = JSON.parse(schedule) as ScheduleDef;
  } catch {
    return false;
  }
  if (def.type === "interval" && def.minutes) {
    return now - lastSuccessFinishedAt > def.minutes * 60 * 2;
  }
  if (def.type === "fixed_time" || def.type === "daily") {
    return now - lastSuccessFinishedAt > 25 * 3600;
  }
  if (def.type === "weekly") {
    return now - lastSuccessFinishedAt > 8 * 24 * 3600;
  }
  if (def.type === "monthly") {
    return now - lastSuccessFinishedAt > 40 * 24 * 3600;
  }
  return false;
}

function normalizeYouTubeVideosFilterOptions(
  options: YouTubeVideosFilterOptions | undefined,
): Required<Pick<YouTubeVideosFilterOptions, "sortDir" | "limit" | "offset">> &
  Pick<YouTubeVideosFilterOptions, "channelId" | "search" | "hideWatched"> & {
    mediaTypes: MediaType[];
  } {
  const validMediaTypes = new Set<MediaType>([
    "video",
    "short",
    "upcoming_stream",
    "live",
  ]);
  const normalizedMediaTypes = Array.isArray(options?.mediaTypes)
    ? options.mediaTypes.filter((mediaType): mediaType is MediaType =>
        validMediaTypes.has(mediaType),
      )
    : [];

  const rawSortDir = options?.sortDir === "asc" ? "asc" : "desc";
  const rawLimit = Number.isFinite(options?.limit)
    ? Math.floor(options?.limit ?? 50)
    : 50;
  const rawOffset = Number.isFinite(options?.offset)
    ? Math.floor(options?.offset ?? 0)
    : 0;

  return {
    channelId: options?.channelId?.trim() || undefined,
    search: options?.search?.trim() || undefined,
    hideWatched: options?.hideWatched === true,
    mediaTypes: normalizedMediaTypes,
    sortDir: rawSortDir,
    limit: Math.min(Math.max(rawLimit, 1), 200),
    offset: Math.max(rawOffset, 0),
  };
}

const YOUTUBE_EFFECTIVE_MEDIA_TYPE_SQL = `CASE
  WHEN broadcast_status = 'live' THEN 'live'
  WHEN broadcast_status = 'upcoming' THEN 'upcoming_stream'
  WHEN is_livestream = 1 THEN 'live'
  WHEN media_type IS NOT NULL THEN media_type
  WHEN duration_sec IS NOT NULL AND duration_sec <= 60 THEN 'short'
  ELSE 'video'
END`;

const YOUTUBE_SORT_TIME_SQL = `CASE
  WHEN broadcast_status = 'upcoming' THEN COALESCE(scheduled_start, published_at)
  WHEN broadcast_status = 'live' THEN COALESCE(actual_start_time, scheduled_start, published_at)
  WHEN is_livestream = 1 THEN COALESCE(actual_end_time, actual_start_time, published_at)
  ELSE published_at
END`;

function parseThemeTokens(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) {
    return null;
  }

  const tokens: Record<string, string> = {};
  for (const [key, tokenValue] of entries) {
    if (!THEME_TOKEN_KEY_PATTERN.test(key)) {
      return null;
    }
    if (typeof tokenValue !== "string" || tokenValue.trim().length === 0) {
      return null;
    }
    tokens[key] = tokenValue.trim();
  }

  return tokens;
}

function slugifyThemeId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug : "theme";
}

function getUniqueThemeId(baseId: string): string {
  const db = getDb();
  let candidate = baseId;
  let suffix = 2;

  while (BUILT_IN_THEME_IDS.has(candidate)) {
    candidate = `${baseId}-${suffix}`;
    suffix += 1;
  }

  while (db.prepare("SELECT 1 FROM themes WHERE id = ?").get(candidate)) {
    candidate = `${baseId}-${suffix}`;
    suffix += 1;
  }

  return candidate;
}

function parseThemeRow(row: {
  id: string;
  name: string;
  tokens: string;
  created_at: number;
}): ThemeRow {
  return {
    id: row.id,
    name: row.name,
    tokens: JSON.parse(row.tokens) as Record<string, string>,
    created_at: row.created_at,
  };
}

function getCurrentThemeInfo(): ThemeInfo {
  const id = getSetting("active_theme_id") ?? "system";
  if (!BUILT_IN_THEME_IDS.has(id)) {
    const db = getDb();
    const row = db.prepare("SELECT tokens FROM themes WHERE id = ?").get(id) as
      { tokens: string } | undefined;
    if (row) {
      try {
        const parsed = JSON.parse(row.tokens) as unknown;
        const tokens = parseThemeTokens(parsed);
        if (tokens) {
          return { id, tokens };
        }
      } catch {}
    }
  }
  return { id, tokens: null };
}

export function registerIpcHandlers(): void {
  initSyncBridge();
  ipcMain.handle(IPC.SYNC_CANCEL, (_event, args: unknown) => {
    const keys =
      args && typeof args === "object" && "keys" in args
        ? (args as { keys?: unknown }).keys
        : undefined;
    if (!Array.isArray(keys) || keys.length > 16 || !keys.every(isSyncKey)) {
      return { ok: false, error: "Invalid sync keys.", cancelledKeys: [] };
    }
    return {
      ok: true,
      error: null,
      cancelledKeys: syncRegistry.cancelMany(keys as SyncKey[]),
    };
  });
  ipcMain.handle(IPC.SYNC_GET_STATE, () => syncRegistry.getSnapshot());
  registerSportsIpcHandlers(guardedIpcMain);

  function getSenderWindowOrThrow(sender: Electron.WebContents): BrowserWindow {
    const window = BrowserWindow.fromWebContents(sender);
    if (!window) {
      throw new Error("Window not found.");
    }
    return window;
  }

  const emitDevTestDataUpdated = (): void => {
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send(IPC.DEV_TEST_DATA_UPDATED);
      win.webContents.send(IPC.REDDIT_UPDATED);
      win.webContents.send(IPC.WEATHER_UPDATED);
      for (const sport of SPORTS_FIXTURE_SPORTS)
        win.webContents.send(IPC.SPORTS_DATA_UPDATED, {
          sport,
          ok: true,
          error: null,
        });
      win.webContents.send(IPC.ASTRONOMY_UPDATED, {
        locationIds: [WEATHER_FIXTURE_LOCATION_ID],
        ok: true,
      });
      win.webContents.send(IPC.YOUTUBE_UPDATED);
    }
  };

  ipcMain.handle(IPC.DEV_TEST_DATA_GET_STATUS, (): DevTestDataStatus =>
    getDevTestDataStatus(getDb(), !app.isPackaged),
  );

  ipcMain.handle(
    IPC.DEV_TEST_DATA_UPDATE,
    createDevTestDataMutationHandler(
      () => app.isPackaged,
      () => {
        updateDevTestData();
        emitDevTestDataUpdated();
      },
    ),
  );
  ipcMain.handle(
    IPC.DEV_TEST_DATA_RESET,
    createDevTestDataMutationHandler(
      () => app.isPackaged,
      () => {
        resetDevTestData();
        emitDevTestDataUpdated();
      },
    ),
  );

  ipcMain.handle(
    IPC.DEV_TEST_DATA_SEED,
    createDevTestDataMutationHandler(
      () => app.isPackaged,
      () => {
        seedDevTestData();
        emitDevTestDataUpdated();
      },
    ),
  );

  ipcMain.handle(
    IPC.DEV_TEST_DATA_CLEAR,
    createDevTestDataMutationHandler(
      () => app.isPackaged,
      () => {
        clearDevTestData();
        emitDevTestDataUpdated();
      },
    ),
  );

  ipcMain.on(IPC.SETTINGS_GET_THEME_SYNC, (event): void => {
    event.returnValue = getCurrentThemeInfo();
  });

  ipcMain.on(IPC.SETTINGS_GET_SIDEBAR_CONFIG_SYNC, (event): void => {
    const raw = getSetting(SIDEBAR_CONFIG_SETTING);
    if (!raw) {
      event.returnValue = DEFAULT_SIDEBAR_CONFIG;
      return;
    }

    try {
      event.returnValue = normalizeSidebarConfig(JSON.parse(raw));
    } catch {
      event.returnValue = DEFAULT_SIDEBAR_CONFIG;
    }
  });

  function emitUpdateStatus(event: UpdateStatusEvent): void {
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send(IPC.UPDATES_STATUS, event);
    }
  }

  ipcMain.handle(IPC.WINDOW_MINIMIZE, (event): void => {
    getSenderWindowOrThrow(event.sender).minimize();
  });

  ipcMain.handle(IPC.WINDOW_TOGGLE_MAXIMIZE, (event): void => {
    const window = getSenderWindowOrThrow(event.sender);
    if (window.isFullScreen()) {
      window.setFullScreen(false);
      return;
    }
    if (window.isMaximized()) {
      window.unmaximize();
      return;
    }
    window.maximize();
  });

  ipcMain.handle(IPC.WINDOW_CLOSE, (event): void => {
    getSenderWindowOrThrow(event.sender).close();
  });

  ipcMain.handle(IPC.WINDOW_GET_STATE, (event): WindowState => {
    const window = getSenderWindowOrThrow(event.sender);
    return {
      platform: getDesktopPlatform(),
      isMaximized: window.isMaximized(),
      isFullScreen: window.isFullScreen(),
    };
  });

  setUpdateStatusListener(emitUpdateStatus);

  // Wire script output emitter
  function emitScriptsOutput(chunk: ScriptOutputChunk): void {
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send(IPC.SCRIPTS_OUTPUT, chunk);
    }
  }
  function emitScriptsUpdated(): void {
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send(IPC.SCRIPTS_UPDATED);
    }
  }
  function emitScriptsRunComplete(event: ScriptRunCompleteEvent): void {
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send(IPC.SCRIPTS_RUN_COMPLETE, event);
    }
  }
  setScriptEmitters(
    emitScriptsOutput,
    emitScriptsUpdated,
    emitScriptsRunComplete,
    emitRedditUpdated,
  );

  // youtube:getChannels
  ipcMain.handle(IPC.YOUTUBE_GET_CHANNELS, (): YtChannel[] => {
    const db = getDb();
    return db
      .prepare("SELECT * FROM yt_channels ORDER BY sort_order")
      .all() as YtChannel[];
  });

  // youtube:getVideos
  ipcMain.handle(
    IPC.YOUTUBE_GET_VIDEOS,
    (_event, channelId: string): YtVideo[] => {
      const db = getDb();
      return db
        .prepare(
          `SELECT *
         FROM yt_videos
         WHERE channel_id = ?
         ORDER BY ${YOUTUBE_SORT_TIME_SQL} DESC, published_at DESC
         LIMIT 15`,
        )
        .all(channelId) as YtVideo[];
    },
  );

  // youtube:getVideosFiltered
  ipcMain.handle(
    IPC.YOUTUBE_GET_VIDEOS_FILTERED,
    (
      _event,
      options?: YouTubeVideosFilterOptions,
    ): YouTubeVideosFilterResult => {
      const db = getDb();
      const normalized = normalizeYouTubeVideosFilterOptions(options);
      const whereClauses: string[] = [];
      const whereParams: Array<string> = [];

      if (normalized.channelId) {
        whereClauses.push("channel_id = ?");
        whereParams.push(normalized.channelId);
      }

      if (normalized.mediaTypes.length > 0) {
        const placeholders = normalized.mediaTypes.map(() => "?").join(", ");
        whereClauses.push(
          `${YOUTUBE_EFFECTIVE_MEDIA_TYPE_SQL} IN (${placeholders})`,
        );
        whereParams.push(...normalized.mediaTypes);
      }

      if (normalized.search) {
        whereClauses.push("LOWER(title) LIKE ?");
        whereParams.push(`%${normalized.search.toLowerCase()}%`);
      }

      if (normalized.hideWatched) {
        whereClauses.push("watched_at IS NULL");
      }

      const whereSql =
        whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";
      const orderSql = normalized.sortDir === "asc" ? "ASC" : "DESC";

      const totalRow = db
        .prepare(`SELECT COUNT(*) AS total FROM yt_videos ${whereSql}`)
        .get(...whereParams) as { total: number };

      const videos = db
        .prepare(
          `SELECT *
           FROM yt_videos
           ${whereSql}
           ORDER BY ${YOUTUBE_SORT_TIME_SQL} ${orderSql}, published_at ${orderSql}
           LIMIT ? OFFSET ?`,
        )
        .all(...whereParams, normalized.limit, normalized.offset) as YtVideo[];

      return {
        videos,
        total: totalRow.total,
      };
    },
  );

  // youtube:setChannelEnabled
  ipcMain.handle(
    IPC.YOUTUBE_SET_CHANNEL_ENABLED,
    (_event, channelId: string, enabled: boolean): IpcMutationResult => {
      const db = getDb();
      const result = db
        .prepare("UPDATE yt_channels SET enabled = ? WHERE channel_id = ?")
        .run(enabled ? 1 : 0, channelId);
      if (result.changes === 0) {
        return { ok: false, error: "Channel not found." };
      }
      emitYoutubeUpdated();
      return { ok: true, error: null };
    },
  );

  // youtube:addChannel
  ipcMain.handle(
    IPC.YOUTUBE_ADD_CHANNEL,
    async (_event, input: string): Promise<IpcMutationResult> => {
      logYouTubeResolveDebug("ipc:addChannel:start", { input });
      try {
        const channel = await resolveChannelFromInput(input);
        logYouTubeResolveDebug("ipc:addChannel:resolved", {
          input,
          channelId: channel.channel_id,
          channelName: channel.name,
        });
        const db = getDb();
        const existing = db
          .prepare("SELECT channel_id FROM yt_channels WHERE channel_id = ?")
          .get(channel.channel_id) as { channel_id: string } | undefined;
        const temporaryThumbnail = buildTemporaryChannelThumbnail(
          channel.channel_id,
          channel.name,
        );

        if (existing) {
          db.prepare(
            "UPDATE yt_channels SET name = ?, thumbnail_url = ? WHERE channel_id = ?",
          ).run(channel.name, temporaryThumbnail, channel.channel_id);
        } else {
          const row = db
            .prepare(
              "SELECT COALESCE(MAX(sort_order), -1) AS max_sort FROM yt_channels",
            )
            .get() as {
            max_sort: number;
          };
          db.prepare(
            `INSERT INTO yt_channels (channel_id, name, thumbnail_url, added_at, enabled, sort_order)
           VALUES (?, ?, ?, ?, ?, ?)`,
          ).run(
            channel.channel_id,
            channel.name,
            temporaryThumbnail,
            channel.added_at,
            channel.enabled,
            row.max_sort + 1,
          );
        }

        emitYoutubeUpdated();
        logYouTubeResolveDebug("ipc:addChannel:success", {
          channelId: channel.channel_id,
          existed: Boolean(existing),
        });
        return { ok: true, error: null };
      } catch (error) {
        logYouTubeResolveDebug("ipc:addChannel:error", {
          input,
          error: error instanceof Error ? error.message : String(error),
        });
        return {
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : "Failed to add YouTube channel.",
        };
      }
    },
  );

  // youtube:removeChannel
  ipcMain.handle(
    IPC.YOUTUBE_REMOVE_CHANNEL,
    (_event, channelId: string): IpcMutationResult => {
      const db = getDb();
      const result = db
        .prepare("DELETE FROM yt_channels WHERE channel_id = ?")
        .run(channelId);
      if (result.changes === 0) {
        return { ok: false, error: "Channel not found." };
      }
      emitYoutubeUpdated();
      return { ok: true, error: null };
    },
  );

  // youtube:pollNow
  ipcMain.handle(
    IPC.YOUTUBE_POLL_NOW,
    async (): Promise<
      IpcMutationResult & import("../../shared/sync").SyncCancelFields
    > => {
      try {
        const outcome = await triggerYouTubePollNow();
        return { ok: true, error: null, ...cancelFields(outcome) };
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : "Failed to poll YouTube RSS feeds.",
        };
      }
    },
  );

  // youtube:clearVideosCache
  ipcMain.handle(
    IPC.YOUTUBE_CLEAR_VIDEOS_CACHE,
    (): YouTubeCacheClearResult => {
      const db = getDb();
      const result = db.prepare("DELETE FROM yt_videos").run();
      emitYoutubeUpdated();
      return { ok: true, error: null, deletedCount: result.changes };
    },
  );

  // youtube:setVideoWatched
  ipcMain.handle(
    IPC.YOUTUBE_SET_VIDEO_WATCHED,
    (_event, videoId: string, watched: boolean): IpcMutationResult => {
      const db = getDb();
      const watchedAt = watched ? Math.floor(Date.now() / 1000) : null;
      const result = db
        .prepare("UPDATE yt_videos SET watched_at = ? WHERE video_id = ?")
        .run(watchedAt, videoId);
      if (result.changes === 0) {
        return { ok: false, error: "Video not found." };
      }

      emitYoutubeVideoWatchedChanged({ videoId, watchedAt });
      return { ok: true, error: null };
    },
  );

  // youtube:markChannelWatched
  ipcMain.handle(
    IPC.YOUTUBE_MARK_CHANNEL_WATCHED,
    (_event, channelId: string): IpcMutationResult => {
      const db = getDb();
      const watchedAt = Math.floor(Date.now() / 1000);
      db.prepare(
        "UPDATE yt_videos SET watched_at = ? WHERE channel_id = ? AND watched_at IS NULL",
      ).run(watchedAt, channelId);
      emitYoutubeUpdated();
      return { ok: true, error: null };
    },
  );

  // reddit:getDigestPosts
  ipcMain.handle(
    IPC.REDDIT_GET_DIGEST_POSTS,
    (_event, options?: RedditDigestPostsRequest): DigestPost[] => {
      const db = getDb();
      const { whereClause, params } = buildDigestWhereClause(options);
      return db
        .prepare(
          `SELECT * FROM reddit_digest_posts ${whereClause} ORDER BY week_start_date DESC, fetched_at DESC`,
        )
        .all(...params) as DigestPost[];
    },
  );

  // reddit:setDigestPostViewed
  ipcMain.handle(
    IPC.REDDIT_SET_DIGEST_POST_VIEWED,
    (
      _event,
      postId: string,
      weekStartDate: string,
      viewed: boolean,
    ): IpcMutationResult => {
      const db = getDb();
      const viewedAt = viewed ? Math.floor(Date.now() / 1000) : null;
      const result = db
        .prepare(
          "UPDATE reddit_digest_posts SET viewed_at = ? WHERE post_id = ? AND week_start_date = ?",
        )
        .run(viewedAt, postId, weekStartDate);
      if (result.changes === 0) {
        return { ok: false, error: "Post not found." };
      }
      emitDigestViewedChanged({
        post_id: postId,
        week_start_date: weekStartDate,
        viewed_at: viewedAt,
      });
      return { ok: true, error: null };
    },
  );

  // reddit:bulkSetDigestViewed
  ipcMain.handle(
    IPC.REDDIT_BULK_SET_DIGEST_VIEWED,
    (
      _event,
      options: RedditDigestBulkSetViewedRequest,
    ): { ok: boolean; error: string | null; updatedCount: number } => {
      const db = getDb();
      const viewedAt = options.viewed ? Math.floor(Date.now() / 1000) : null;
      const { whereClause, params } = buildDigestWhereClause(options);
      const stateClause = options.viewed
        ? "viewed_at IS NULL"
        : "viewed_at IS NOT NULL";
      const mergeWhere = whereClause
        ? `${whereClause} AND ${stateClause}`
        : `WHERE ${stateClause}`;
      const result = db
        .prepare(`UPDATE reddit_digest_posts SET viewed_at = ? ${mergeWhere}`)
        .run(viewedAt, ...params);
      emitRedditUpdated();
      return { ok: true, error: null, updatedCount: result.changes };
    },
  );

  // reddit:getDigestViewedAnalytics
  ipcMain.handle(
    IPC.REDDIT_GET_DIGEST_VIEWED_ANALYTICS,
    (_event, options?: RedditDigestViewedAnalyticsRequest): ViewedAnalytics => {
      const db = getDb();
      const { whereClause, params } = buildDigestWhereClause(options);

      const totals = db
        .prepare(
          `SELECT
             COUNT(*) AS total,
             SUM(CASE WHEN viewed_at IS NOT NULL THEN 1 ELSE 0 END) AS viewed
           FROM reddit_digest_posts ${whereClause}`,
        )
        .get(...params) as { total: number; viewed: number | null };

      const trend = db
        .prepare(
          `SELECT date(viewed_at, 'unixepoch') AS day, COUNT(*) AS viewed_count
           FROM reddit_digest_posts
           ${whereClause ? `${whereClause} AND viewed_at IS NOT NULL` : "WHERE viewed_at IS NOT NULL"}
           AND viewed_at >= strftime('%s', 'now', '-6 days')
           GROUP BY day
           ORDER BY day ASC`,
        )
        .all(...params) as Array<{ day: string; viewed_count: number }>;

      return buildViewedAnalytics(totals.total ?? 0, totals.viewed ?? 0, trend);
    },
  );

  // reddit:getDigestWeeks
  ipcMain.handle(IPC.REDDIT_GET_DIGEST_WEEKS, (): DigestWeekSummary[] => {
    const db = getDb();
    return db
      .prepare(
        `SELECT week_start_date, COUNT(*) AS post_count
         FROM reddit_digest_posts
         GROUP BY week_start_date
         ORDER BY week_start_date DESC`,
      )
      .all() as DigestWeekSummary[];
  });

  // reddit:pruneDigestPosts
  ipcMain.handle(
    IPC.REDDIT_PRUNE_DIGEST_POSTS,
    (
      _event,
      options?: PruneDigestOptions,
    ): { ok: boolean; error: string | null; deletedCount: number } => {
      const db = getDb();

      if (options?.delete_week) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(options.delete_week)) {
          return {
            ok: false,
            error: "Invalid week_start_date.",
            deletedCount: 0,
          };
        }
        const result = db
          .prepare("DELETE FROM reddit_digest_posts WHERE week_start_date = ?")
          .run(options.delete_week);
        emitRedditUpdated();
        return { ok: true, error: null, deletedCount: result.changes };
      }

      if (typeof options?.keep_weeks === "number") {
        const keepWeeks = Math.floor(options.keep_weeks);
        if (!Number.isFinite(keepWeeks) || keepWeeks < 1) {
          return {
            ok: false,
            error: "keep_weeks must be at least 1.",
            deletedCount: 0,
          };
        }

        const weeks = db
          .prepare(
            `SELECT DISTINCT week_start_date
             FROM reddit_digest_posts
             ORDER BY week_start_date DESC`,
          )
          .all() as Array<{ week_start_date: string }>;

        if (weeks.length <= keepWeeks) {
          return { ok: true, error: null, deletedCount: 0 };
        }

        const weeksToKeep = weeks
          .slice(0, keepWeeks)
          .map((row) => row.week_start_date);
        const placeholders = weeksToKeep.map(() => "?").join(", ");
        const result = db
          .prepare(
            `DELETE FROM reddit_digest_posts WHERE week_start_date NOT IN (${placeholders})`,
          )
          .run(...weeksToKeep);
        emitRedditUpdated();
        return { ok: true, error: null, deletedCount: result.changes };
      }

      return {
        ok: false,
        error: "No prune operation was specified.",
        deletedCount: 0,
      };
    },
  );

  // reddit:getSavedPostsSummary
  ipcMain.handle(IPC.REDDIT_GET_SAVED_POSTS_SUMMARY, (): SavedPostSummary[] => {
    const db = getDb();
    return db
      .prepare(
        "SELECT post_id, title, permalink, subreddit, source, saved_at FROM saved_posts ORDER BY saved_at DESC LIMIT 5",
      )
      .all() as SavedPostSummary[];
  });

  // reddit:getSavedPosts
  ipcMain.handle(
    IPC.REDDIT_GET_SAVED_POSTS,
    (
      _event,
      options?: {
        search?: string;
        subreddit?: string;
        subreddit_filter?: string[];
        tag?: string;
        tag_filter?: string[];
        no_tags_only?: boolean;
        source_filter?: string[];
        hide_viewed?: boolean;
        sort_by?: "saved_at" | "score";
        sort_dir?: "asc" | "desc";
        limit?: number;
        offset?: number;
      },
    ): { posts: SavedPost[]; total: number } => {
      const db = getDb();
      const subredditFilter =
        options?.subreddit_filter ??
        (options?.subreddit ? [options.subreddit] : undefined);
      const tagFilter =
        options?.tag_filter ?? (options?.tag ? [options.tag] : undefined);
      const { fromClause, whereClause, params } = buildSavedPostsQueryParts({
        search: options?.search,
        subreddit_filter: subredditFilter,
        tag_filter: tagFilter,
        no_tags_only: options?.no_tags_only,
        source_filter: options?.source_filter,
        hide_viewed: options?.hide_viewed,
      });
      const limit = Math.min(options?.limit ?? 50, 500); // Cap at 500
      const offset = options?.offset ?? 0;

      // Build ORDER BY clause
      const sortBy = options?.sort_by ?? "saved_at";
      const sortDir = options?.sort_dir ?? "desc";
      const orderClause = `ORDER BY sp.${sortBy} ${sortDir.toUpperCase()}`;

      const countRow = db
        .prepare(`SELECT COUNT(*) as cnt ${fromClause} ${whereClause}`)
        .get(...params) as { cnt: number };

      const rows = db
        .prepare(
          `SELECT sp.* ${fromClause} ${whereClause} ${orderClause} LIMIT ? OFFSET ?`,
        )
        .all(...params, limit, offset) as Array<{
        post_id: string;
        title: string;
        url: string;
        permalink: string;
        subreddit: string | null;
        author: string | null;
        score: number | null;
        body: string | null;
        source: string;
        saved_at: number;
        viewed_at: number | null;
        note: string | null;
        tags: string | null;
        metadata_status: "link_only" | null;
      }>;

      const posts: SavedPost[] = rows.map((row) => ({
        ...row,
        source: row.source as SavedPost["source"],
        metadata_status: row.metadata_status,
        tags: row.tags ? (JSON.parse(row.tags) as string[]) : [],
      }));

      return { posts, total: countRow.cnt };
    },
  );

  // reddit:setSavedPostViewed
  ipcMain.handle(
    IPC.REDDIT_SET_SAVED_POST_VIEWED,
    (_event, postId: string, viewed: boolean): IpcMutationResult => {
      const db = getDb();
      const viewedAt = viewed ? Math.floor(Date.now() / 1000) : null;
      const result = db
        .prepare("UPDATE saved_posts SET viewed_at = ? WHERE post_id = ?")
        .run(viewedAt, postId);
      if (result.changes === 0) {
        return { ok: false, error: "Saved post not found." };
      }
      emitRedditUpdated();
      return { ok: true, error: null };
    },
  );

  // reddit:bulkSetSavedViewed
  ipcMain.handle(
    IPC.REDDIT_BULK_SET_SAVED_VIEWED,
    (
      _event,
      options: SavedPostsBulkSetViewedRequest,
    ): { ok: boolean; error: string | null; updatedCount: number } => {
      const db = getDb();
      const viewedAt = options.viewed ? Math.floor(Date.now() / 1000) : null;
      const { fromClause, whereClause, params } =
        buildSavedPostsQueryParts(options);
      const stateClause = options.viewed
        ? "sp.viewed_at IS NULL"
        : "sp.viewed_at IS NOT NULL";
      const mergeWhere = whereClause
        ? `${whereClause} AND ${stateClause}`
        : `WHERE ${stateClause}`;
      const ids = db
        .prepare(`SELECT sp.post_id ${fromClause} ${mergeWhere}`)
        .all(...params) as Array<{ post_id: string }>;

      if (ids.length === 0) {
        return { ok: true, error: null, updatedCount: 0 };
      }

      const update = db.prepare(
        "UPDATE saved_posts SET viewed_at = ? WHERE post_id = ?",
      );
      const tx = db.transaction(() => {
        let updatedCount = 0;
        for (const row of ids) {
          const result = update.run(viewedAt, row.post_id);
          updatedCount += result.changes;
        }
        return updatedCount;
      });

      const updatedCount = tx();
      emitRedditUpdated();
      return { ok: true, error: null, updatedCount };
    },
  );

  // reddit:bulkSetSelectedSavedViewed
  ipcMain.handle(
    IPC.REDDIT_BULK_SET_SELECTED_SAVED_VIEWED,
    (
      _event,
      options: SelectedSavedPostsBulkSetViewedRequest,
    ): SavedPostsBulkSetViewedResult => {
      if (!options?.post_ids?.length) {
        return { ok: true, error: null, updatedCount: 0 };
      }

      const db = getDb();
      const viewedAt = options.viewed ? Math.floor(Date.now() / 1000) : null;
      const placeholders = options.post_ids.map(() => "?").join(", ");
      const update = db.prepare(
        `UPDATE saved_posts SET viewed_at = ? WHERE post_id IN (${placeholders})`,
      );
      const tx = db.transaction(
        () => update.run(viewedAt, ...options.post_ids).changes,
      );
      const updatedCount = tx();

      if (updatedCount > 0) {
        emitRedditUpdated();
      }
      return { ok: true, error: null, updatedCount };
    },
  );

  // reddit:getSavedViewedAnalytics
  ipcMain.handle(
    IPC.REDDIT_GET_SAVED_VIEWED_ANALYTICS,
    (_event, options?: SavedPostsViewedAnalyticsRequest): ViewedAnalytics => {
      const db = getDb();
      const { fromClause, whereClause, params } =
        buildSavedPostsQueryParts(options);

      const totals = db
        .prepare(
          `SELECT
             COUNT(*) AS total,
             SUM(CASE WHEN sp.viewed_at IS NOT NULL THEN 1 ELSE 0 END) AS viewed
           ${fromClause} ${whereClause}`,
        )
        .get(...params) as { total: number; viewed: number | null };

      const trend = db
        .prepare(
          `SELECT date(sp.viewed_at, 'unixepoch') AS day, COUNT(*) AS viewed_count
           ${fromClause}
           ${whereClause ? `${whereClause} AND sp.viewed_at IS NOT NULL` : "WHERE sp.viewed_at IS NOT NULL"}
           AND sp.viewed_at >= strftime('%s', 'now', '-6 days')
           GROUP BY day
           ORDER BY day ASC`,
        )
        .all(...params) as Array<{ day: string; viewed_count: number }>;

      return buildViewedAnalytics(totals.total ?? 0, totals.viewed ?? 0, trend);
    },
  );

  ipcMain.handle(
    IPC.REDDIT_CREATE_SAVED_POST,
    async (
      _event,
      input: CreateSavedPostRequest,
    ): Promise<CreateSavedPostResult> => {
      const {
        url: trimmedUrl,
        note,
        tags,
      } = normalizeManualSavedPostInput(input);
      if (!trimmedUrl) {
        return { ok: false, error: "A URL is required." };
      }

      if (!/^https?:\/\//i.test(trimmedUrl)) {
        return { ok: false, error: "Please enter a valid HTTP or HTTPS URL." };
      }

      const db = getDb();

      try {
        const metadata = await fetchMetadataForUrl(trimmedUrl, note);
        const normalizedTags = tags.length > 0 ? tags : (metadata.tags ?? []);
        const postId = metadata.postId;
        const savedAt = Math.floor(Date.now() / 1000);

        const metadataStatus = persistSavedPost(db, {
          ...metadata,
          savedAt,
          tags: normalizedTags,
        });

        emitRedditUpdated();
        return { ok: true, error: null, created: true, postId, metadataStatus };
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Failed to save post.";
        return { ok: false, error: message };
      }
    },
  );

  ipcMain.handle(
    IPC.REDDIT_PREVIEW_SAVED_POST_METADATA,
    async (
      _event,
      input: PreviewSavedPostMetadataRequest,
    ): Promise<SavedPostMetadataPreview> => {
      const { url, note } = normalizeManualSavedPostInput(input);
      if (!url) {
        return {
          title: "",
          description: null,
          source: "generic",
          author: null,
          subreddit: null,
          tags: [],
          note,
          metadataStatus: null,
        };
      }

      return previewSavedPostMetadata(url, note);
    },
  );

  // reddit:updateSavedPostNote
  ipcMain.handle(
    IPC.REDDIT_UPDATE_SAVED_POST_NOTE,
    (_event, postId: string, note: string | null): IpcMutationResult => {
      const db = getDb();
      const normalizedNote = note?.trim() ? note.trim() : null;
      const result = db
        .prepare("UPDATE saved_posts SET note = ? WHERE post_id = ?")
        .run(normalizedNote, postId);
      if (result.changes === 0) {
        return { ok: false, error: "Saved post not found." };
      }
      emitRedditUpdated();
      return { ok: true, error: null };
    },
  );

  // reddit:updatePostTags
  ipcMain.handle(
    IPC.REDDIT_UPDATE_POST_TAGS,
    (_event, postId: string, tags: string[]): { ok: true } => {
      const db = getDb();
      db.prepare("UPDATE saved_posts SET tags = ? WHERE post_id = ?").run(
        JSON.stringify(tags),
        postId,
      );
      emitRedditUpdated();
      return { ok: true };
    },
  );

  // reddit:getAllTags
  ipcMain.handle(IPC.REDDIT_GET_ALL_TAGS, (): string[] => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT DISTINCT je.value as tag
         FROM saved_posts, json_each(saved_posts.tags) je
         WHERE saved_posts.tags IS NOT NULL
         ORDER BY je.value`,
      )
      .all() as Array<{ tag: string }>;
    return rows.map((r) => r.tag);
  });

  // reddit:renameTag
  ipcMain.handle(
    IPC.REDDIT_RENAME_TAG,
    (_event, oldTag: string, newTag: string): { affectedPosts: number } => {
      const db = getDb();
      const rows = db
        .prepare(
          `SELECT post_id, tags FROM saved_posts
           WHERE tags IS NOT NULL
             AND EXISTS (SELECT 1 FROM json_each(saved_posts.tags) WHERE value = ?)`,
        )
        .all(oldTag) as Array<{ post_id: string; tags: string }>;

      const update = db.prepare(
        "UPDATE saved_posts SET tags = ? WHERE post_id = ?",
      );
      const rename = db.transaction(() => {
        for (const row of rows) {
          const parsed = JSON.parse(row.tags) as string[];
          const updated = parsed.map((t) => (t === oldTag ? newTag : t));
          update.run(JSON.stringify(updated), row.post_id);
        }
      });
      rename();

      return { affectedPosts: rows.length };
    },
  );

  // reddit:deleteTag
  ipcMain.handle(
    IPC.REDDIT_DELETE_TAG,
    (_event, tag: string): { affectedPosts: number } => {
      const db = getDb();
      const rows = db
        .prepare(
          `SELECT post_id, tags FROM saved_posts
           WHERE tags IS NOT NULL
             AND EXISTS (SELECT 1 FROM json_each(saved_posts.tags) WHERE value = ?)`,
        )
        .all(tag) as Array<{ post_id: string; tags: string }>;

      const update = db.prepare(
        "UPDATE saved_posts SET tags = ? WHERE post_id = ?",
      );
      const remove = db.transaction(() => {
        for (const row of rows) {
          const parsed = JSON.parse(row.tags) as string[];
          const updated = parsed.filter((t) => t !== tag);
          update.run(
            updated.length > 0 ? JSON.stringify(updated) : null,
            row.post_id,
          );
        }
      });
      remove();

      emitRedditUpdated();

      return { affectedPosts: rows.length };
    },
  );

  // reddit:pollNtfy
  ipcMain.handle(IPC.REDDIT_POLL_NTFY, async (): Promise<NtfyPollResult> => {
    const topic = getSetting("ntfy_topic");
    if (!topic) {
      throw new Error("NO_TOPIC_CONFIGURED");
    }
    const result = await triggerNtfyPoll();
    const lastPolledAt =
      parseInt(getSetting("ntfy_last_polled_at") ?? "0", 10) || 0;
    return {
      postsIngested: result.postsIngested,
      messagesReceived: result.messagesReceived,
      linkOnlyCount: result.linkOnlyCount,
      lastPolledAt,
      ...(result.cancelled
        ? { cancelled: true, progress: result.progress }
        : {}),
    };
  });

  // reddit:clearSavedPosts
  ipcMain.handle(IPC.REDDIT_CLEAR_SAVED_POSTS, (): { deletedCount: number } => {
    const db = getDb();
    const rows = db
      .prepare(
        "SELECT url FROM saved_posts WHERE url IS NOT NULL AND trim(url) <> ''",
      )
      .all() as Array<{ url: string }>;
    const dedupeTracker = createNtfyDedupeTracker(db);

    const tx = db.transaction(() => {
      const result = db.prepare("DELETE FROM saved_posts").run();
      const removedFromDedupe = dedupeTracker.removeUrls(
        rows.map((row) => row.url),
      );
      return { deletedCount: result.changes, removedFromDedupe };
    });

    const outcome = tx();
    return { deletedCount: outcome.deletedCount };
  });

  // reddit:deleteSavedPosts
  ipcMain.handle(
    IPC.REDDIT_DELETE_SAVED_POSTS,
    (
      _event,
      req: { post_ids: string[] },
    ): { ok: boolean; error: string | null; deletedCount: number } => {
      if (!req?.post_ids?.length) {
        return { ok: false, error: "No post IDs provided.", deletedCount: 0 };
      }
      const db = getDb();
      const placeholders = req.post_ids.map(() => "?").join(", ");
      const rows = db
        .prepare(
          `SELECT url FROM saved_posts WHERE post_id IN (${placeholders}) AND url IS NOT NULL AND trim(url) <> ''`,
        )
        .all(...req.post_ids) as Array<{ url: string }>;
      const dedupeTracker = createNtfyDedupeTracker(db);

      const tx = db.transaction(() => {
        const result = db
          .prepare(`DELETE FROM saved_posts WHERE post_id IN (${placeholders})`)
          .run(...req.post_ids);
        dedupeTracker.removeUrls(rows.map((row) => row.url));
        return result.changes;
      });

      const deletedCount = tx();
      emitRedditUpdated();
      return { ok: true, error: null, deletedCount };
    },
  );

  // reddit:getNtfyStaleness
  ipcMain.handle(IPC.REDDIT_GET_NTFY_STALENESS, (): NtfyStaleness => {
    const topicConfigured = Boolean(getSetting("ntfy_topic"));
    const raw = getSetting("ntfy_last_polled_at");
    const lastPolledAt = raw ? parseInt(raw, 10) || null : null;
    const STALE_THRESHOLD_SEC = 86400;
    const now = Math.floor(Date.now() / 1000);
    const isStale =
      topicConfigured &&
      (lastPolledAt === null || now - lastPolledAt > STALE_THRESHOLD_SEC);

    let summary = null;
    const rawSummary = getSetting("ntfy_last_sync_summary");
    if (rawSummary) {
      try {
        summary = JSON.parse(rawSummary);
      } catch {
        summary = null;
      }
    }

    return { lastPolledAt, isStale, topicConfigured, summary };
  });

  // scripts:getAll — includes is_stale computed from last successful run
  ipcMain.handle(IPC.SCRIPTS_GET_ALL, (): ScriptWithLastRun[] => {
    const db = getDb();
    syncScriptsFromHomeDir(db);
    const rows = db
      .prepare(
        `SELECT s.*,
                r.started_at,
                r.finished_at,
                r.exit_code,
                rs.finished_at AS last_success_finished_at
         FROM scripts s
         LEFT JOIN script_runs r ON r.id = (
           SELECT id FROM script_runs WHERE script_id = s.id ORDER BY started_at DESC LIMIT 1
         )
         LEFT JOIN script_runs rs ON rs.id = (
           SELECT id FROM script_runs WHERE script_id = s.id AND exit_code = 0
           ORDER BY started_at DESC LIMIT 1
         )`,
      )
      .all() as Array<
      ScriptWithLastRun & { last_success_finished_at: number | null }
    >;

    const now = Math.floor(Date.now() / 1000);
    return rows.map(({ last_success_finished_at, ...row }) => ({
      ...row,
      is_stale: computeIsStale(row.schedule, last_success_finished_at, now),
    }));
  });

  // scripts:update
  ipcMain.handle(
    IPC.SCRIPTS_UPDATE,
    (_event, input: ScriptUpdateInput): IpcMutationResult => {
      const validationError = validateScriptUpdateFields(input);
      if (validationError) return { ok: false, error: validationError };

      const normalizedName = input.name.trim();
      let normalizedPath = input.file_path.trim();
      const normalizedInterpreter = input.interpreter.trim();
      const normalizedDescription = input.description?.trim() || null;
      const normalizedArgs = input.args?.trim() || null;

      if (!normalizedName) {
        return { ok: false, error: "Name is required." };
      }
      if (!normalizedPath) {
        return { ok: false, error: "File path is required." };
      }
      if (!normalizedInterpreter) {
        return { ok: false, error: "Interpreter is required." };
      }

      if (!isPythonScriptFilePath(normalizedPath)) {
        return {
          ok: false,
          error: "Script path must be an absolute .py file.",
        };
      }
      const db = getDb();
      const existingScript = db
        .prepare("SELECT file_path FROM scripts WHERE id = ?")
        .get(input.id) as { file_path: string } | undefined;
      if (!existingScript) return { ok: false, error: "Script not found." };
      try {
        const existingPath = realpathSync(existingScript.file_path);
        normalizedPath = realpathSync(normalizedPath);
        if (
          !statSync(normalizedPath).isFile() ||
          !sameCanonicalPath(existingPath, normalizedPath)
        ) {
          return {
            ok: false,
            error:
              "Script file paths cannot be changed and must remain existing files.",
          };
        }
        if (
          !isBundledRedditDigestScript({
            id: input.id,
            file_path: normalizedPath,
          })
        ) {
          const scriptHomeDir = getSetting("script_home_dir");
          if (
            !scriptHomeDir ||
            !statSync(scriptHomeDir).isDirectory() ||
            !isPathWithinDirectory(normalizedPath, realpathSync(scriptHomeDir))
          ) {
            return {
              ok: false,
              error:
                "Script must remain inside the configured script directory.",
            };
          }
        }
      } catch {
        return {
          ok: false,
          error:
            "Script file must exist inside the configured script directory.",
        };
      }

      const schedule = normalizeScriptSchedule(input.schedule);
      if (schedule.error) {
        return { ok: false, error: schedule.error };
      }

      if (schedule.isManual && input.enabled) {
        return {
          ok: false,
          error: "Manual schedule cannot have auto-run enabled.",
        };
      }

      const result = db
        .prepare(
          `UPDATE scripts
         SET name = ?, description = ?, file_path = ?, interpreter = ?, args = ?, schedule = ?, enabled = ?
         WHERE id = ?`,
        )
        .run(
          normalizedName,
          normalizedDescription,
          normalizedPath,
          normalizedInterpreter,
          normalizedArgs,
          schedule.scheduleJson,
          input.enabled ? 1 : 0,
          input.id,
        );

      if (result.changes === 0) {
        return { ok: false, error: "Script not found." };
      }

      refreshScriptSchedule(db, input.id, { runOnAppStart: false });
      emitScriptsUpdated();
      return { ok: true, error: null };
    },
  );

  // scripts:setSchedule
  ipcMain.handle(
    IPC.SCRIPTS_SET_SCHEDULE,
    (
      _event,
      scriptId: number,
      scheduleInput: ScriptScheduleInput,
    ): IpcMutationResult => {
      if (!Number.isInteger(scriptId) || scriptId <= 0) {
        return { ok: false, error: "Invalid script ID." };
      }
      if (!isScriptScheduleInputShape(scheduleInput))
        return { ok: false, error: "Invalid script schedule." };

      const schedule = normalizeScriptSchedule(scheduleInput);
      if (schedule.error) {
        return { ok: false, error: schedule.error };
      }

      const db = getDb();
      const existing = db
        .prepare("SELECT enabled FROM scripts WHERE id = ?")
        .get(scriptId) as { enabled: number } | undefined;

      if (!existing) {
        return { ok: false, error: "Script not found." };
      }

      if (schedule.isManual && existing.enabled === 1) {
        return {
          ok: false,
          error: "Manual schedule cannot have auto-run enabled.",
        };
      }

      const result = db
        .prepare("UPDATE scripts SET schedule = ? WHERE id = ?")
        .run(schedule.scheduleJson, scriptId);

      if (result.changes === 0) {
        return { ok: false, error: "Script not found." };
      }

      refreshScriptSchedule(db, scriptId, { runOnAppStart: false });
      emitScriptsUpdated();
      return { ok: true, error: null };
    },
  );

  // scripts:setEnabled
  ipcMain.handle(
    IPC.SCRIPTS_SET_ENABLED,
    (_event, scriptId: number, enabled: boolean): IpcMutationResult => {
      if (!Number.isInteger(scriptId) || scriptId <= 0) {
        return { ok: false, error: "Invalid script ID." };
      }
      if (typeof enabled !== "boolean")
        return { ok: false, error: "Invalid enabled state." };

      const db = getDb();
      const existing = db
        .prepare("SELECT schedule FROM scripts WHERE id = ?")
        .get(scriptId) as { schedule: string | null } | undefined;

      if (!existing) {
        return { ok: false, error: "Script not found." };
      }

      if (!existing.schedule && enabled) {
        return {
          ok: false,
          error: "Cannot enable auto-run when schedule is manual.",
        };
      }

      const result = db
        .prepare("UPDATE scripts SET enabled = ? WHERE id = ?")
        .run(enabled ? 1 : 0, scriptId);

      if (result.changes === 0) {
        return { ok: false, error: "Script not found." };
      }

      refreshScriptSchedule(db, scriptId, { runOnAppStart: false });
      emitScriptsUpdated();
      return { ok: true, error: null };
    },
  );

  // scripts:run
  ipcMain.handle(
    IPC.SCRIPTS_RUN,
    async (
      _event,
      scriptId: number,
    ): Promise<{ ok: boolean; error: string | null }> => {
      if (!Number.isInteger(scriptId) || scriptId <= 0) {
        return { ok: false, error: "Invalid script ID." };
      }
      if (activeRuns.has(scriptId)) {
        return { ok: false, error: "Script is already running." };
      }
      const db = getDb();
      syncScriptsFromHomeDir(db);
      const script = getScriptWithLastRun(db, scriptId);
      if (!script) {
        return { ok: false, error: `Script ${scriptId} not found.` };
      }
      runScriptById(db, script).catch((err: Error) => {
        console.error(`[IPC] scripts:run error for script ${scriptId}:`, err);
      });
      return { ok: true, error: null };
    },
  );

  // scripts:cancel
  ipcMain.handle(
    IPC.SCRIPTS_CANCEL,
    (_event, scriptId: number): { ok: boolean; error: string | null } => {
      if (!Number.isInteger(scriptId) || scriptId <= 0) {
        return { ok: false, error: "Invalid script ID." };
      }
      const run = activeRuns.get(scriptId);
      if (!run) {
        return { ok: false, error: "Script is not running." };
      }
      try {
        run.child.kill();
      } catch (err) {
        return {
          ok: false,
          error: `Failed to kill process: ${(err as Error).message}`,
        };
      }
      return { ok: true, error: null };
    },
  );

  // scripts:getRunHistory
  ipcMain.handle(
    IPC.SCRIPTS_GET_RUN_HISTORY,
    (_event, scriptId: number): ScriptRunRecord[] => {
      if (!Number.isInteger(scriptId) || scriptId <= 0) {
        return [];
      }
      const db = getDb();
      return db
        .prepare(
          `SELECT id, script_id, started_at, finished_at, exit_code, stdout, stderr
         FROM script_runs
         WHERE script_id = ?
         ORDER BY started_at DESC
         LIMIT 50`,
        )
        .all(scriptId) as ScriptRunRecord[];
    },
  );

  // scripts:getNotifications
  ipcMain.handle(
    IPC.SCRIPTS_GET_NOTIFICATIONS,
    (_event, limit?: number): ScriptNotification[] => {
      const db = getDb();
      const safeLimit = Number.isInteger(limit)
        ? Math.min(Math.max(limit as number, 1), 200)
        : 100;
      return db
        .prepare(
          `SELECT id, script_id, run_id, severity, message, is_read, created_at, read_at
         FROM script_notifications
         ORDER BY created_at DESC
         LIMIT ?`,
        )
        .all(safeLimit) as ScriptNotification[];
    },
  );

  // scripts:markNotificationsRead
  ipcMain.handle(
    IPC.SCRIPTS_MARK_NOTIFICATIONS_READ,
    (_event, ids?: number[]): ScriptNotificationsReadResult => {
      const db = getDb();
      const now = Math.floor(Date.now() / 1000);

      if (typeof ids === "undefined") {
        const result = db
          .prepare(
            `UPDATE script_notifications
             SET is_read = 1, read_at = ?
             WHERE is_read = 0`,
          )
          .run(now);
        return { ok: true, error: null, updatedCount: result.changes };
      }

      if (ids.length === 0) {
        return { ok: true, error: null, updatedCount: 0 };
      }

      const validIds = [
        ...new Set(ids.filter((id) => Number.isInteger(id) && id > 0)),
      ];
      if (validIds.length === 0) {
        return {
          ok: false,
          error: "No valid notification IDs provided.",
          updatedCount: 0,
        };
      }

      const placeholders = validIds.map(() => "?").join(", ");
      const result = db
        .prepare(
          `UPDATE script_notifications
           SET is_read = 1, read_at = ?
           WHERE is_read = 0 AND id IN (${placeholders})`,
        )
        .run(now, ...validIds);

      return { ok: true, error: null, updatedCount: result.changes };
    },
  );

  // settings:getWidgetLayout
  ipcMain.handle(IPC.SETTINGS_GET_WIDGET_LAYOUT, (): WidgetLayout => {
    return getLegacyWidgetLayout();
  });

  // settings:setWidgetLayout
  ipcMain.handle(
    IPC.SETTINGS_SET_WIDGET_LAYOUT,
    (_event, layout: WidgetLayout): void => {
      setSetting("widget_order", JSON.stringify(layout.widget_order));
      setSetting("widget_visibility", JSON.stringify(layout.widget_visibility));
      setSetting("widget_instances", JSON.stringify(layout.widget_instances));
    },
  );

  // settings:getDashboardViews
  ipcMain.handle(IPC.SETTINGS_GET_DASHBOARD_VIEWS, (): DashboardViewsState => {
    try {
      const state = getDashboardViewsState();
      if (state.view_order.length > 0) {
        return state;
      }
    } catch {}

    return getDefaultDashboardViewsState();
  });

  // settings:setDashboardViews
  ipcMain.handle(
    IPC.SETTINGS_SET_DASHBOARD_VIEWS,
    (_event, mutation: DashboardViewsMutation): void => {
      persistDashboardViewsMutation(mutation);
    },
  );

  // settings:getSidebarConfig
  ipcMain.handle(IPC.SETTINGS_GET_SIDEBAR_CONFIG, (): SidebarConfig => {
    const raw = getSetting(SIDEBAR_CONFIG_SETTING);
    if (!raw) {
      return DEFAULT_SIDEBAR_CONFIG;
    }

    try {
      return normalizeSidebarConfig(JSON.parse(raw));
    } catch {
      return DEFAULT_SIDEBAR_CONFIG;
    }
  });

  // settings:setSidebarConfig
  ipcMain.handle(
    IPC.SETTINGS_SET_SIDEBAR_CONFIG,
    (_event, config: SidebarConfig): IpcMutationResult => {
      setSetting(
        SIDEBAR_CONFIG_SETTING,
        JSON.stringify(normalizeSidebarConfig(config)),
      );
      return { ok: true, error: null };
    },
  );

  // settings:getTheme
  ipcMain.handle(IPC.SETTINGS_GET_THEME, (): ThemeInfo => {
    return getCurrentThemeInfo();
  });

  // settings:setTheme
  ipcMain.handle(IPC.SETTINGS_SET_THEME, (_event, id: string): void => {
    setSetting("active_theme_id", id);
  });

  // themes:list
  ipcMain.handle(IPC.THEMES_LIST, (): ThemeRow[] => {
    const db = getDb();
    const rows = db
      .prepare(
        "SELECT id, name, tokens, created_at FROM themes ORDER BY created_at ASC",
      )
      .all() as Array<{
      id: string;
      name: string;
      tokens: string;
      created_at: number;
    }>;

    return rows.map((row) => parseThemeRow(row));
  });

  // themes:create
  ipcMain.handle(
    IPC.THEMES_CREATE,
    (_event, name: string, tokensInput: unknown): ThemeRow => {
      const trimmedName = name.trim();
      if (!trimmedName) {
        throw new Error("Theme name cannot be empty.");
      }

      const tokens = parseThemeTokens(tokensInput);
      if (!tokens) {
        throw new Error(
          "Theme tokens must be a non-empty map of CSS variables to values.",
        );
      }

      const db = getDb();
      const baseId = slugifyThemeId(trimmedName);
      const id = getUniqueThemeId(baseId);
      const createdAt = Math.floor(Date.now() / 1000);

      db.prepare(
        "INSERT INTO themes (id, name, tokens, created_at) VALUES (?, ?, ?, ?)",
      ).run(id, trimmedName, JSON.stringify(tokens), createdAt);

      return {
        id,
        name: trimmedName,
        tokens,
        created_at: createdAt,
      };
    },
  );

  // themes:update
  ipcMain.handle(
    IPC.THEMES_UPDATE,
    (_event, id: string, name: string, tokensInput: unknown): ThemeRow => {
      if (!id || BUILT_IN_THEME_IDS.has(id)) {
        throw new Error("Built-in themes cannot be edited.");
      }

      const trimmedName = name.trim();
      if (!trimmedName) {
        throw new Error("Theme name cannot be empty.");
      }

      const tokens = parseThemeTokens(tokensInput);
      if (!tokens) {
        throw new Error(
          "Theme tokens must be a non-empty map of CSS variables to values.",
        );
      }

      const db = getDb();
      const result = db
        .prepare("UPDATE themes SET name = ?, tokens = ? WHERE id = ?")
        .run(trimmedName, JSON.stringify(tokens), id);

      if (result.changes === 0) {
        throw new Error("Theme not found.");
      }

      const row = db
        .prepare("SELECT created_at FROM themes WHERE id = ?")
        .get(id) as { created_at: number } | undefined;
      if (!row) {
        throw new Error("Theme not found.");
      }

      return {
        id,
        name: trimmedName,
        tokens,
        created_at: row.created_at,
      };
    },
  );

  // themes:delete
  ipcMain.handle(IPC.THEMES_DELETE, (_event, id: string): IpcMutationResult => {
    if (!id || BUILT_IN_THEME_IDS.has(id)) {
      return { ok: false, error: "Built-in themes cannot be deleted." };
    }

    const db = getDb();
    const result = db.prepare("DELETE FROM themes WHERE id = ?").run(id);
    if (result.changes === 0) {
      return { ok: false, error: "Theme not found." };
    }

    if ((getSetting("active_theme_id") ?? "system") === id) {
      setSetting("active_theme_id", "system");
    }

    return { ok: true, error: null };
  });

  // themes:export
  ipcMain.handle(
    IPC.THEMES_EXPORT,
    async (_event, id: string): Promise<IpcMutationResult> => {
      if (!id || BUILT_IN_THEME_IDS.has(id)) {
        return { ok: false, error: "Built-in themes cannot be exported." };
      }

      const db = getDb();
      const raw = db
        .prepare("SELECT id, name, tokens, created_at FROM themes WHERE id = ?")
        .get(id) as
        | { id: string; name: string; tokens: string; created_at: number }
        | undefined;

      if (!raw) {
        return { ok: false, error: "Theme not found." };
      }

      const row = parseThemeRow(raw);

      const { canceled, filePath } = await dialog.showSaveDialog({
        title: "Export Theme",
        defaultPath: `${row.name}.json`,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });

      if (canceled || !filePath) {
        return { ok: false, error: null };
      }

      try {
        const content = JSON.stringify(
          { name: row.name, tokens: row.tokens },
          null,
          2,
        );
        await writeFile(filePath, content, "utf-8");
        return { ok: true, error: null };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Failed to write file.",
        };
      }
    },
  );

  // themes:import
  ipcMain.handle(IPC.THEMES_IMPORT, async (): Promise<ThemeImportResult> => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: "Import Theme",
      filters: [{ name: "JSON", extensions: ["json"] }],
      properties: ["openFile"],
    });

    if (canceled || filePaths.length === 0) {
      return { ok: false, error: null };
    }

    let raw: string;
    try {
      raw = await readFile(filePaths[0], "utf-8");
    } catch {
      return { ok: false, error: "Failed to read file." };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { ok: false, error: "File is not valid JSON." };
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "Invalid theme file format." };
    }

    const candidate = parsed as Record<string, unknown>;

    if (typeof candidate.name !== "string" || !candidate.name.trim()) {
      return { ok: false, error: "Theme file is missing a valid name." };
    }

    const tokens = parseThemeTokens(candidate.tokens);
    if (!tokens) {
      return {
        ok: false,
        error: "Theme file has invalid or missing token definitions.",
      };
    }

    const db = getDb();

    // Handle name collision — auto-suffix rather than error
    let finalName = candidate.name.trim();
    const existingNames = new Set<string>(
      (
        db.prepare("SELECT name FROM themes").all() as Array<{ name: string }>
      ).map((r) => r.name),
    );
    if (existingNames.has(finalName)) {
      let suffix = 2;
      while (existingNames.has(`${finalName} (${suffix})`)) {
        suffix++;
      }
      finalName = `${finalName} (${suffix})`;
    }

    const baseId = slugifyThemeId(finalName);
    const id = getUniqueThemeId(baseId);
    const createdAt = Math.floor(Date.now() / 1000);

    db.prepare(
      "INSERT INTO themes (id, name, tokens, created_at) VALUES (?, ?, ?, ?)",
    ).run(id, finalName, JSON.stringify(tokens), createdAt);

    return {
      ok: true,
      error: null,
      theme: { id, name: finalName, tokens, created_at: createdAt },
    };
  });

  // settings:getYouTubeApiKeyStatus
  ipcMain.handle(
    IPC.SETTINGS_GET_YOUTUBE_API_KEY_STATUS,
    (): YouTubeApiKeyStatus => {
      try {
        const key = getDecryptedYouTubeApiKey();
        if (!key) {
          return { isSet: false, suffix: null };
        }
        return {
          isSet: true,
          suffix: key.length >= 4 ? key.slice(-4) : key,
        };
      } catch {
        return { isSet: false, suffix: null };
      }
    },
  );

  // settings:setYouTubeApiKey
  ipcMain.handle(
    IPC.SETTINGS_SET_YOUTUBE_API_KEY,
    async (_event, key: string): Promise<IpcMutationResult> => {
      const trimmed = key.trim();
      if (!trimmed) {
        return { ok: false, error: "API key cannot be empty." };
      }
      if (!safeStorage.isEncryptionAvailable()) {
        return {
          ok: false,
          error: "Secure credential storage is unavailable on this machine.",
        };
      }

      const validation = await validateYouTubeApiKey(trimmed);
      if (!validation.ok) {
        return validation;
      }

      const encrypted = safeStorage.encryptString(trimmed);
      setSetting(YOUTUBE_API_KEY_SETTING, encrypted.toString("base64"));
      return { ok: true, error: null };
    },
  );

  // reddit:validateDigestSubreddit
  ipcMain.handle(
    IPC.REDDIT_VALIDATE_DIGEST_SUBREDDIT,
    async (_event, subreddit: string): Promise<IpcMutationResult> => {
      try {
        return await validateRedditDigestSubreddit(subreddit);
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : "Failed to validate subreddit.",
        };
      }
    },
  );

  // reddit:syncDigestSubreddits
  ipcMain.handle(
    IPC.REDDIT_SYNC_DIGEST_SUBREDDITS,
    async (
      _event,
      requestedSubreddits: unknown,
    ): Promise<IpcMutationResult> => {
      if (!isFeatureEnabled("reddit_digest")) {
        return { ok: false, error: "Reddit Digest is disabled." };
      }
      const subreddits = normalizeDigestSubredditList(requestedSubreddits);
      if (subreddits.length === 0) {
        return {
          ok: false,
          error: "Choose at least one valid subreddit to sync.",
        };
      }

      const db = getDb();
      const scriptId = ensureBundledRedditDigestScript(db);
      if (scriptId === null) {
        return {
          ok: false,
          error:
            "The bundled Reddit Digest script is unavailable, so the immediate sync could not start.",
        };
      }

      if (activeRuns.has(scriptId)) {
        return {
          ok: false,
          error:
            "Reddit Digest is already running. Wait for the current run to finish, then try again.",
        };
      }

      const script = getScriptWithLastRun(db, scriptId);
      if (!script) {
        return { ok: false, error: "Reddit Digest script not found." };
      }

      runScriptById(db, script, {
        trigger: "reddit_add_sync",
        redditDigest: { subreddits },
      }).catch((err: Error) => {
        console.error(
          `[IPC] reddit:syncDigestSubreddits error for script ${scriptId}:`,
          err,
        );
      });

      return { ok: true, error: null };
    },
  );

  // reddit:exportDigest
  ipcMain.handle(
    IPC.REDDIT_DIGEST_EXPORT,
    async (): Promise<RedditDigestExportResult> => {
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: "Export Reddit Digest",
        defaultPath: getRedditDigestExportDefaultFilename(),
        filters: [{ name: "JSON", extensions: ["json"] }],
      });

      if (canceled || !filePath) {
        return { ok: false, error: null };
      }

      try {
        const db = getDb();
        const payload = buildRedditDigestExportPayload(db, app.getVersion());
        const content = JSON.stringify(payload, null, 2);
        await writeFile(filePath, content, "utf-8");
        return {
          ok: true,
          error: null,
          postCount: payload.posts.length,
          filePath,
        };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : "Failed to export Reddit Digest.",
        };
      }
    },
  );

  // settings:clearYouTubeApiKey
  ipcMain.handle(IPC.SETTINGS_CLEAR_YOUTUBE_API_KEY, (): void => {
    deleteSetting(YOUTUBE_API_KEY_SETTING);
  });

  // settings:setRssPollInterval
  ipcMain.handle(
    IPC.SETTINGS_SET_RSS_POLL_INTERVAL,
    (_event, minutes: number): IpcMutationResult => {
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
        return {
          ok: false,
          error:
            "RSS poll interval must be a whole number between 1 and 1440 minutes.",
        };
      }
      setSetting("rss_poll_interval_minutes", String(minutes));
      applyYouTubePollInterval(minutes);
      return { ok: true, error: null };
    },
  );

  // settings:setNtfyPollInterval
  ipcMain.handle(
    IPC.SETTINGS_SET_NTFY_POLL_INTERVAL,
    (_event, minutes: number): IpcMutationResult => {
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
        return {
          ok: false,
          error:
            "ntfy poll interval must be a whole number between 1 and 1440 minutes.",
        };
      }
      setSetting("ntfy_poll_interval_minutes", String(minutes));
      applyNtfyPollInterval(minutes);
      return { ok: true, error: null };
    },
  );

  // settings:setSavedPostsIngestDelay
  ipcMain.handle(
    IPC.SETTINGS_SET_SAVED_POSTS_INGEST_DELAY,
    (_event, seconds: number): IpcMutationResult => {
      if (!Number.isInteger(seconds) || seconds < 5) {
        return {
          ok: false,
          error: "Ingest delay must be a whole number of at least 5 seconds.",
        };
      }
      setSetting("saved_posts_ingest_delay_seconds", String(seconds));
      return { ok: true, error: null };
    },
  );

  // settings:getNotificationPrefs
  ipcMain.handle(
    IPC.SETTINGS_GET_NOTIFICATION_PREFS,
    (): NotificationPreferences => {
      return getNotificationPreferences();
    },
  );

  // settings:setNotificationPrefs
  ipcMain.handle(
    IPC.SETTINGS_SET_NOTIFICATION_PREFS,
    (_event, prefs: NotificationPreferences): IpcMutationResult => {
      try {
        setNotificationPreferences(prefs);
        return { ok: true, error: null };
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : "Failed to save notification preferences.",
        };
      }
    },
  );

  ipcMain.handle(
    IPC.YOUTUBE_SET_CHANNEL_NOTIFY,
    (
      _event,
      channelId: string,
      notifyNewVideos: boolean,
      notifyLiveStart: boolean,
    ): IpcMutationResult => {
      const db = getDb();
      const result = db
        .prepare(
          "UPDATE yt_channels SET notify_new_videos = ?, notify_live_start = ? WHERE channel_id = ?",
        )
        .run(notifyNewVideos ? 1 : 0, notifyLiveStart ? 1 : 0, channelId);
      if ((result.changes as number) === 0) {
        return { ok: false, error: "Channel not found." };
      }
      emitYoutubeUpdated();
      return { ok: true, error: null };
    },
  );

  // settings:getYouTubeViewConfig
  ipcMain.handle(
    IPC.SETTINGS_GET_YOUTUBE_VIEW_CONFIG,
    (_event, instanceId: string): YouTubeViewConfig => {
      const scopedKey = `${YOUTUBE_VIEW_CONFIG_KEY_PREFIX}${instanceId}`;
      const scopedRaw = getSetting(scopedKey);
      const legacyRaw = getSetting("youtube_view_config");
      const raw = scopedRaw ?? legacyRaw;

      if (!raw) {
        return DEFAULT_YOUTUBE_VIEW_CONFIG;
      }

      try {
        const parsed = JSON.parse(raw) as Partial<YouTubeViewConfig>;
        const merged = { ...DEFAULT_YOUTUBE_VIEW_CONFIG, ...parsed };
        return {
          ...merged,
          largeVisibleChannelCount: normalizeLargeVisibleChannelCount(
            merged.largeVisibleChannelCount,
          ),
        };
      } catch {
        return DEFAULT_YOUTUBE_VIEW_CONFIG;
      }
    },
  );

  // settings:setYouTubeViewConfig
  ipcMain.handle(
    IPC.SETTINGS_SET_YOUTUBE_VIEW_CONFIG,
    (
      _event,
      instanceId: string,
      config: YouTubeViewConfig,
    ): IpcMutationResult => {
      if (!instanceId || instanceId.trim().length === 0) {
        return { ok: false, error: "Instance ID is required." };
      }

      setSetting(
        `${YOUTUBE_VIEW_CONFIG_KEY_PREFIX}${instanceId}`,
        JSON.stringify({
          ...config,
          largeVisibleChannelCount: normalizeLargeVisibleChannelCount(
            config.largeVisibleChannelCount,
          ),
        }),
      );
      return { ok: true, error: null };
    },
  );

  ipcMain.handle(
    IPC.WEATHER_SEARCH_LOCATIONS,
    async (_event, query: string): Promise<WeatherSearchResult[]> => {
      return searchWeatherLocations(query);
    },
  );

  ipcMain.handle(IPC.WEATHER_GET_LOCATIONS, (): WeatherLocation[] => {
    return getWeatherLocations();
  });

  ipcMain.handle(
    IPC.WEATHER_SAVE_LOCATION,
    (_event, location: WeatherSearchResult): WeatherLocation => {
      return saveWeatherLocation(location);
    },
  );

  ipcMain.handle(
    IPC.WEATHER_REMOVE_LOCATION,
    (_event, locationId: string): IpcMutationResult => {
      return deleteWeatherLocation(locationId);
    },
  );

  ipcMain.handle(
    IPC.WEATHER_GET_SNAPSHOT,
    (_event, locationId: string): WeatherSnapshot | null => {
      return getWeatherSnapshot(locationId);
    },
  );

  ipcMain.handle(
    IPC.WEATHER_REFRESH,
    async (
      _event,
      locationId?: string,
    ): Promise<
      IpcMutationResult &
        import("../../shared/sync").SyncCancelFields & {
          refreshedCount: number;
        }
    > => {
      try {
        const outcome = await triggerWeatherRefresh(locationId);
        const refreshedCount =
          outcome.status === "completed"
            ? outcome.value
            : outcome.status === "cancelled"
              ? (outcome.value ?? outcome.progress.completed)
              : 0;
        return {
          ok: true,
          error: null,
          refreshedCount,
          ...cancelFields(outcome),
        };
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : "Failed to refresh weather data.",
          refreshedCount: 0,
        };
      }
    },
  );

  ipcMain.handle(IPC.WEATHER_GET_SETTINGS, (): WeatherSettings => {
    return getWeatherSettings();
  });

  ipcMain.handle(
    IPC.WEATHER_SET_SETTINGS,
    (_event, settings: WeatherSettings): WeatherSettings => {
      return updateWeatherSettings(settings);
    },
  );

  ipcMain.handle(IPC.WEATHER_GET_STATUS, (): WeatherStatus => {
    return getWeatherStatus();
  });

  // --- Astronomy ---

  ipcMain.handle(
    IPC.ASTRONOMY_GET_SNAPSHOT,
    (_event, locationId: string): AstronomySnapshot | null => {
      return getAstronomySnapshot(locationId);
    },
  );

  ipcMain.handle(
    IPC.ASTRONOMY_REFRESH,
    async (_event, locationId?: string): Promise<AstronomyRefreshResult> => {
      try {
        return await triggerAstronomyRefresh(locationId);
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : "Failed to refresh astronomy data.",
          refreshedCount: 0,
        };
      }
    },
  );

  ipcMain.handle(
    IPC.ASTRONOMY_REFRESH_ALL,
    async (): Promise<AstronomyRefreshResult> => {
      try {
        return await triggerAstronomyRefresh();
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : "Failed to refresh astronomy data.",
          refreshedCount: 0,
        };
      }
    },
  );

  ipcMain.handle(IPC.ASTRONOMY_GET_SETTINGS, (): AstronomySettings => {
    return getAstronomySettings();
  });

  ipcMain.handle(
    IPC.ASTRONOMY_SET_SETTINGS,
    (_event, settings: Partial<AstronomySettings>): AstronomySettings => {
      const before = getAstronomySettings().enabled;
      const result = updateAstronomySettings(settings);
      dispatchFeatureEnabledChangeWithRollback(
        "astronomy",
        result.enabled,
        before,
        () => updateAstronomySettings({ enabled: before }),
      );
      return result;
    },
  );

  ipcMain.handle(IPC.ASTRONOMY_GET_STATUS, (): AstronomyStatus => {
    return getAstronomyStatus();
  });

  // settings:get (generic)
  ipcMain.handle(IPC.SETTINGS_GET, (_event, key: string): string | null => {
    if (
      !isAllowedGenericSettingKey(key, isElectronHarnessRun()) ||
      key === YOUTUBE_API_KEY_SETTING
    ) {
      throw new Error(
        "Setting is not available through the generic settings channel.",
      );
    }
    return getSetting(key);
  });

  ipcMain.handle(IPC.SETTINGS_GET_ONBOARDING_STATE, (): OnboardingState =>
    getOnboardingState(),
  );
  ipcMain.handle(IPC.SETTINGS_COMPLETE_ONBOARDING, (): IpcMutationResult =>
    completeOnboarding(),
  );
  ipcMain.handle(
    IPC.SETTINGS_MARK_FEATURES_SEEN,
    (_event, ids: unknown): IpcMutationResult => markFeaturesSeen(ids),
  );

  // updates:getStatus
  ipcMain.handle(IPC.UPDATES_GET_STATUS, (): UpdateStatusEvent => {
    return getCurrentUpdateStatus();
  });

  // updates:checkForUpdates
  ipcMain.handle(
    IPC.UPDATES_CHECK_FOR_UPDATES,
    async (): Promise<IpcMutationResult> => {
      return checkForAppUpdates({ manual: true });
    },
  );

  // updates:installUpdate
  ipcMain.handle(IPC.UPDATES_INSTALL_UPDATE, (): IpcMutationResult => {
    return installDownloadedUpdate();
  });

  // updates:getPendingWhatsNew
  ipcMain.handle(
    IPC.UPDATES_GET_PENDING_WHATS_NEW,
    (): WhatsNewPayload | null => {
      return getPendingWhatsNew();
    },
  );

  // updates:getCurrentReleaseNotes
  ipcMain.handle(
    IPC.UPDATES_GET_CURRENT_RELEASE_NOTES,
    (): WhatsNewPayload | null => getCurrentReleaseNotes(),
  );

  // updates:acknowledgeWhatsNew
  ipcMain.handle(
    IPC.UPDATES_ACKNOWLEDGE_WHATS_NEW,
    (_event, version: unknown): IpcMutationResult => {
      return acknowledgeWhatsNew(version);
    },
  );

  // updates:simulateStatus (harness only; never registered in normal runs)
  if (isElectronHarnessRun()) {
    ipcMain.handle(
      IPC.UPDATES_SIMULATE_STATUS,
      (_event, request: unknown): IpcMutationResult => {
        if (!request || typeof request !== "object") {
          return { ok: false, error: "Invalid simulated update request." };
        }
        const { version, releaseNotesHtml } =
          request as Partial<SimulateUpdateStatusRequest>;
        if (
          typeof version !== "string" ||
          typeof releaseNotesHtml !== "string"
        ) {
          return { ok: false, error: "Invalid simulated update request." };
        }
        return simulateDownloadedUpdateForHarness({
          version,
          releaseNotesHtml,
        });
      },
    );
  }

  // settings:set (generic)
  ipcMain.handle(
    IPC.SETTINGS_SET,
    (_event, key: string, value: string): void => {
      if (
        typeof key !== "string" ||
        typeof value !== "string" ||
        key.length > 128 ||
        value.length > 100_000 ||
        key === YOUTUBE_API_KEY_SETTING
      ) {
        throw new Error("Invalid generic setting update.");
      }
      if (!isAllowedGenericSettingKey(key, isElectronHarnessRun()))
        throw new Error(
          "Setting is not available through the generic settings channel.",
        );
      if (!isValidGenericSettingValue(key, value)) {
        throw new Error("Invalid boolean setting value.");
      }
      if (key === "ntfy_server_url") {
        let parsed: URL;
        try {
          parsed = new URL(value);
        } catch {
          throw new Error("Invalid ntfy server URL.");
        }
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:")
          throw new Error("Invalid ntfy server URL.");
      }
      let persistedValue = value;
      if (key === "script_home_dir") {
        if (value.length > 32_768 || /[\u0000-\u001f\u007f]/.test(value)) {
          throw new Error("Invalid script directory path.");
        }
        if (value.trim()) {
          try {
            if (!statSync(value).isDirectory())
              throw new Error("Not a directory.");
            persistedValue = realpathSync(value);
          } catch {
            throw new Error("Script home must be an existing directory.");
          }
        } else {
          persistedValue = "";
        }
      }
      const previousValue =
        key === "script_home_dir" || key === REDDIT_DIGEST_SUBREDDITS_SETTING
          ? getSetting(key)
          : null;
      const featureId = getFeatureIdForSettingKey(key);
      const previousFeatureValue = featureId !== null ? getSetting(key) : null;
      const wasEnabled = featureId ? isFeatureEnabled(featureId) : null;
      setSetting(key, persistedValue);
      if (key === "script_home_dir" && previousValue !== persistedValue) {
        const db = getDb();
        db.prepare("DELETE FROM scripts").run();
        ensureBundledRedditDigestScript(db);
        syncScriptsFromHomeDir(db);
        for (const win of BrowserWindow.getAllWindows()) {
          win.webContents.send(IPC.SCRIPTS_UPDATED);
        }
      }
      if (key === REDDIT_DIGEST_SUBREDDITS_SETTING && previousValue !== value) {
        const db = getDb();
        const scriptId = ensureBundledRedditDigestScript(db);
        if (scriptId !== null) {
          refreshScriptSchedule(db, scriptId, { runOnAppStart: false });
        }
        emitScriptsUpdated();
      }

      if (key === "app_launch_at_login") {
        app.setLoginItemSettings({
          openAtLogin: value === "1" || value === "true",
        });
      }

      if (featureId !== null && wasEnabled !== null) {
        dispatchFeatureEnabledChangeWithRollback(
          featureId,
          isFeatureEnabled(featureId),
          wasEnabled,
          () => {
            if (previousFeatureValue === null) deleteSetting(key);
            else setSetting(key, previousFeatureValue);
          },
        );
      }
    },
  );

  // shell:openExternal
  ipcMain.handle(
    IPC.SHELL_OPEN_EXTERNAL,
    async (_event, url: string): Promise<void> => {
      const parsed = parseExternalHttpUrl(url);
      if (!parsed) throw new Error("Only HTTP and HTTPS links can be opened.");
      await shell.openExternal(parsed.toString());
    },
  );

  // shell:openPath
  ipcMain.handle(
    IPC.SHELL_OPEN_PATH,
    async (_event, folderPath: string): Promise<string> => {
      const configuredDirectory = getSetting("script_home_dir");
      if (
        typeof folderPath !== "string" ||
        folderPath.length > 32_768 ||
        !configuredDirectory
      ) {
        throw new Error("Only the configured script directory can be opened.");
      }
      let requestedRealPath: string;
      let configuredRealPath: string;
      try {
        const [requestedInfo, configuredInfo] = await Promise.all([
          stat(folderPath),
          stat(configuredDirectory),
        ]);
        if (!requestedInfo.isDirectory() || !configuredInfo.isDirectory()) {
          throw new Error(
            "The configured script path must be an existing directory.",
          );
        }
        [requestedRealPath, configuredRealPath] = await Promise.all([
          realpath(folderPath),
          realpath(configuredDirectory),
        ]);
      } catch {
        throw new Error(
          "The configured script path must be an existing directory.",
        );
      }
      if (!sameCanonicalPath(requestedRealPath, configuredRealPath)) {
        throw new Error("Only the configured script directory can be opened.");
      }
      return shell.openPath(requestedRealPath);
    },
  );

  // dialog:showOpenFolder
  ipcMain.handle(
    IPC.DIALOG_SHOW_OPEN_FOLDER,
    async (): Promise<string | null> => {
      const win = BrowserWindow.getFocusedWindow();
      const result = await dialog.showOpenDialog(
        win ?? new BrowserWindow({ show: false }),
        {
          properties: ["openDirectory"],
        },
      );
      return result.canceled || result.filePaths.length === 0
        ? null
        : result.filePaths[0];
    },
  );
}
