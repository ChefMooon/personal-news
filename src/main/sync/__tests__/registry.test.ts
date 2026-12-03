import { describe, expect, it, vi } from "vitest";
import {
  SyncRegistry,
  SyncStoppingError,
  abortableDelay,
  cancelFields,
  isAbortError,
  raceWithAbort,
  throwIfAborted,
} from "../registry";

describe("SyncRegistry", () => {
  it("broadcasts running and idle snapshots with increasing sequence numbers", async () => {
    const registry = new SyncRegistry();
    const snapshots: number[] = [];
    registry.subscribe((snapshot) => snapshots.push(snapshot.seq));
    const run = registry.runSync("weather", "manual", async (context) => {
      expect(context.progress).toEqual({ completed: 0, total: 0 });
      return 7;
    });
    await expect(run).resolves.toMatchObject({
      status: "completed",
      value: 7,
      progress: { completed: 0, total: 0 },
    });
    expect(snapshots).toEqual([1, 2]);
    expect(registry.getSnapshot()).toEqual({ seq: 2, runs: [] });
  });

  it("publishes attempted-unit progress, copies snapshots, and retains progress while stopping", async () => {
    const registry = new SyncRegistry();
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const snapshots: Array<{
      status: string;
      progress?: { completed: number; total: number };
    }> = [];
    registry.subscribe((snapshot) => {
      const run = snapshot.runs.find(({ key }) => key === "weather");
      if (run)
        snapshots.push({
          status: run.status,
          ...(run.progress ? { progress: { ...run.progress } } : {}),
        });
    });
    const run = registry.runSync("weather", "manual", async (context) => {
      context.setTotal(2);
      context.unitDone(false);
      await held;
    });

    expect(snapshots[0]).toEqual({ status: "running" });
    expect(registry.getSnapshot().runs[0].progress).toEqual({
      completed: 1,
      total: 2,
    });
    const mutableSnapshot = registry.getSnapshot();
    mutableSnapshot.runs[0].progress!.completed = 99;
    expect(registry.getSnapshot().runs[0].progress).toEqual({
      completed: 1,
      total: 2,
    });

    expect(registry.cancel("weather")).toBe(true);
    expect(registry.getSnapshot().runs[0]).toMatchObject({
      status: "stopping",
      progress: { completed: 1, total: 2 },
    });
    expect(snapshots).toContainEqual({
      status: "running",
      progress: { completed: 1, total: 2 },
    });
    expect(snapshots).toContainEqual({
      status: "stopping",
      progress: { completed: 1, total: 2 },
    });
    release();
    await expect(run).resolves.toMatchObject({
      status: "cancelled",
      progress: { completed: 0, total: 2 },
    });
  });

  it("joins manual runs and skips scheduled work for the same key", async () => {
    const registry = new SyncRegistry();
    let finish!: (value: number) => void;
    const work = new Promise<number>((resolve) => {
      finish = resolve;
    });
    const first = registry.runSync("weather", "manual", () => work);
    const joined = registry.runSync("weather", "manual", () =>
      Promise.resolve(99),
    );
    expect(
      await registry.runSync("weather", "scheduled", () => Promise.resolve(1)),
    ).toEqual({ status: "skipped", reason: "already-running" });
    expect(
      await registry.runSync("youtube", "scheduled", () => Promise.resolve(1)),
    ).toMatchObject({ status: "completed", value: 1 });
    finish(3);
    expect(await joined).toEqual(await first);
    expect(
      await registry.runSync("weather", "scheduled", () => Promise.resolve(4)),
    ).toMatchObject({ status: "completed", value: 4 });
  });

  it("lets an initial running broadcast reentrantly join the actual run promise", async () => {
    const registry = new SyncRegistry();
    let release!: (value: number) => void;
    const work = new Promise<number>((resolve) => {
      release = resolve;
    });
    let joined: Promise<unknown> | undefined;
    registry.subscribe((snapshot) => {
      if (
        snapshot.runs.some(
          (run) => run.key === "weather" && run.status === "running",
        )
      ) {
        joined = registry.runSync("weather", "manual", async () => 99);
      }
    });
    const original = registry.runSync("weather", "manual", () => work);
    release(5);
    expect(joined).toBeDefined();
    expect(await joined).toMatchObject({ status: "completed", value: 5 });
    expect(await original).toMatchObject({ status: "completed", value: 5 });
  });

  it("lets a setTotal broadcast reentrantly join the actual run promise", async () => {
    const registry = new SyncRegistry();
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let joined: Promise<unknown> | undefined;
    registry.subscribe((snapshot) => {
      if (snapshot.seq === 2)
        joined = registry.runSync("weather", "manual", async () => 99);
    });
    const original = registry.runSync("weather", "manual", async (context) => {
      context.setTotal(1);
      await held;
      context.unitDone();
      return 6;
    });
    expect(joined).toBeDefined();
    release();
    expect(await joined).toMatchObject({ status: "completed", value: 6 });
    expect(await original).toMatchObject({ status: "completed", value: 6 });
  });

  it("rejects manual joining after a run starts stopping", async () => {
    const registry = new SyncRegistry();
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const run = registry.runSync("weather", "manual", async ({ signal }) => {
      await held;
      throwIfAborted(signal);
    });
    expect(registry.cancel("weather")).toBe(true);
    expect(() =>
      registry.runSync("weather", "manual", async () => undefined),
    ).toThrow(SyncStoppingError);
    release();
    await expect(run).resolves.toMatchObject({ status: "cancelled" });
  });

  it("marks runs stopping, aborts them, and supports bulk cancellation and abortAll", async () => {
    const registry = new SyncRegistry();
    const seen: boolean[] = [];
    const makeRun = (key: "weather" | "youtube") =>
      registry.runSync(key, "manual", async ({ signal }) => {
        await new Promise<void>((resolve) =>
          signal.addEventListener(
            "abort",
            () => {
              seen.push(signal.aborted);
              resolve();
            },
            { once: true },
          ),
        );
      });
    const weather = makeRun("weather");
    const youtube = makeRun("youtube");
    expect(registry.cancelMany(["weather"])).toEqual(["weather"]);
    registry.abortAll();
    await Promise.all([weather, youtube]);
    expect(seen).toEqual([true, true]);
    expect(registry.getSnapshot().runs).toEqual([]);
  });

  it("reports cancellation after partial work and completion when all units committed", async () => {
    const registry = new SyncRegistry();
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const partial = registry.runSync("weather", "manual", async (ctx) => {
      ctx.setTotal(3);
      ctx.unitDone();
      await held;
      return "partial";
    });
    registry.cancel("weather");
    release();
    const partialOutcome = await partial;
    expect(partialOutcome).toMatchObject({
      status: "cancelled",
      value: "partial",
      progress: { total: 3, completed: 1 },
    });
    expect(cancelFields(partialOutcome)).toEqual({
      cancelled: true,
      progress: { total: 3, completed: 1 },
    });

    let releaseComplete!: () => void;
    const done = new Promise<void>((resolve) => {
      releaseComplete = resolve;
    });
    const complete = registry.runSync("youtube", "manual", async (ctx) => {
      ctx.setTotal(1);
      ctx.unitDone();
      await done;
      return "all";
    });
    registry.cancel("youtube");
    releaseComplete();
    await expect(complete).resolves.toMatchObject({
      status: "completed",
      value: "all",
      progress: { total: 1, completed: 1 },
    });
  });

  it("converts abort failures to cancellation and propagates ordinary errors after cleanup", async () => {
    const registry = new SyncRegistry();
    await expect(
      registry.runSync("weather", "manual", async () => {
        throw new DOMException("aborted", "AbortError");
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    const failure = new Error("network failure");
    await expect(
      registry.runSync("youtube", "manual", async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(registry.getSnapshot().runs).toEqual([]);
  });

  it("broadcasts idle cleanup before resolving the run", async () => {
    const registry = new SyncRegistry();
    let emptyAtResolve = false;
    registry.subscribe((snapshot) => {
      if (snapshot.runs.length === 0) emptyAtResolve = true;
    });
    await registry.runSync("weather", "manual", async () => "ok");
    expect(emptyAtResolve).toBe(true);
  });
});

describe("sync abort helpers", () => {
  it("classifies and throws abort errors", () => {
    expect(isAbortError(new DOMException("cancelled", "AbortError"))).toBe(
      true,
    );
    expect(isAbortError(new Error("other"))).toBe(false);
    const controller = new AbortController();
    controller.abort();
    expect(() => throwIfAborted(controller.signal)).toThrow();
  });

  it("cancels delays and races when aborted", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const delay = abortableDelay(1000, controller.signal);
    controller.abort();
    await expect(delay).rejects.toMatchObject({ name: "AbortError" });
    const controller2 = new AbortController();
    const raced = raceWithAbort(new Promise(() => {}), controller2.signal);
    controller2.abort();
    await expect(raced).rejects.toMatchObject({ name: "AbortError" });
    vi.useRealTimers();
  });
});
