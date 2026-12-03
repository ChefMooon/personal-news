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
try {
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1488, height: 1300 },
  });
  await page.addInitScript(() => {
    sessionStorage.setItem(
      "__rendererBrowserScenario",
      JSON.stringify({ holdSync: true }),
    );
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`);
  const dashboard = (id) =>
    page.locator(`[data-dashboard-tab-id="pn_dev_fixture_dashboard_${id}"]`);
  await page.getByRole("link", { name: "YouTube" }).click();
  const youtubeSync = page
    .getByRole("button", { name: "Sync", exact: true })
    .first();
  await youtubeSync.focus();
  await youtubeSync.evaluate((node) => {
    window.syncFocusControl = node;
  });
  await youtubeSync.click();
  await page.waitForFunction(() =>
    window.__rendererBrowserCalls.some(
      (call) => call.channel === "youtube:pollNow",
    ),
  );
  await page.waitForFunction(() =>
    document.querySelector('button[aria-label="Stop sync"]'),
  );
  const stop = page.getByRole("button", { name: "Stop sync" }).first();
  assert(
    await stop.evaluate(
      (node) =>
        node === window.syncFocusControl && document.activeElement === node,
    ),
    "Focus should stay on the same YouTube button as it enters syncing",
  );
  const xIcon = stop.locator("svg").nth(1);
  await stop.hover();
  assert(
    (await xIcon.evaluate((node) => getComputedStyle(node).opacity)) === "1",
    "YouTube cancel X should appear on hover",
  );
  await page.mouse.move(0, 0);
  await page.waitForFunction(() => {
    const button = [
      ...document.querySelectorAll('button[aria-label="Stop sync"]'),
    ].find((node) => node.getBoundingClientRect().width > 0);
    return (
      button &&
      getComputedStyle(button.querySelectorAll("svg")[1]).opacity === "0"
    );
  });
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await stop.focus();
  assert(
    await stop.evaluate((node) => node.matches(":focus-visible")),
    "YouTube Sync control should have keyboard-visible focus",
  );
  await page.waitForFunction(() => {
    const button = document.activeElement;
    return (
      button?.getAttribute("aria-label") === "Stop sync" &&
      button.matches(":focus-visible") &&
      getComputedStyle(button.querySelectorAll("svg")[1]).opacity === "1"
    );
  });
  assert(
    (await xIcon.evaluate((node) => getComputedStyle(node).opacity)) === "1",
    "YouTube cancel X should appear on keyboard focus",
  );
  await page.keyboard.press("Enter");
  const stopping = page.getByRole("button", { name: "Stopping sync" }).first();
  await stopping.waitFor({ timeout: 3000 }).catch(async () => {
    throw Error(
      `Expected stopping state; sync calls: ${JSON.stringify(await page.evaluate(() => window.__rendererBrowserCalls.filter((call) => call.channel?.startsWith("sync:"))))}`,
    );
  });
  assert(
    await stopping.evaluate(
      (node) =>
        node === window.syncFocusControl && document.activeElement === node,
    ),
    "Focus should stay on the same YouTube button as it enters stopping",
  );
  assert(
    (await stopping.getAttribute("aria-disabled")) === "true",
    "Stopping sync must be aria-disabled",
  );
  const youtubePollCount = await page.evaluate(
    () =>
      window.__rendererBrowserCalls.filter(
        (call) => call.channel === "youtube:pollNow",
      ).length,
  );
  await stopping.dispatchEvent("click");
  assert(
    (await stopping.getAttribute("aria-label")) === "Stopping sync",
    "Repeated activation check must occur while cancellation is still stopping",
  );
  const pollCountAfterStoppingClick = await page.evaluate(
    () =>
      window.__rendererBrowserCalls.filter(
        (call) => call.channel === "youtube:pollNow",
      ).length,
  );
  assert(
    pollCountAfterStoppingClick === youtubePollCount,
    `Activating Stopping sync must not start another poll (${youtubePollCount} -> ${pollCountAfterStoppingClick}; calls=${JSON.stringify(await page.evaluate(() => window.__rendererBrowserCalls.filter((call) => call.channel === "youtube:pollNow")))})`,
  );
  await page
    .getByRole("button", { name: "Sync", exact: true })
    .first()
    .waitFor();
  await page.getByText("Stopped, 1 of 3 updated.").waitFor();
  assert(
    await page.evaluate(
      () =>
        document.activeElement === window.syncFocusControl &&
        document.activeElement?.getAttribute("aria-label") === "Sync",
    ),
    "Focus should stay on the same YouTube button after cancellation returns to idle",
  );

  await page.getByRole("link", { name: "Dashboard" }).click();
  await dashboard("astronomy").click();
  const astronomyWidgets = page.locator(
    '[data-widget-instance-id^="pn_dev_fixture_widget_astronomy_"]',
  );
  await astronomyWidgets.nth(2).waitFor();
  assert(
    (await astronomyWidgets.count()) === 3,
    "Expected three Astronomy instances for shared-state parity",
  );
  await page.evaluate(() =>
    window.__rendererBrowserEmitSyncState([
      {
        key: "astronomy",
        status: "running",
        origin: "scheduled",
        startedAt: Date.now(),
      },
    ]),
  );
  for (const index of [0, 1, 2])
    await astronomyWidgets
      .nth(index)
      .getByRole("button", { name: "Stop sync" })
      .waitFor();
  await page.evaluate(() => window.__rendererBrowserEmitSyncState([]));
  for (const index of [0, 1, 2])
    await astronomyWidgets
      .nth(index)
      .getByRole("button", { name: /refresh astronomy/i })
      .waitFor();

  await page.getByRole("link", { name: "Dashboard" }).click();
  await dashboard("weather").click();
  const weatherWidgets = page.locator(
    '[data-widget-instance-id^="pn_dev_fixture_widget_weather_"]',
  );
  await weatherWidgets.first().waitFor();
  await page.setViewportSize({ width: 1488, height: 1300 });
  const weatherSync = weatherWidgets
    .first()
    .getByRole("button", { name: "Refresh weather data" });
  await page.evaluate(() =>
    window.__rendererBrowserEmitSyncState([
      {
        key: "weather",
        status: "running",
        origin: "scheduled",
        startedAt: Date.now(),
      },
    ]),
  );
  await weatherWidgets
    .nth(0)
    .getByRole("button", { name: "Stop sync" })
    .waitFor();
  await weatherWidgets
    .nth(1)
    .getByRole("button", { name: "Stop sync" })
    .waitFor();
  await weatherWidgets
    .nth(2)
    .getByRole("button", { name: "Stop sync" })
    .waitFor();
  assert(
    (await weatherWidgets.count()) === 3,
    "Expected all three Weather sizes",
  );
  await weatherWidgets
    .nth(0)
    .getByRole("button", { name: "Stop sync" })
    .focus();
  await page.keyboard.press("Enter");
  await page.getByText("Stopped, 1 of 3 updated.").last().waitFor();
  await weatherWidgets
    .nth(1)
    .getByRole("button", { name: "Refresh weather data" })
    .waitFor();
  const viewport = page.viewportSize();
  const initialGridWidth = await page
    .locator(".dashboard-grid")
    .evaluate((grid) => grid.getBoundingClientRect().width);
  await page.setViewportSize({
    width: Math.round(viewport.width + 620 - initialGridWidth),
    height: 1500,
  });
  await page.waitForFunction(() => {
    const grid = document.querySelector(".dashboard-grid");
    return grid && Math.abs(grid.getBoundingClientRect().width - 620) < 20;
  });
  await page.waitForFunction(() => {
    const grid = document.querySelector(".dashboard-grid");
    const rect = grid?.getBoundingClientRect();
    return (
      rect &&
      [
        ...grid.querySelectorAll(
          '[data-widget-instance-id^="pn_dev_fixture_widget_weather_"]',
        ),
      ].every((widget) => {
        const box = widget.getBoundingClientRect();
        return box.left >= rect.left - 2 && box.right <= rect.right + 2;
      })
    );
  });
  const narrowProjection = await page.evaluate(() => {
    const grid = document.querySelector(".dashboard-grid");
    const gridRect = grid.getBoundingClientRect();
    const widgets = [
      ...grid.querySelectorAll(
        '[data-widget-instance-id^="pn_dev_fixture_widget_weather_"]',
      ),
    ];
    return {
      gridWidth: gridRect.width,
      widgets: widgets.map((widget) => {
        const rect = widget.getBoundingClientRect();
        return {
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          width: rect.width,
        };
      }),
      gridLeft: gridRect.left,
      gridRight: gridRect.right,
    };
  });
  assert(
    narrowProjection.gridWidth >= 600 && narrowProjection.gridWidth < 768,
    `Weather dashboard should measure within the established 620px 1-column projection (grid width ${narrowProjection.gridWidth}px)`,
  );
  assert(
    narrowProjection.widgets.length === 3 &&
      narrowProjection.widgets.every(
        (widget) =>
          Math.abs(widget.left - narrowProjection.gridLeft) < 2 &&
          widget.right <= narrowProjection.gridRight + 2,
      ) &&
      narrowProjection.widgets.every(
        (widget, index) =>
          index === 0 ||
          widget.top >= narrowProjection.widgets[index - 1].bottom,
      ),
    `All Weather widgets should fit within and occupy one vertically stacked dashboard column: ${JSON.stringify(narrowProjection)}`,
  );
  await page.evaluate(() =>
    window.__rendererBrowserEmitSyncState([
      {
        key: "weather",
        status: "running",
        origin: "scheduled",
        startedAt: Date.now(),
      },
    ]),
  );
  await weatherWidgets
    .nth(1)
    .getByRole("button", { name: "Stop sync" })
    .waitFor();
  await page.getByRole("link", { name: "YouTube" }).click();
  await page.getByRole("link", { name: "Dashboard" }).click();
  await dashboard("weather").click();
  await weatherWidgets
    .nth(2)
    .getByRole("button", { name: "Stop sync" })
    .waitFor();
  await weatherWidgets
    .nth(2)
    .getByRole("button", { name: "Stop sync" })
    .click();
  await page.getByText("Stopped, 1 of 3 updated.").last().waitFor();
  await weatherWidgets
    .nth(0)
    .getByRole("button", { name: "Refresh weather data" })
    .waitFor();
  await weatherWidgets
    .nth(1)
    .getByRole("button", { name: "Refresh weather data" })
    .waitFor();
  const weatherRefreshCount = () =>
    page.evaluate(
      () =>
        window.__rendererBrowserCalls.filter(
          (call) => call.channel === "weather:refresh",
        ).length,
    );
  await weatherSync.click();
  await page.waitForFunction(
    () =>
      window.__rendererBrowserCalls.filter(
        (call) => call.channel === "weather:refresh",
      ).length >= 1,
  );
  await weatherWidgets
    .first()
    .getByRole("button", { name: "Stop sync" })
    .click();
  await page.getByText("Stopped, 1 of 3 updated.").last().waitFor();
  await weatherSync.waitFor();
  await weatherSync.click();
  await page.waitForFunction(
    () =>
      window.__rendererBrowserCalls.filter(
        (call) => call.channel === "weather:refresh",
      ).length >= 2,
  );
  assert(
    (await weatherRefreshCount()) === 2,
    "Retry after cancelling a manual Weather refresh should invoke a second refresh immediately",
  );
  assert(
    (await page
      .getByText(/Please wait .* before refreshing again\./)
      .count()) === 0,
    "Cancelled Weather refresh should not retain its cooldown",
  );

  await page.emulateMedia({ reducedMotion: "reduce" });
  const animationNames = await page
    .locator(
      '[data-widget-instance-id^="pn_dev_fixture_widget_weather_"] svg.animate-spin',
    )
    .evaluateAll((nodes) =>
      nodes.map((node) => getComputedStyle(node).animationName),
    );
  assert(
    animationNames.length > 0 &&
      animationNames.every((name) => name === "none"),
    "Reduced motion should set the sync spinner animation-name to none",
  );
  console.log(
    "PASS sync cancellation: YouTube manual, scheduled shared Weather state, narrow layout, cooldown, reduced motion",
  );
} finally {
  await browser?.close();
  await server.close();
}
