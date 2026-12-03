import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { toast } from "sonner";
import {
  IPC,
  type SyncKey,
  type SyncProgress,
  type SyncStateSnapshot,
} from "../../../shared/ipc-types";

export type SyncStatus = "idle" | "syncing" | "stopping";

let snapshot: SyncStateSnapshot = { seq: -1, runs: [] };
const listeners = new Set<() => void>();
let unsubscribeFromIpc: (() => void) | null = null;
let subscriptionGeneration = 0;

function notify(): void {
  listeners.forEach((listener) => listener());
}

function applySnapshot(next: SyncStateSnapshot): void {
  if (next.seq <= snapshot.seq) return;
  snapshot = next;
  notify();
}

function isSyncStateSnapshot(value: unknown): value is SyncStateSnapshot {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as SyncStateSnapshot).seq === "number" &&
    Array.isArray((value as SyncStateSnapshot).runs)
  );
}

export function subscribeToSyncState(listener: () => void): () => void {
  listeners.add(listener);
  if (!unsubscribeFromIpc) {
    const generation = ++subscriptionGeneration;
    unsubscribeFromIpc = window.api.on(
      IPC.SYNC_STATE_CHANGED,
      (payload: unknown) => {
        if (
          generation === subscriptionGeneration &&
          isSyncStateSnapshot(payload)
        )
          applySnapshot(payload);
      },
    );
    void window.api
      .invoke(IPC.SYNC_GET_STATE)
      .then((payload: unknown) => {
        if (
          generation === subscriptionGeneration &&
          listeners.size > 0 &&
          isSyncStateSnapshot(payload)
        ) {
          applySnapshot(payload);
        }
      })
      .catch((error: unknown) => {
        console.error("Failed to load sync state:", error);
      });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      unsubscribeFromIpc?.();
      unsubscribeFromIpc = null;
      subscriptionGeneration += 1;
      snapshot = { seq: -1, runs: [] };
    }
  };
}

export function getSyncStateSnapshot(): SyncStateSnapshot {
  return snapshot;
}

export function deriveSyncStatus(
  runs: SyncStateSnapshot["runs"],
  keys: readonly SyncKey[],
  localPending: boolean,
): SyncStatus {
  const matchingRuns = runs.filter((run) => keys.includes(run.key));
  if (matchingRuns.some((run) => run.status === "stopping")) return "stopping";
  if (localPending || matchingRuns.length > 0) return "syncing";
  return "idle";
}

export function deriveSyncProgress(
  runs: SyncStateSnapshot["runs"],
  keys: readonly SyncKey[],
): SyncProgress | null {
  const matchingRuns = runs.filter((run) => keys.includes(run.key));
  if (
    matchingRuns.length === 0 ||
    matchingRuns.some((run) => !run.progress || run.progress.total <= 0)
  )
    return null;
  // This sums only currently active runs, so the aggregate can move backwards when completed runs leave the snapshot.
  return matchingRuns.reduce<SyncProgress>(
    (sum, run) => ({
      completed: sum.completed + run.progress!.completed,
      total: sum.total + run.progress!.total,
    }),
    { completed: 0, total: 0 },
  );
}

export function deriveSyncButtonStatus(
  sharedStatus: SyncStatus,
  localPending: boolean,
  stopRequested: boolean,
): SyncStatus {
  if (stopRequested) return "stopping";
  if (localPending && sharedStatus === "idle") return "syncing";
  return sharedStatus;
}

export async function cancelSync(keys: readonly SyncKey[]) {
  return window.api.invoke(IPC.SYNC_CANCEL, { keys: [...keys] });
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export function useSyncState(keys: readonly SyncKey[]) {
  const keysKey = keys.filter((key) => key.length > 0).join("\u0000");
  const stableKeys = useMemo(
    () => (keysKey ? (keysKey.split("\u0000") as SyncKey[]) : []),
    [keysKey],
  );
  const current = useSyncExternalStore(
    subscribeToSyncState,
    getSyncStateSnapshot,
    getSyncStateSnapshot,
  );
  const status = deriveSyncStatus(current.runs, stableKeys, false);
  const progress =
    status === "syncing" ? deriveSyncProgress(current.runs, stableKeys) : null;
  const cancelForKeys = useCallback(async () => {
    return cancelSync(stableKeys);
  }, [stableKeys]);
  return { status, progress, cancelSync: cancelForKeys };
}

export function useSyncButton<T>({
  keys,
  start,
  onSettled,
}: {
  keys: readonly SyncKey[];
  start: () => Promise<T>;
  onSettled?: (result: T) => void | Promise<void>;
}) {
  const {
    status: sharedStatus,
    progress: sharedProgress,
    cancelSync: cancel,
  } = useSyncState(keys);
  const [localPending, setLocalPending] = useState(false);
  const [stopRequested, setStopRequested] = useState(false);
  const status = deriveSyncButtonStatus(
    sharedStatus,
    localPending,
    stopRequested,
  );

  useEffect(() => {
    if (sharedStatus === "idle" && stopRequested && !localPending) {
      setStopRequested(false);
    }
  }, [localPending, sharedStatus, stopRequested]);

  const handleCancel = useCallback(async () => {
    setStopRequested(true);
    try {
      const result = await cancel();
      if (
        typeof result === "object" &&
        result !== null &&
        "ok" in result &&
        result.ok === false
      ) {
        const message =
          "error" in result && typeof result.error === "string"
            ? result.error
            : "The sync could not be cancelled.";
        setStopRequested(false);
        toast.error(message);
      }
    } catch (error) {
      setStopRequested(false);
      toast.error(errorMessage(error, "Failed to cancel sync."));
    }
  }, [cancel]);

  const onClick = useCallback(async () => {
    if (status === "stopping") return;
    if (status === "syncing") {
      await handleCancel();
      return;
    }
    setLocalPending(true);
    let result: T;
    try {
      result = await start();
    } catch (error) {
      setLocalPending(false);
      toast.error(errorMessage(error, "Failed to start sync."));
      return;
    }

    setLocalPending(false);
    try {
      await onSettled?.(result);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to refresh after sync."));
    }
  }, [handleCancel, onSettled, start, status]);

  return {
    status,
    progress: status === "syncing" ? sharedProgress : null,
    onClick,
  };
}
