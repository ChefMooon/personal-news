import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addSummary,
  createHostTraceSummary,
  isTraceEnabled,
  redactUrl,
  trace,
} from "../trace";

describe("sports request tracing helpers", () => {
  afterEach(() => {
    delete process.env.PERSONAL_NEWS_SPORTS_TRACE;
    vi.restoreAllMocks();
  });

  it("redacts the SportsDB key while retaining pathname and query", () => {
    const safe = redactUrl(
      "https://www.thesportsdb.com/api/v1/json/123/eventsday.php?d=2026-12-03",
    );
    expect(safe).toEqual({
      host: "www.thesportsdb.com",
      path: "/api/v1/json/[redacted]/eventsday.php?d=2026-12-03",
    });
    expect(JSON.stringify(safe)).not.toContain("123");
  });

  it("stays silent unless explicitly enabled and never logs the provider key", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    delete process.env.PERSONAL_NEWS_SPORTS_TRACE;
    expect(isTraceEnabled()).toBe(false);
    trace({
      path: redactUrl("https://www.thesportsdb.com/api/v1/json/123/test.php")
        .path,
    });
    expect(info).not.toHaveBeenCalled();

    process.env.PERSONAL_NEWS_SPORTS_TRACE = "1";
    trace({
      path: redactUrl("https://www.thesportsdb.com/api/v1/json/123/test.php")
        .path,
    });
    expect(info).toHaveBeenCalledTimes(1);
    expect(info.mock.calls[0]?.[0]).toContain("[SportsTrace]");
    expect(info.mock.calls[0]?.[0]).not.toContain("123");
  });

  it("adds host summary values arithmetically", () => {
    const summary = createHostTraceSummary();
    addSummary(summary, { requests: 2, queueMs: 7, taskMs: 12, retries: 1 });
    addSummary(summary, {
      requests: 1,
      queueMs: 3,
      taskMs: 8,
      responses429: 1,
      timeouts: 1,
    });
    expect(summary).toEqual({
      requests: 3,
      queueMs: 10,
      throttleMs: 0,
      taskMs: 20,
      responses429: 1,
      timeouts: 1,
      retries: 1,
    });
  });
});
