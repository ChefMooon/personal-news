import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../harness-mode", () => ({ isElectronHarnessRun: () => true }));

describe("sports API cancellation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("aborts an active fetch once without retrying or setting a cooldown", async () => {
    vi.resetModules();
    let fetchSignal: AbortSignal | undefined;
    const fetchMock = vi.fn(
      (_input: string | URL | Request, init?: RequestInit) => {
        fetchSignal = init?.signal as AbortSignal;
        return new Promise<Response>((_resolve, reject) => {
          fetchSignal?.addEventListener(
            "abort",
            () => reject(new DOMException("aborted", "AbortError")),
            { once: true },
          );
        });
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    const api = await import("../api");
    const controller = new AbortController();
    const request = api.runWithSportsSignal(controller.signal, () =>
      api.searchTeams("Cancel", "Basketball"),
    );
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    controller.abort();
    await expect(request).rejects.toThrow();
    expect(fetchSignal?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("releases the provider queue promptly when a queued request is cancelled", async () => {
    vi.resetModules();
    const api = await import("../api");
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ teams: [] }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const blocked = api.runWithSportsSignal(controller.signal, () =>
      api.searchTeams("First", "Basketball"),
    );
    controller.abort();
    await expect(blocked).rejects.toThrow();
    await expect(api.searchTeams("Second", "Basketball")).resolves.toEqual([]);
  });

  it("keeps an aborted waiter from releasing the queue ahead of its predecessor", async () => {
    vi.resetModules();
    let startFirst!: () => void;
    let finishFirst!: (response: Response) => void;
    const firstStarted = new Promise<void>((resolve) => {
      startFirst = resolve;
    });
    const firstResponse = new Promise<Response>((resolve) => {
      finishFirst = resolve;
    });
    const fetchMock = vi.fn(() => {
      if (fetchMock.mock.calls.length === 1) {
        startFirst();
        return firstResponse;
      }
      return Promise.resolve(
        new Response(JSON.stringify({ teams: [] }), { status: 200 }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const api = await import("../api");
    const firstController = new AbortController();
    const first = api.runWithSportsSignal(firstController.signal, () =>
      api.searchTeams("Held", "Basketball"),
    );
    await firstStarted;

    const secondController = new AbortController();
    const second = api.runWithSportsSignal(secondController.signal, () =>
      api.searchTeams("Cancelled waiter", "Basketball"),
    );
    secondController.abort();
    await expect(second).rejects.toThrow();

    const third = api.searchTeams("Third", "Basketball");
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    finishFirst(new Response(JSON.stringify({ teams: [] }), { status: 200 }));
    await expect(first).resolves.toEqual([]);
    await expect(third).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("relays an abort that occurs during the request to the transport", async () => {
    vi.resetModules();
    let fetchSignal: AbortSignal | undefined;
    const fetchMock = vi.fn(
      (_input: string | URL | Request, init?: RequestInit) => {
        fetchSignal = init?.signal as AbortSignal;
        return new Promise<Response>((_resolve, reject) => {
          fetchSignal?.addEventListener(
            "abort",
            () => reject(new DOMException("aborted", "AbortError")),
            { once: true },
          );
        });
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    const api = await import("../api");
    const controller = new AbortController();
    const request = api.runWithSportsSignal(controller.signal, () =>
      api.searchTeams("Midrequest", "Basketball"),
    );
    await vi.waitFor(() => expect(fetchSignal).toBeDefined());
    controller.abort();
    await expect(request).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
