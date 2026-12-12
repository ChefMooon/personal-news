// Captures README screenshots of a curated dashboard in the basic light and
// dark themes, using the renderer-only browser preview and its synthetic
// fixtures (no Electron, no database, no real data).
//
//   npm run capture:readme-screenshots
//   node scripts/capture-readme-screenshots.mjs --features [sports astronomy]
//
// Output: dashboard or feature light/dark pairs in docs/images/.
// Edit SHOWCASE_LAYOUT below to change what the screenshots show.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import { installRendererBrowserApi, loadRendererBrowserFixtures } from "./renderer-browser-shared.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = path.join(root, "docs", "images");
const VIEWPORT = { width: 1680, height: 1300 };

// Instance ids and configs come from the shared dashboard fixtures, so the
// widgets render the same synthetic content as the preview and Electron harness.
// Width/height come from each size's fixed footprint; only x/y are honored
// (12-column grid, row height 40px, gap 16px).
const SHOWCASE_LAYOUT = [
  { moduleId: "weather", size: "small", x: 0, y: 0 },
  { moduleId: "sports", size: "small", x: 6, y: 0 },
  { moduleId: "astronomy", size: "small", x: 0, y: 6 },
  { moduleId: "saved_posts", size: "small", x: 6, y: 6 },
  { moduleId: "youtube", size: "medium", x: 0, y: 12 },
];

const server = await createServer({
  configFile: path.join(root, "vite.renderer-browser.config.mts"),
  logLevel: "error",
  server: { host: "127.0.0.1", port: 0, strictPort: true },
});
let browser;
const captures = new Map();

