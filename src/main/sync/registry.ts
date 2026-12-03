import {
  isSyncKey,
  type SyncKey,
  type SyncProgress,
  type SyncRunState,
  type SyncStateSnapshot,
} from "../../shared/sync";

export type SyncOrigin = "manual" | "scheduled";
export type SyncOutcome<T> =
  | { status: "completed"; value: T; progress: SyncProgress }
  | { status: "cancelled"; value?: T; progress: SyncProgress }
  | { status: "skipped"; reason: "already-running" };

export interface SyncContext {
  key: SyncKey;
  origin: SyncOrigin;
  signal: AbortSignal;
  setTotal(total: number): void;
  unitDone(committed?: boolean): void;
  readonly progress: SyncProgress;
}

interface SyncEntry {
  state: SyncRunState;
  controller: AbortController;
  promise: Promise<SyncOutcome<unknown>>;
  total: number | null;
  completed: number;
  processed: number;
}

export function cancelFields<T>(outcome: SyncOutcome<T>): {
  cancelled?: boolean;
  progress?: SyncProgress;
} {
  return outcome.status === "cancelled"
    ? { cancelled: true, progress: outcome.progress }
    : {};
}

export class SyncStoppingError extends Error {
  constructor(
    message = "The previous sync is still stopping. Try again in a moment.",
  ) {
    super(message);
    this.name = "SyncStoppingError";
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === "AbortError"
    : Boolean(
        error &&
        typeof error === "object" &&
        "name" in error &&
        error.name === "AbortError",
      );
}

export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted)
    throw (
      signal.reason ??
      new DOMException("The operation was aborted", "AbortError")
    );
}

export function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      cleanup();
      reject(
        signal.reason ??
          new DOMException("The operation was aborted", "AbortError"),
      );
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export function raceWithAbort<T>(
  work: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      reject(
        signal.reason ??
          new DOMException("The operation was aborted", "AbortError"),
      );
    };
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error) => {
        cleanup();
        reject(error);
      },
    );
  });
}

export class SyncRegistry {
  private readonly entries = new Map<SyncKey, SyncEntry>();
  private readonly listeners = new Set<(snapshot: SyncStateSnapshot) => void>();
  private seq = 0;

  getSnapshot(): SyncStateSnapshot {
    return {
      seq: this.seq,
      runs: [...this.entries.values()].map(({ state }) => ({
        ...state,
        ...(state.progress ? { progress: { ...state.progress } } : {}),
      })),
    };
  }

  subscribe(listener: (snapshot: SyncStateSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  runSync<T>(
    key: SyncKey,
    origin: SyncOrigin,
    fn: (context: SyncContext) => Promise<T>,
  ): Promise<SyncOutcome<T>> {
    if (!isSyncKey(key))
      throw new TypeError(`Invalid sync key: ${String(key)}`);
    const existing = this.entries.get(key);
    if (existing) {
      if (origin === "scheduled")
        return Promise.resolve({
          status: "skipped",
          reason: "already-running",
        });
      if (existing.state.status === "stopping") throw new SyncStoppingError();
      return existing.promise as Promise<SyncOutcome<T>>;
    }
    const controller = new AbortController();
    let resolveRun!: (outcome: SyncOutcome<unknown>) => void;
    let rejectRun!: (error: unknown) => void;
    const runPromise = new Promise<SyncOutcome<unknown>>((resolve, reject) => {
      resolveRun = resolve;
      rejectRun = reject;
    });
    const entry: SyncEntry = {
      state: { key, status: "running", origin, startedAt: Date.now() },
      controller,
      promise: runPromise,
      total: null,
      completed: 0,
      processed: 0,
    };
    this.entries.set(key, entry);
    const progress = (): SyncProgress => ({
      total: entry.total ?? 0,
      completed: entry.completed,
    });
    const context: SyncContext = {
      key,
      origin,
      signal: controller.signal,
      setTotal: (total) => {
        entry.total = Math.max(0, Math.floor(total));
        entry.state = {
          ...entry.state,
          progress: { completed: entry.processed, total: entry.total ?? 0 },
        };
        this.broadcast();
      },
      unitDone: (committed = true) => {
        entry.processed += 1;
        if (committed) entry.completed += 1;
        entry.state = {
          ...entry.state,
          progress: { completed: entry.processed, total: entry.total ?? 0 },
        };
        this.broadcast();
      },
      get progress() {
        return progress();
      },
    };
    this.broadcast();
    void (async () => {
      let value: T | undefined;
      let failure: unknown;
      let didFail = false;
      try {
        value = await fn(context);
      } catch (error) {
        failure = error;
        didFail = true;
      }
      const finalProgress = progress();
      const allProcessed =
        finalProgress.total > 0 && entry.processed >= finalProgress.total;
      let outcome: SyncOutcome<T> | undefined;
      if (controller.signal.aborted && !allProcessed) {
        outcome = { status: "cancelled", value, progress: finalProgress };
      } else if (
        didFail &&
        !(controller.signal.aborted && allProcessed && isAbortError(failure))
      ) {
        this.entries.delete(key);
        this.broadcast();
        rejectRun(failure);
        return;
      } else {
        outcome = {
          status: "completed",
          value: value as T,
          progress: finalProgress,
        };
      }
      this.entries.delete(key);
      this.broadcast();
      resolveRun(outcome);
    })();
    return runPromise as Promise<SyncOutcome<T>>;
  }

  cancel(key: SyncKey): boolean {
    const entry = this.entries.get(key);
    if (!entry || entry.state.status === "stopping") return false;
    entry.state = { ...entry.state, status: "stopping" };
    entry.controller.abort(
      new DOMException("The sync was cancelled", "AbortError"),
    );
    this.broadcast();
    return true;
  }

  cancelMany(keys: readonly SyncKey[]): SyncKey[] {
    return keys.filter((key) => this.cancel(key));
  }

  abortAll(): void {
    for (const key of this.entries.keys()) this.cancel(key);
  }

  private broadcast(): void {
    const snapshot = { ...this.getSnapshot(), seq: ++this.seq };
    for (const listener of this.listeners) listener(snapshot);
  }
}

export const syncRegistry = new SyncRegistry();
