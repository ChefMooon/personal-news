import {
  isSupportedSport,
  SUPPORTED_SPORTS,
  type SupportedSport,
} from "./sports";

export type SyncKey =
  | "weather"
  | "astronomy"
  | "youtube"
  | "saved_posts"
  | `sports:${SupportedSport}`
  | `sports-badges:${SupportedSport}`;

export function isSyncKey(value: unknown): value is SyncKey {
  if (
    value === "weather" ||
    value === "astronomy" ||
    value === "youtube" ||
    value === "saved_posts"
  )
    return true;
  if (typeof value !== "string") return false;
  const match = /^(sports|sports-badges):(.+)$/.exec(value);
  return Boolean(match && isSupportedSport(match[2]));
}

export function sportsKey(sport: SupportedSport): SyncKey {
  return `sports:${sport}`;
}

export function sportsBadgeKey(sport: SupportedSport): SyncKey {
  return `sports-badges:${sport}`;
}

export function syncKeysForSports(
  sports: readonly SupportedSport[],
): SyncKey[] {
  return SUPPORTED_SPORTS.filter((sport) => sports.includes(sport)).map(
    sportsKey,
  );
}

export function formatStoppedNote(progress: SyncProgress): string {
  return progress.total === 0
    ? "Stopped."
    : `Stopped, ${progress.completed} of ${progress.total} updated.`;
}

export interface SyncProgress {
  completed: number;
  total: number;
}

export interface SyncCancelFields {
  cancelled?: boolean;
  progress?: SyncProgress;
}

export interface SyncRunState {
  key: SyncKey;
  status: "running" | "stopping";
  origin: "manual" | "scheduled";
  startedAt: number;
  /** Completed counts attempted units, including units that did not commit. */
  progress?: SyncProgress;
}

export interface SyncStateSnapshot {
  seq: number;
  runs: SyncRunState[];
}

export interface SyncCancelRequest {
  keys: SyncKey[];
}

export interface SyncCancelResult {
  ok: boolean;
  error: string | null;
  cancelledKeys: SyncKey[];
}