try {
  await server.listen();
  const { port } = server.httpServer.address();
  const presets = await server.ssrLoadModule(
    path
      .join(root, "src/main/dev-test-data/definitions/dashboard-presets.ts")
      .replaceAll("\\", "/"),
  );
  const { normalizeWidgetLayout } = await server.ssrLoadModule(
    path.join(root, "src/shared/dashboard-grid.ts").replaceAll("\\", "/"),
  );

  const instances = {};
  const geometry = {};
  const order = [];
  for (const item of SHOWCASE_LAYOUT) {
    const preset = presets.DASHBOARD_FIXTURE_PRESETS.find(
      (p) => p.moduleId === item.moduleId,
    );
    const id = presets.fixtureWidgetId(item.moduleId, item.size);
    order.push(id);
    instances[id] = {
      instanceId: id,
      moduleId: item.moduleId,
      label: preset.name,
      size: item.size,
    };
    geometry[id] = { x: item.x, y: item.y, w: 1, h: 1 };
  }
  const layout = normalizeWidgetLayout({
    layout_version: 2,
    widget_order: order,
    widget_instances: instances,
    widget_visibility: Object.fromEntries(order.map((id) => [id, true])),
    widget_geometry: geometry,
  });
  const scenario = {
    dashboardViewsOverride: {
      view_order: ["readme_showcase"],
      views: {
        readme_showcase: {
          id: "readme_showcase",
          name: "Dashboard",
          icon: "layout",
          layout,
        },
      },
    },
  };

  const fixtures = await loadRendererBrowserFixtures(server, Date.parse("2026-06-15T12:00:00Z"));
  const initScript = `(${installRendererBrowserApi.toString()})(${JSON.stringify(fixtures)});`;
  await mkdir(outputDir, { recursive: true });
  browser = await chromium.launch({ headless: true });
  if (process.argv.includes("--features")) {
    const featureText = new Map();
    for (const theme of ["light", "dark"]) {
    const context = await browser.newContext({
      colorScheme: theme,
      viewport: VIEWPORT,
      deviceScaleFactor: 1,
    });
    // Override only the mocked browser API; these examples never reach Electron.
    await context.route("**/__renderer-browser/init.js", async (route) => {
      const script = initScript;
      const examples = [
        {
          id: 1,
          name: "Morning briefing",
          description: "Collect a local summary for the day.",
          file_path: "C:\\Scripts\\morning_briefing.py",
          interpreter: "python",
          args: null,
          schedule: null,
          enabled: 1,
          created_at: 1781524800,
          started_at: 1781524800,
          finished_at: 1781524860,
          exit_code: 0,
          is_stale: false,
        },
        {
          id: 2,
          name: "Archive highlights",
          description: "Organize saved highlights into a local archive.",
          file_path: "C:\\Scripts\\archive_highlights.py",
          interpreter: "python",
          args: null,
          schedule: null,
          enabled: 0,
          created_at: 1781524800,
          started_at: null,
          finished_at: null,
          exit_code: null,
          is_stale: false,
        },
      ];
      await route.fulfill({
        contentType: "text/javascript",
        body: `${script}
;{ const original = window.api.invoke; window.api.invoke = async (channel, ...args) => {
  if (channel === "scripts:getAll") return ${JSON.stringify(examples)};
  const result = await original(channel, ...args);
  if (["sports:getTrackedTeams", "sports:getTodayEvents", "sports:getLeagues"].includes(channel)) return result.filter(item => item.sport === "Baseball");
  if (channel === "astronomy:getSnapshot" && result) {
    const snapshot = structuredClone(result);
    snapshot.groups.planets.data = [];
    snapshot.groups.events.data = snapshot.groups.events.data.slice(0, 1);
    return snapshot;
  }
  return result;
}; }`,
      });
    });
    const page = await context.newPage();
    const weatherViews = fixtures.views.filter((view) => view.id !== presets.fixtureViewId("reddit_digest"));
    await page.addInitScript((views) => {
      if (location.pathname !== "/") return;
      sessionStorage.setItem("__rendererBrowserScenario", JSON.stringify({
        settingsOverrides: { reddit_digest_enabled: "false" },
        dashboardViewsOverride: {
          view_order: views.map((view) => view.id),
          views: Object.fromEntries(views.map((view) => [view.id, view])),
        },
      }));
    }, weatherViews);
    await page.clock.setFixedTime(new Date("2026-06-15T12:00:00Z"));
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    for (const [name, route] of [
      ["youtube", "/youtube"],
      ["saved-posts", "/saved-posts"],
      ["sports", "/sports"],
      ["weather", "/"],
      ["astronomy", "/astronomy/details"],
      ["scripts", "/scripts"],
    ]) {
      if (process.argv.length > 3 && !process.argv.slice(3).includes(name))
        continue;
      await page.setViewportSize(name === "weather" ? { width: 1680, height: 1900 } : VIEWPORT);
      await page.goto(`http://127.0.0.1:${port}${route}`, {
        waitUntil: "networkidle",
      });
      await page.locator("main").first().waitFor();
      if (name === "weather") {
        await page.locator('[data-dashboard-tab-id="pn_dev_fixture_dashboard_weather"]').click();
        await page.getByText("Fixture City").first().waitFor();
        await page.getByText("Fixture Atoll").first().waitFor();
        await page.locator("body").click({ position: { x: 5, y: 5 } });
        await page.mouse.move(0, 0);
      }
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(2000);
      if (name === "weather") {
        if (await page.getByText("Reddit Digest", { exact: true }).count())
          throw new Error("Reddit Digest is present in the Weather capture");
        if (await page.evaluate(() => window.api.invoke("settings:get", "reddit_digest_enabled")) !== "false")
          throw new Error("Reddit Digest was not disabled in the Weather fixture");
      }
      if (name === "saved-posts") {
        const skip = page.getByRole("button", { name: "Skip Setup" });
        if (await skip.isVisible()) await skip.click();
        await page.getByText("Synthetic saved post with notes").waitFor();
      }
      if (name === "scripts")
        await page.getByText("Morning briefing").waitFor();
      if (name === "youtube")
        await page
          .getByText("Synthetic video 1", { exact: false })
          .first()
          .waitFor();
      if (name === "sports")
        await page.getByText("Fixture Owls").first().waitFor();
      if (name === "astronomy") {
        await page.getByText("MOON DETAILS").waitFor();
      }
      if (await page.locator('[role="dialog"]').count())
        throw new Error(`Unexpected dialog on ${name}`);
      if (
        (await page.evaluate(() => document.documentElement.dataset.theme)) !==
        theme
      )
        throw new Error(`Expected ${theme} theme on ${name}`);
      if (errors.length)
        throw new Error(`Page errors (${name}): ${errors.join("; ")}`);
      const text = await page.locator("main").first().innerText();
      if (theme === "light") featureText.set(name, text);
      else if (featureText.get(name) !== text) throw new Error(`Main text differs for ${name}`);
      captures.set(`${name}-${theme}`, await page.screenshot());
    }
    await context.close();
    }
  } else
    for (const theme of ["light", "dark"]) {
      const context = await browser.newContext({
        colorScheme: theme, // the default "system" theme follows this
        viewport: VIEWPORT,
        deviceScaleFactor: 1.5,
      });
      await context.addInitScript((value) => {
        sessionStorage.setItem(
          "__rendererBrowserScenario",
          JSON.stringify(value),
        );
      }, scenario);
      await context.route("**/__renderer-browser/init.js", (route) =>
        route.fulfill({ contentType: "text/javascript", body: initScript }),
      );
      const page = await context.newPage();
      await page.clock.setFixedTime(new Date("2026-06-15T12:00:00Z"));
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${port}/`, {
        waitUntil: "networkidle",
      });
      await page.locator("[data-dashboard-tab-id]").first().waitFor();
      const resolved = await page.evaluate(
        () => document.documentElement.dataset.theme,
      );
      if (resolved !== theme)
        throw new Error(`Expected ${theme} theme, got ${resolved}`);
      // Let widgets finish loading and animating before capture.
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(1500);
      captures.set(theme, await page.screenshot({ fullPage: false }));
      if (errors.length)
        throw new Error(`Page errors (${theme}): ${errors.join("; ")}`);
      await context.close();
    }
} finally {
  await browser?.close();
  await server.close();
}

if (captures.size && process.argv.includes("--features")) {
  const dimensions = (png) => [png.readUInt32BE(16), png.readUInt32BE(20)];
  for (const [key, png] of captures) {
    if (!key.endsWith("-light")) continue;
    const name = key.slice(0, -6);
    const light = dimensions(png);
    const dark = dimensions(captures.get(`${name}-dark`));
    if (light[0] !== dark[0] || light[1] !== dark[1]) throw new Error(`Dimensions differ for ${name}`);
    console.log(`${name}: ${light.join("x")}; main text matches`);
  }
  for (const [key, png] of captures) await writeFile(path.join(outputDir, `${key}.png`), png);
} else if (captures.size) {
  const dimensions = (png) => [png.readUInt32BE(16), png.readUInt32BE(20)];
  const light = dimensions(captures.get("light"));
  const dark = dimensions(captures.get("dark"));
  if (light[0] !== dark[0] || light[1] !== dark[1])
    throw new Error(`Dashboard screenshot dimensions differ: light ${light.join("x")}, dark ${dark.join("x")}`);
  for (const [theme, png] of captures) {
    const file = path.join(outputDir, `dashboard-${theme}.png`);
    await writeFile(file, png);
    console.log(`Saved ${path.relative(root, file)} (${light.join("x")})`);
  }
}
