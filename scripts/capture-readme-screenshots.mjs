// Captures README screenshots of a curated dashboard in the basic light and
// dark themes, using the renderer-only browser preview and its synthetic
// fixtures (no Electron, no database, no real data).
//
//   npm run capture:readme-screenshots
//
// Output: docs/images/dashboard-light.png and docs/images/dashboard-dark.png
// Edit SHOWCASE_LAYOUT below to change what the screenshots show.
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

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

try {
  await server.listen();
  const { port } = server.httpServer.address();
  const presets = await server.ssrLoadModule(
    path.join(root, "src/main/dev-test-data/definitions/dashboard-presets.ts").replaceAll("\\", "/"),
  );
  const { normalizeWidgetLayout } = await server.ssrLoadModule(
    path.join(root, "src/shared/dashboard-grid.ts").replaceAll("\\", "/"),
  );

  const instances = {};
  const geometry = {};
  const order = [];
  for (const item of SHOWCASE_LAYOUT) {
    const preset = presets.DASHBOARD_FIXTURE_PRESETS.find((p) => p.moduleId === item.moduleId);
    const id = presets.fixtureWidgetId(item.moduleId, item.size);
    order.push(id);
    instances[id] = { instanceId: id, moduleId: item.moduleId, label: preset.name, size: item.size };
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
      views: { readme_showcase: { id: "readme_showcase", name: "Dashboard", icon: "layout", layout } },
    },
  };

  await mkdir(outputDir, { recursive: true });
  browser = await chromium.launch({ headless: true });
  for (const theme of ["light", "dark"]) {
    const context = await browser.newContext({
      colorScheme: theme, // the default "system" theme follows this
      viewport: VIEWPORT,
      deviceScaleFactor: 1.5,
    });
    await context.addInitScript((value) => {
      sessionStorage.setItem("__rendererBrowserScenario", JSON.stringify(value));
    }, scenario);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
    await page.locator("[data-dashboard-tab-id]").first().waitFor();
    const resolved = await page.evaluate(() => document.documentElement.dataset.theme);
    if (resolved !== theme) throw new Error(`Expected ${theme} theme, got ${resolved}`);
    // Let widgets finish loading and animating before capture.
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => new Promise((r) => setTimeout(r, 1500)));
    const file = path.join(outputDir, `dashboard-${theme}.png`);
    await page.screenshot({ path: file, fullPage: false });
    if (errors.length) throw new Error(`Page errors (${theme}): ${errors.join("; ")}`);
    console.log(`Saved ${path.relative(root, file)}`);
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
