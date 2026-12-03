import { mkdir } from "node:fs/promises";
import path from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = process.cwd();
const timestamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
const artifactDir = path.join(root, "artifacts", "update-toasts", timestamp);
const server = await createServer({
  configFile: path.join(root, "vite.renderer-browser.config.mts"),
  logLevel: "error",
  server: { host: "127.0.0.1", port: 0, strictPort: true },
});
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
let browser;
const captures = [];
const contrastResults = [];

async function openPage(theme, width = 1280) {
  const context = await browser.newContext({
    colorScheme: theme,
    viewport: { width, height: 800 },
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`);
  await page.locator("[data-dashboard-tab-id]").first().waitFor();
  await page.evaluate((selectedTheme) => {
    document.documentElement.dataset.theme = selectedTheme;
    window.updateToastCapture = {
      status: {
        state: "idle",
        supported: true,
        currentVersion: "99.1.0",
        downloadedReady: false,
      },
    };
    const originalInvoke = window.api.invoke.bind(window.api);
    window.api.invoke = (channel, ...args) => {
      if (channel === "updates:getStatus")
        return Promise.resolve(window.updateToastCapture.status);
      if (channel === "updates:installUpdate") {
        const requested = {
          ...window.updateToastCapture.status,
          state: "downloaded",
          installRequested: true,
          operationPhase: "install-requested",
          message: "Install and restart requested.",
        };
        window.updateToastCapture.status = requested;
        window.__rendererBrowserEmit("updates:status", requested);
        return Promise.resolve({ ok: true });
      }
      return originalInvoke(channel, ...args);
    };
  }, theme);
  return { context, page, errors };
}

async function emit(page, payload) {
  await page.evaluate((status) => {
    window.updateToastCapture.status = status;
    window.__rendererBrowserEmit("updates:status", status);
  }, payload);
}

async function getToast(page, kind, { expectedLink = kind === "ready" } = {}) {
  const card = page.locator(`[data-update-toast="${kind}"]`);
  await card.waitFor({ state: "visible" });
  await page.waitForFunction((selector) => {
    const node = document
      .querySelector(selector)
      ?.closest("[data-sonner-toast]");
    return node?.getAttribute("data-mounted") === "true";
  }, `[data-update-toast="${kind}"]`);
  await waitForSettled(page, card);
  for (const [name, selector] of [
    ["title", "[data-update-toast-title='true']"],
    ["description", "[data-update-toast-description='true']"],
    ["icon", "[data-update-toast-icon='true']"],
  ]) {
    assert(
      (await card.locator(selector).count()) === 1,
      `${kind} toast is missing its ${name} node`,
    );
  }
  assert(
    (await card
      .getByRole("button", { name: "Install and restart" })
      .count()) === (kind === "ready" ? 1 : 0),
    `${kind} toast has an unexpected install action`,
  );
  assert(
    (await card.getByRole("button", { name: "See what's new" }).count()) ===
      (expectedLink ? 1 : 0),
    `${kind} toast has an unexpected release-notes link`,
  );
  const listItem = card.locator("xpath=ancestor::*[@data-sonner-toast][1]");
  return { card, listItem };
}

async function waitForSettled(page, locator) {
  await page.waitForFunction(
    (element) => {
      if (!element?.isConnected) return false;
      const activeFiniteAnimations = element
        .getAnimations({ subtree: true })
        .filter(
          (animation) =>
            Number.isFinite(animation.effect?.getComputedTiming().endTime) &&
            animation.playState === "running",
        );
      return activeFiniteAnimations.length === 0;
    },
    await locator.elementHandle(),
  );
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
}

async function screenshotToast(page, listItem, filename) {
  const bounds = await listItem.boundingBox();
  assert(bounds, `Toast is not visible for ${filename}`);
  const viewport = page.viewportSize();
  const padding = 24;
  const x = Math.max(0, bounds.x - padding);
  const y = Math.max(0, bounds.y - padding);
  const right = Math.min(viewport.width, bounds.x + bounds.width + padding);
  const bottom = Math.min(viewport.height, bounds.y + bounds.height + padding);
  const output = path.join(artifactDir, filename);
  await page.screenshot({
    path: output,
    clip: { x, y, width: right - x, height: bottom - y },
  });
  captures.push(output);
}

async function screenshotStack(page, listItems, filename) {
  const bounds = await Promise.all(listItems.map((item) => item.boundingBox()));
  assert(bounds.every(Boolean), `Toast stack is not visible for ${filename}`);
  const viewport = page.viewportSize();
  const padding = 24;
  const x = Math.max(0, Math.min(...bounds.map((box) => box.x)) - padding);
  const y = Math.max(0, Math.min(...bounds.map((box) => box.y)) - padding);
  const right = Math.min(
    ...[
      viewport.width,
      Math.max(...bounds.map((box) => box.x + box.width)) + padding,
    ],
  );
  const bottom = Math.min(
    ...[
      viewport.height,
      Math.max(...bounds.map((box) => box.y + box.height)) + padding,
    ],
  );
  const output = path.join(artifactDir, filename);
  await page.screenshot({
    path: output,
    clip: { x, y, width: right - x, height: bottom - y },
  });
  captures.push(output);
}

async function pixelColor(page, color) {
  return page.evaluate((value) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d");
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
  }, color);
}

function luminance([r, g, b]) {
  const linear = [r, g, b].map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function ratio(foreground, background) {
  const values = [luminance(foreground), luminance(background)].sort(
    (a, b) => b - a,
  );
  return Number(((values[0] + 0.05) / (values[1] + 0.05)).toFixed(2));
}

async function assertContrast(page, theme, kind, card) {
  const colors = await card.evaluate((element) => {
    const title = element.querySelector("[data-update-toast-title='true']");
    const body = element.querySelector(
      "[data-update-toast-description='true']",
    );
    const link = [...element.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("See what's new"),
    );
    const action = [...element.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Install and restart"),
    );
    const iconTile = element.querySelector("[data-update-toast-icon='true']");
    const read = (node) =>
      node && {
        foreground: getComputedStyle(node).color,
        background: getComputedStyle(node).backgroundColor,
      };
    return {
      title: title && {
        ...read(title),
        background: getComputedStyle(element).backgroundColor,
      },
      body: read(body),
      link: read(link),
      action: read(action),
      icon: read(iconTile),
      card: getComputedStyle(element).backgroundColor,
    };
  });
  const pairs = [];
  for (const [name, pair, min, required] of [
    ["title", colors.title, 4.5, true],
    [
      "body",
      colors.body && { ...colors.body, background: colors.card },
      4.5,
      true,
    ],
    [
      "link",
      colors.link && { ...colors.link, background: colors.card },
      4.5,
      kind === "ready",
    ],
    ["button", colors.action, 4.5, kind === "ready"],
    ["icon", colors.icon, 3, true],
  ]) {
    assert(
      pair || !required,
      `${theme}/${kind} toast is missing the required ${name} contrast target`,
    );
    if (!pair) continue;
    const foreground = await pixelColor(page, pair.foreground);
    const background = await pixelColor(page, pair.background);
    const value = ratio(foreground, background);
    assert(
      value >= min,
      `${theme}/${kind} ${name} contrast ${value}:1 is below ${min}:1`,
    );
    pairs.push({ name, ratio: value, minimum: min });
  }
  contrastResults.push({ theme, kind, pairs });
}

async function assertTooltipContrast(page, theme, kind) {
  const tooltip = page.getByRole("tooltip");
  await tooltip.waitFor({ state: "visible" });
  await waitForSettled(page, tooltip);
  const colors = await tooltip.evaluate((element) => ({
    foreground: getComputedStyle(element).color,
    background: getComputedStyle(element).backgroundColor,
  }));
  const foreground = await pixelColor(page, colors.foreground);
  const background = await pixelColor(page, colors.background);
  const value = ratio(foreground, background);
  assert(
    value >= 4.5,
    `${theme}/${kind} tooltip text contrast ${value}:1 is below 4.5:1`,
  );
  contrastResults.push({
    theme,
    kind,
    pairs: [{ name: "tooltip", ratio: value, minimum: 4.5 }],
  });
}

async function captureKind(theme, kind, status, expectedText) {
  const { context, page, errors } = await openPage(theme);
  try {
    await emit(page, status);
    const { card, listItem } = await getToast(page, kind);
    if (expectedText) await card.getByText(expectedText).waitFor();
    await assertContrast(page, theme, kind, card);
    const closeButton = card.getByRole("button", {
      name: "Close notification",
    });
    await closeButton.focus();
    await assertTooltipContrast(page, theme, kind);
    await closeButton.evaluate((element) => element.blur());
    await page.getByRole("tooltip").waitFor({ state: "hidden" });
    await waitForSettled(page, card);
    await screenshotToast(page, listItem, `${theme}-${kind}.png`);
    assert(
      errors.length === 0,
      `${theme}/${kind} page errors: ${errors.join("; ")}`,
    );
  } finally {
    await context.close();
  }
}

try {
  await mkdir(artifactDir, { recursive: true });
  await server.listen();
  browser = await chromium.launch({ headless: true });

  const cases = [
    [
      "available",
      {
        state: "available",
        operationOrigin: "manual",
        version: "99.1.0",
        message: "available",
      },
      "Update 99.1.0 is available.",
    ],
    [
      "ready",
      {
        state: "downloaded",
        downloadedReady: true,
        version: "99.1.0",
        downloadedReleaseNotes: {
          sections: [
            {
              heading: "Highlights",
              blocks: [
                {
                  type: "paragraph",
                  inline: [
                    { type: "text", value: "Release notes are available." },
                  ],
                },
              ],
            },
          ],
        },
      },
      "Update 99.1.0 is ready.",
    ],
    [
      "up-to-date",
      {
        state: "not-available",
        operationOrigin: "manual",
        currentVersion: "99.1.0",
        message: "latest",
      },
      "You are already on the latest version.",
    ],
    [
      "error",
      {
        state: "error",
        message:
          "The update server returned an unexpected response. Please try again.",
      },
      "Update error",
    ],
  ];
  for (const theme of ["dark", "light"]) {
    for (const [kind, state, text] of cases)
      await captureKind(theme, kind, state, text);
  }

  for (const theme of ["dark", "light"]) {
    const { context, page, errors } = await openPage(theme);
    try {
      await emit(page, {
        state: "downloaded",
        downloadedReady: true,
        version: "99.1.0",
        downloadedReleaseNotes: {
          sections: [
            {
              heading: "Highlights",
              blocks: [
                {
                  type: "paragraph",
                  inline: [
                    { type: "text", value: "Release notes are available." },
                  ],
                },
              ],
            },
          ],
        },
      });
      const { card, listItem } = await getToast(page, "ready");
      await card.getByRole("button", { name: "Install and restart" }).click();
      const requested = await getToast(page, "install-requested");
      await requested.card
        .getByText("Install and restart requested.")
        .waitFor();
      await assertContrast(page, theme, "install-requested", requested.card);
      await screenshotToast(
        page,
        requested.listItem,
        `${theme}-install-requested.png`,
      );
      assert(
        errors.length === 0,
        `${theme}/install-requested page errors: ${errors.join("; ")}`,
      );
      // Keep the ready toast visible until the install request has visibly replaced it.
      await listItem.waitFor({ state: "hidden" });
    } finally {
      await context.close();
    }
  }

  {
    const { context, page, errors } = await openPage("dark", 360);
    try {
      await emit(page, {
        state: "downloaded",
        downloadedReady: true,
        version: "99.1.0",
        downloadedReleaseNotes: {
          sections: [
            {
              heading: "Highlights",
              blocks: [
                {
                  type: "paragraph",
                  inline: [
                    { type: "text", value: "Release notes are available." },
                  ],
                },
              ],
            },
          ],
        },
      });
      const { card, listItem } = await getToast(page, "ready");
      await assertContrast(page, "dark", "ready-narrow", card);
      const bounds = await card.boundingBox();
      assert(
        bounds && bounds.width <= 336,
        `360px viewport toast width ${bounds?.width ?? "missing"} exceeds 336px`,
      );
      await screenshotToast(page, listItem, "dark-ready-narrow.png");
      const closeButton = card.getByRole("button", {
        name: "Close notification",
      });
      await closeButton.focus();
      await page.getByRole("tooltip").waitFor({ state: "visible" });
      await assertTooltipContrast(page, "dark", "ready-narrow");
      await closeButton.evaluate((element) => element.blur());
      await page.getByRole("tooltip").waitFor({ state: "hidden" });
      await listItem.focus();
      await page.keyboard.press("Tab");
      const installButton = card.getByRole("button", {
        name: "Install and restart",
      });
      assert(
        await installButton.evaluate(
          (element) => document.activeElement === element,
        ),
        "dark/ready-focus Install button did not receive keyboard focus",
      );
      await waitForSettled(page, listItem);
      await screenshotToast(page, listItem, "dark-ready-focus.png");
      assert(
        errors.length === 0,
        `dark narrow page errors: ${errors.join("; ")}`,
      );
    } finally {
      await context.close();
    }
  }

  {
    const { context, page, errors } = await openPage("dark");
    try {
      await emit(page, {
        state: "downloaded",
        downloadedReady: true,
        version: "99.1.0",
        releaseNotes: "Release notes are available.",
      });
      const ready = await getToast(page, "ready", { expectedLink: false });
      await emit(page, {
        state: "error",
        message: "A second update check failed while the download is ready.",
      });
      const error = await getToast(page, "error");
      await error.listItem.hover();
      await waitForSettled(page, error.listItem);
      await screenshotStack(
        page,
        [ready.listItem, error.listItem],
        "dark-stacked.png",
      );
      assert(
        errors.length === 0,
        `dark stacked page errors: ${errors.join("; ")}`,
      );
    } finally {
      await context.close();
    }
  }

  const expectedScreenshots = 13;
  assert(
    captures.length === expectedScreenshots,
    `Expected ${expectedScreenshots} screenshots including narrow, focus, install-requested, and stacked captures; captured ${captures.length}`,
  );
  console.log(
    JSON.stringify(
      {
        result: "passed",
        outputDirectory: artifactDir,
        screenshots: captures,
        contrast: contrastResults,
      },
      null,
      2,
    ),
  );
} finally {
  await browser?.close();
  await server.close();
}
