import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const hookMocks = vi.hoisted(() => ({
  pendingChanges: [] as unknown[],
  toastError: vi.fn(),
}));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useSyncExternalStore: () => ({ seq: 1, runs: [] }),
    useMemo: (factory: () => unknown) => factory(),
    useCallback: (callback: unknown) => callback,
    useEffect: () => {},
    useState: (initial: unknown) => [initial, (value: unknown) => hookMocks.pendingChanges.push(value)],
  };
});
vi.mock("sonner", () => ({ toast: { error: hookMocks.toastError } }));

import { deriveSyncButtonStatus, deriveSyncStatus, getSyncStateSnapshot, subscribeToSyncState, useSyncButton, useSyncState } from "./useSyncState";
import { IPC, type SyncKey } from "../../../shared/ipc-types";

const handlers: Array<(payload: unknown) => void> = [];
let initialState: Promise<unknown>;
const unsubscribe = vi.fn();
const invoke = vi.fn(() => initialState);
const on = vi.fn((_channel: string, handler: (payload: unknown) => void) => {
  handlers.push(handler);
  return unsubscribe;
});

beforeEach(() => {
  handlers.length = 0;
  vi.clearAllMocks();
  initialState = Promise.resolve({ seq: 0, runs: [] });
  vi.stubGlobal("window", { api: { invoke, on } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("deriveSyncStatus", () => {
  const keys = ["weather", "youtube"] as const;

  it("matches across keys and gives stopping precedence over local pending", () => {
    expect(deriveSyncStatus([], keys, false)).toBe("idle");
    expect(deriveSyncStatus([], keys, true)).toBe("syncing");
    expect(deriveSyncStatus([
      { key: "weather", status: "running", origin: "manual", startedAt: 1 },
    ], keys, false)).toBe("syncing");
    expect(deriveSyncStatus([
      { key: "weather", status: "running", origin: "manual", startedAt: 1 },
      { key: "youtube", status: "stopping", origin: "manual", startedAt: 2 },
    ], keys, true)).toBe("stopping");
  });

  it("keeps a requested stop in stopping state while the main snapshot is still idle", () => {
    expect(deriveSyncButtonStatus("idle", true, true)).toBe("stopping");
    expect(deriveSyncButtonStatus("syncing", false, true)).toBe("stopping");
    expect(deriveSyncButtonStatus("idle", false, false)).toBe("idle");
  });

  it("awaits async onSettled after clearing pending and reports its rejection", async () => {
    hookMocks.pendingChanges.length = 0;
    hookMocks.toastError.mockClear();
    const result = { ok: true, cancelled: false };
    const start = vi.fn(async () => result);
    const onSettled = vi.fn(async (value: typeof result) => {
      expect(value).toBe(result);
      expect(hookMocks.pendingChanges).toEqual([true, false]);
      throw new Error("Refresh failed");
    });
    const action = useSyncButton({ keys: ["weather"], start, onSettled });

    await action.onClick();

    expect(start).toHaveBeenCalledOnce();
    expect(onSettled).toHaveBeenCalledWith(result);
    expect(hookMocks.pendingChanges).toEqual([true, false]);
    expect(hookMocks.toastError).toHaveBeenCalledWith("Refresh failed");
  });

  it("subscribes before reading state and ignores an older initial response", async () => {
    let resolveInitial!: (value: unknown) => void;
    initialState = new Promise((resolve) => { resolveInitial = resolve; });
    const changed = vi.fn();
    const cleanup = subscribeToSyncState(changed);
    expect(on).toHaveBeenCalledOnce();
    expect(invoke).toHaveBeenCalledOnce();
    handlers[0]({ seq: 5, runs: [{ key: "weather", status: "running", origin: "manual", startedAt: 3 }] });
    resolveInitial({ seq: 4, runs: [] });
    await Promise.resolve();
    expect(getSyncStateSnapshot()).toEqual({
      seq: 5,
      runs: [{ key: "weather", status: "running", origin: "manual", startedAt: 3 }],
    });
    cleanup();
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(getSyncStateSnapshot()).toEqual({ seq: -1, runs: [] });
  });

  it("ignores an initial response that resolves after unsubscribe and resubscribe", async () => {
    let resolveFirst!: (value: unknown) => void;
    initialState = new Promise((resolve) => { resolveFirst = resolve; });
    const cleanupFirst = subscribeToSyncState(vi.fn());
    cleanupFirst();

    let resolveSecond!: (value: unknown) => void;
    initialState = new Promise((resolve) => { resolveSecond = resolve; });
    const cleanupSecond = subscribeToSyncState(vi.fn());
    const current = { seq: 2, runs: [{ key: "weather", status: "running", origin: "manual", startedAt: 2 }] };
    handlers[1](current);
    resolveFirst({ seq: 90, runs: [] });
    await Promise.resolve();
    expect(getSyncStateSnapshot()).toEqual(current);

    resolveSecond({ seq: 3, runs: [] });
    await Promise.resolve();
    expect(getSyncStateSnapshot()).toEqual({ seq: 3, runs: [] });
    cleanupSecond();
  });

  it("logs an initial state read failure and retains a newer event snapshot", async () => {
    let rejectInitial!: (error: Error) => void;
    initialState = new Promise((_resolve, reject) => { rejectInitial = reject; });
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    const cleanup = subscribeToSyncState(vi.fn());
    const latest = { seq: 9, runs: [{ key: "weather", status: "running", origin: "manual", startedAt: 1 }] };
    handlers[0](latest);
    rejectInitial(new Error("IPC unavailable"));
    await Promise.resolve();
    await Promise.resolve();
    expect(logError).toHaveBeenCalledWith("Failed to load sync state:", expect.any(Error));
    expect(getSyncStateSnapshot()).toEqual(latest);
    cleanup();
    logError.mockRestore();
  });

  it("filters empty keys before cancelling sync", async () => {
    const keys = ["", "weather", ""] as SyncKey[];
    const state = useSyncState(keys);
    await state.cancelSync();
    expect(invoke).toHaveBeenCalledWith(IPC.SYNC_CANCEL, { keys: ["weather"] });
  });

  it("passes no keys when the hook receives only empty keys", async () => {
    const state = useSyncState(["", ""] as unknown as SyncKey[]);
    await state.cancelSync();
    expect(invoke).toHaveBeenCalledWith(IPC.SYNC_CANCEL, { keys: [] });
  });
});
