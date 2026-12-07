import path from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";

const server = await createServer({
  configFile: path.resolve("vite.renderer-browser.config.mts"),
  logLevel: "error",
  server: { host: "127.0.0.1", port: 0 },
});
let browser;
const assert = (condition, message) => {
  if (!condition) throw Error(message);
};
const closeEnough = (actual, expected, tolerance = 0.2) =>
  Math.abs(actual - expected) <= tolerance;
try {
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1488, height: 1300 },
  });
  await page.addInitScript(() => {
    sessionStorage.setItem(
      "__rendererBrowserScenario",
      JSON.stringify({
        holdSync: true,
        syncProgress: { completed: 3, total: 8 },
      }),
    );
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`);

  const sportsDashboard = page.locator(
    '[data-dashboard-tab-id="pn_dev_fixture_dashboard_sports"]',
  );
  await sportsDashboard.click();
  const sportsWidget = page.locator(
    '[data-widget-instance-id="pn_dev_fixture_widget_sports_large"]',
  );
  await sportsWidget.waitFor();
  const sync = sportsWidget.getByRole("button", {
    name: "Refresh sports data",
  });
  const idleBox = await sync.boundingBox();
  await sync.click();
  await page.waitForFunction(() =>
    window.__rendererBrowserCalls.some(
      (call) => call.channel === "sports:refresh",
    ),
  );
  const sport = await page.evaluate(
    () =>
      window.__rendererBrowserCalls.find(
        (call) => call.channel === "sports:refresh",
      )?.args[0]?.sport,
  );
  assert(
    typeof sport === "string" && sport.length > 0,
    "Sports refresh should identify its selected sport",
  );
  const key = `sports:${sport}`;
  await page.evaluate(
    (syncKey) =>
      window.__rendererBrowserEmitSyncState([
        {
          key: syncKey,
          status: "running",
          origin: "manual",
          startedAt: Date.now(),
          progress: { completed: 3, total: 8 },
        },
      ]),
    key,
  );
  const stop = sportsWidget.getByRole("button", { name: "Stop sync" });
  await stop.waitFor();
  const runningBox = await stop.boundingBox();
  assert(
    idleBox &&
      runningBox &&
      closeEnough(idleBox.x, runningBox.x) &&
      closeEnough(idleBox.y, runningBox.y) &&
      closeEnough(idleBox.width, runningBox.width) &&
      closeEnough(idleBox.height, runningBox.height),
    `Sports sync button should preserve its box when progress appears: ${JSON.stringify({ idleBox, runningBox })}`,
  );

  const ring = stop.locator('svg circle[data-sync-ring-part="progress"]');
  const activity = stop.locator('svg circle[data-sync-ring-part="activity"]');
  const ringSvg = stop.locator("svg").first();
  const circumference = 2 * Math.PI * 10;
  const assertProgress = async (completed) => {
    await page.evaluate(
      ({ syncKey, count }) =>
        window.__rendererBrowserSetSyncProgress(syncKey, count, 8),
      { syncKey: key, count: completed },
    );
    await page.waitForFunction(
      ({ selector, expected }) => {
        const node = document.querySelector(selector);
        return (
          node &&
          Math.abs(Number(node.getAttribute("stroke-dashoffset")) - expected) <=
            0.2
        );
      },
      {
        selector:
          '[data-widget-instance-id="pn_dev_fixture_widget_sports_large"] [data-sync-ring-part="progress"]',
        expected: circumference * (1 - completed / 8),
      },
    );
    const offset = Number(await ring.getAttribute("stroke-dashoffset"));
    assert(
      closeEnough(offset, circumference * (1 - completed / 8)),
      `Expected ring offset for ${completed} of 8, got ${offset}`,
    );
    const activityStyle = await activity.evaluate((node) => ({
      animationName: getComputedStyle(node).animationName,
      display: getComputedStyle(node).display,
    }));
    assert(
      activityStyle.animationName !== "none" &&
        activityStyle.display !== "none",
      `Activity segment should be visible and animated at ${completed} of 8: ${JSON.stringify(activityStyle)}`,
    );
  };
  await assertProgress(0);
  const activityPaintsLast = await ringSvg.evaluate((svg) => {
    const parts = [...svg.querySelectorAll("circle")];
    return parts.at(-1)?.getAttribute("data-sync-ring-part") === "activity";
  });
  assert(
    activityPaintsLast,
    "Activity segment should be last in SVG paint order",
  );
  await assertProgress(7);
  await assertProgress(8);
  await assertProgress(3);
  await page.mouse.move(0, 0);
  await stop.hover();
  await page.waitForFunction(() => {
    const ring = document.querySelector(
      '[data-widget-instance-id="pn_dev_fixture_widget_sports_large"] svg:has(circle[data-sync-ring-part="progress"])',
    );
    return ring && getComputedStyle(ring).opacity === "0";
  });
  assert(
    (await ringSvg.evaluate((node) => getComputedStyle(node).opacity)) === "0",
    "Sports progress ring should hide on hover",
  );
  const tooltip = page.getByRole("tooltip");
  await tooltip.getByText("Stop sync", { exact: true }).waitFor();
  assert(
    (await tooltip.textContent())?.includes("Syncing 3 of 8"),
    `Tooltip should include known progress: ${await tooltip.textContent()}`,
  );
  const xIcon = stop.locator("svg").nth(1);
  assert(
    (await xIcon.evaluate((node) => getComputedStyle(node).opacity)) === "1",
    "Sports cancel X should appear on hover",
  );
  await page.mouse.move(0, 0);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await stop.focus();
  await page.waitForFunction(() => {
    const ring = document.querySelector(
      '[data-widget-instance-id="pn_dev_fixture_widget_sports_large"] svg:has(circle[data-sync-ring-part="progress"])',
    );
    return ring && getComputedStyle(ring).opacity === "0";
  });
  assert(
    await stop.evaluate((node) => node.matches(":focus-visible")),
    "Sports Sync control should show keyboard focus",
  );
  assert(
    (await xIcon.evaluate((node) => getComputedStyle(node).opacity)) === "1",
    "Sports cancel X should appear on keyboard focus",
  );
  assert(
    (await ringSvg.evaluate((node) => getComputedStyle(node).opacity)) === "0",
    "Sports progress ring should hide on keyboard focus",
  );

  const status = sportsWidget.getByRole("status");
  await status.getByText("Syncing, 3 of 8", { exact: true }).waitFor();
  await page.evaluate(
    (syncKey) => window.__rendererBrowserSetSyncProgress(syncKey, 4, 8),
    key,
  );
  await status.getByText("Syncing, 4 of 8", { exact: true }).waitFor();
  await page.evaluate(
    (syncKey) => window.__rendererBrowserSetSyncProgress(syncKey, 5, 8),
    key,
  );
  await page.waitForTimeout(100);
  assert(
    (await status.textContent()) === "Syncing, 4 of 8",
    "Progress within the same quartile should not announce another update",
  );
  await page.evaluate(
    (syncKey) => window.__rendererBrowserSetSyncProgress(syncKey, 6, 8),
    key,
  );
  await status.getByText("Syncing, 6 of 8", { exact: true }).waitFor();
  const updatedOffset = Number(await ring.getAttribute("stroke-dashoffset"));
  assert(
    closeEnough(updatedOffset, circumference * (1 - 6 / 8)),
    `Expected ring offset for 6 of 8, got ${updatedOffset}`,
  );

  await page.emulateMedia({ reducedMotion: "reduce" });
  assert(
    await page.evaluate(
      () => matchMedia("(prefers-reduced-motion: reduce)").matches,
    ),
    "Browser should enable reduced motion",
  );
  const transitionProperty = await ring.evaluate(
    (node) => getComputedStyle(node).transitionProperty,
  );
  assert(
    transitionProperty === "none",
    `Reduced motion should remove the ring transition, got ${transitionProperty}`,
  );
  assert(
    (await activity.evaluate((node) => getComputedStyle(node).display)) ===
      "none",
    "Reduced motion should hide the activity segment",
  );

  await page.getByRole("link", { name: "YouTube" }).click();
  const youtubeSync = page
    .getByRole("button", { name: "Sync", exact: true })
    .first();
  const youtubeIdleBox = await youtubeSync.boundingBox();
  await youtubeSync.click();
  await page.waitForFunction(() =>
    window.__rendererBrowserCalls.some(
      (call) => call.channel === "youtube:pollNow",
    ),
  );
  const youtubeStop = page.getByRole("button", { name: "Stop sync" }).first();
  await youtubeStop.waitFor();
  const youtubeRunningBox = await youtubeStop.boundingBox();
  assert(
    youtubeIdleBox &&
      youtubeRunningBox &&
      closeEnough(youtubeIdleBox.x, youtubeRunningBox.x) &&
      closeEnough(youtubeIdleBox.y, youtubeRunningBox.y) &&
      closeEnough(youtubeIdleBox.width, youtubeRunningBox.width) &&
      closeEnough(youtubeIdleBox.height, youtubeRunningBox.height),
    "YouTube sync button should preserve its box without known progress",
  );
  assert(
    (await youtubeStop.locator("svg.animate-spin").count()) === 1,
    "YouTube sync without known progress should keep the spinner",
  );
  const spinnerMotion = await youtubeStop
    .locator("svg.animate-spin")
    .evaluate((node) => getComputedStyle(node).animationName);
  assert(
    spinnerMotion === "none",
    `Reduced motion should suppress spinner animation, got ${spinnerMotion}`,
  );

  console.log(
    "PASS sync progress: Sports ring, tooltip, quartile announcements, focus, reduced motion, unknown-progress spinner",
  );
} finally {
  await browser?.close();
  await server.close();
}
