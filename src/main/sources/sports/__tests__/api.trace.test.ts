import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../harness-mode", () => ({ isElectronHarnessRun: () => true }));

describe("sports API trace records", () => {
  afterEach(() => {
    delete process.env.PERSONAL_NEWS_SPORTS_TRACE;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function flushTrace(
    summaryCount = 1,
  ): Promise<Record<string, unknown>[]> {
    await vi.waitFor(() =>
      expect(
        vi
          .mocked(console.info)
          .mock.calls.filter((call) =>
            String(call[0]).includes('"kind":"summary"'),
          ),
      ).toHaveLength(summaryCount),
    );
    return vi
      .mocked(console.info)
      .mock.calls.map((call) =>
        JSON.parse(String(call[0]).replace(/^\[SportsTrace\] /, "")),
      );
  }

  it("correlates successful attempts with slots and emits a redacted summary", async () => {
    vi.resetModules();
    process.env.PERSONAL_NEWS_SPORTS_TRACE = "1";
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ teams: [] }), { status: 200 }),
      ),
    );
    const api = await import("../api");
    await expect(
      api.searchTeams("TraceSuccess", "Basketball"),
    ).resolves.toEqual([]);

    const records = await flushTrace();
    const slot = records.find(
      (record) => record.kind === "slot" && record.phase === "enqueue",
    );
    const attempt = records.find((record) => record.kind === "attempt");
    const summary = records.find((record) => record.kind === "summary");
    expect(slot).toMatchObject({ requestId: attempt?.id, attempt: 1 });
    expect(attempt).toMatchObject({ outcome: "ok", status: 200, attempt: 1 });
    expect(summary).toMatchObject({
      requests: 1,
      taskMs: expect.any(Number),
      retries: 0,
    });
    expect(JSON.stringify(records)).not.toContain("/json/123");
  });

  it("records a terminal HTTP failure and counts retries accurately", async () => {
    vi.resetModules();
    process.env.PERSONAL_NEWS_SPORTS_TRACE = "1";
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(new Response("temporary", { status: 503 }))
        .mockResolvedValueOnce(new Response("bad request", { status: 400 })),
    );
    const api = await import("../api");
    await expect(api.searchTeams("TraceFailure", "Basketball")).rejects.toThrow(
      "HTTP 400",
    );

    const records = await flushTrace(2);
    expect(records.filter((record) => record.kind === "attempt")).toHaveLength(
      2,
    );
    expect(records.filter((record) => record.kind === "attempt")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          outcome: "http-503",
          status: 503,
          retryDelayMs: 1000,
        }),
        expect.objectContaining({
          outcome: "http-400",
          status: 400,
          retryDelayMs: 0,
        }),
      ]),
    );
    const summaries = records.filter((record) => record.kind === "summary");
    expect(
      summaries.reduce((total, item) => total + Number(item.requests), 0),
    ).toBe(2);
    expect(
      summaries.reduce((total, item) => total + Number(item.retries), 0),
    ).toBe(1);
    expect(
      summaries.reduce((total, item) => total + Number(item.responses429), 0),
    ).toBe(0);
  });

  it("records cancellation once and emits one queue summary", async () => {
    vi.resetModules();
    process.env.PERSONAL_NEWS_SPORTS_TRACE = "1";
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    let fetchSignal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((_input: string | URL | Request, init?: RequestInit) => {
        fetchSignal = init?.signal as AbortSignal;
        return new Promise<Response>((_resolve, reject) =>
          fetchSignal?.addEventListener(
            "abort",
            () => reject(new DOMException("aborted", "AbortError")),
            { once: true },
          ),
        );
      }),
    );
    const api = await import("../api");
    const controller = new AbortController();
    const pending = api.runWithSportsSignal(controller.signal, () =>
      api.searchTeams("TraceAbort", "Basketball"),
    );
    await vi.waitFor(() => expect(fetchSignal).toBeDefined());
    controller.abort();
    await expect(pending).rejects.toThrow();

    const records = await flushTrace();
    expect(records.filter((record) => record.kind === "summary")).toHaveLength(
      1,
    );
    expect(
      records.filter(
        (record) =>
          record.kind === "slot" &&
          record.phase === "task" &&
          record.outcome === "abort",
      ),
    ).toHaveLength(1);
    expect(records.find((record) => record.kind === "attempt")).toMatchObject({
      outcome: "abort",
    });
    expect(records.find((record) => record.kind === "summary")).toMatchObject({
      requests: 1,
      timeouts: 0,
    });
  });

  it("keeps disabled tracing silent and creates no trace summary", async () => {
    vi.resetModules();
    delete process.env.PERSONAL_NEWS_SPORTS_TRACE;
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ teams: [] }), { status: 200 }),
      ),
    );
    const api = await import("../api");
    await expect(
      api.searchTeams("TraceDisabled", "Basketball"),
    ).resolves.toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(info).not.toHaveBeenCalled();
  });
});
