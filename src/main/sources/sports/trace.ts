const TRACE_PREFIX = "[SportsTrace]";
let startedAt: number | undefined;

export function isTraceEnabled(): boolean {
  return process.env.PERSONAL_NEWS_SPORTS_TRACE === "1";
}

export function redactUrl(value: string): { host: string; path: string } {
  try {
    const url = new URL(value);
    const path = `${url.pathname}${url.search}`.replace(
      /(\/json\/)[^/]+(?=\/|$)/i,
      "$1[redacted]",
    );
    return { host: url.hostname, path };
  } catch {
    return { host: "unknown", path: "[invalid-url]" };
  }
}

export function trace(event: Record<string, unknown>): void {
  if (!isTraceEnabled()) return;
  startedAt ??= Date.now();
  const record = { t: Math.max(0, Date.now() - startedAt), ...event };
  console.info(`${TRACE_PREFIX} ${JSON.stringify(record)}`);
}

export type HostTraceSummary = {
  requests: number;
  queueMs: number;
  throttleMs: number;
  taskMs: number;
  responses429: number;
  timeouts: number;
  retries: number;
};

export function createHostTraceSummary(): HostTraceSummary {
  return {
    requests: 0,
    queueMs: 0,
    throttleMs: 0,
    taskMs: 0,
    responses429: 0,
    timeouts: 0,
    retries: 0,
  };
}

export function addSummary(
  summary: HostTraceSummary,
  values: Partial<HostTraceSummary>,
): HostTraceSummary {
  for (const key of Object.keys(summary) as (keyof HostTraceSummary)[]) {
    summary[key] += values[key] ?? 0;
  }
  return summary;
}
