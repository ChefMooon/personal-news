import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  expectedWindowsInstaller,
  verifyWindowsArtifacts,
} from "./verify-windows-artifacts.mjs";

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, "dist");
const WIN_UNPACKED_DIR = path.join(DIST_DIR, "win-unpacked");
const EXE_PATH = path.join(WIN_UNPACKED_DIR, "Personal News.exe");
const RESOURCES_DIR = path.join(WIN_UNPACKED_DIR, "resources");
const PACKAGED_ICON_DIR = path.join(RESOURCES_DIR, "resources");
const APP_ASAR_PATH = path.join(RESOURCES_DIR, "app.asar");
const BETTER_SQLITE_NATIVE_PATH = path.join(
  RESOURCES_DIR,
  "app.asar.unpacked",
  "node_modules",
  "better-sqlite3",
  "prebuilds",
  `${process.platform}-${process.arch}.node`,
);
const MIGRATIONS_DIR = path.join(RESOURCES_DIR, "migrations");
const SOURCE_MIGRATIONS_DIR = path.join(
  ROOT,
  "src",
  "main",
  "db",
  "migrations",
);
const SMOKE_OUTPUT_PATH = path.join(DIST_DIR, "smoke-test-report.json");

function getExpectedMigrationFiles() {
  return readdirSync(SOURCE_MIGRATIONS_DIR)
    .filter((entry) => entry.endsWith(".sql"))
    .sort((left, right) =>
      left.localeCompare(right, undefined, { numeric: true }),
    );
}

function getExpectedSchemaVersion() {
  const migrationFiles = getExpectedMigrationFiles();
  const versions = migrationFiles
    .map((entry) => Number.parseInt(entry.split("_", 1)[0], 10))
    .filter((value) => Number.isFinite(value));

  if (versions.length === 0) {
    throw new Error(
      "No migration files were found under src/main/db/migrations.",
    );
  }

  return Math.max(...versions);
}

function run(command, args) {
  const fullCommand = `${command} ${args.join(" ")}`;
  console.log(`\n> ${fullCommand}`);
  const result = spawnSync(fullCommand, {
    cwd: ROOT,
    stdio: "inherit",
    shell: true,
  });

  if (result.error) {
    throw result.error;
  }

  if (typeof result.status !== "number" || result.status !== 0) {
    throw new Error(
      `Command failed (${result.status ?? "unknown"}): ${fullCommand}`,
    );
  }
}

function assertPathExists(targetPath, message) {
  if (!existsSync(targetPath)) {
    throw new Error(`${message}\nMissing path: ${targetPath}`);
  }
}

function findInstallerPath() {
  const packageConfig = JSON.parse(
    readFileSync(path.join(ROOT, "package.json"), "utf8"),
  );
  const releaseConfig = JSON.parse(
    readFileSync(path.join(ROOT, "release.config.json"), "utf8"),
  );
  return path.join(
    DIST_DIR,
    expectedWindowsInstaller(packageConfig, releaseConfig),
  );
}

function verifyIcoDimensions(iconPath) {
  const icon = readFileSync(iconPath);
  if (
    icon.length < 6 ||
    icon.readUInt16LE(0) !== 0 ||
    icon.readUInt16LE(2) !== 1
  ) {
    throw new Error(`Invalid ICO header: ${iconPath}`);
  }

  const imageCount = icon.readUInt16LE(4);
  const dimensions = new Set();
  for (let index = 0; index < imageCount; index += 1) {
    const entryOffset = 6 + index * 16;
    if (entryOffset + 16 > icon.length) {
      throw new Error(`Truncated ICO directory: ${iconPath}`);
    }
    dimensions.add(icon[entryOffset] || 256);
  }

  const expectedDimensions = [16, 24, 32, 48, 64, 128, 256];
  if (expectedDimensions.some((dimension) => !dimensions.has(dimension))) {
    throw new Error(
      `ICO is missing expected dimensions. Found: ${[...dimensions].join(", ")}`,
    );
  }
}

function verifySmokeReport(expectedDbPath) {
  assertPathExists(SMOKE_OUTPUT_PATH, "Smoke test report missing.");
  const reportRaw = readFileSync(SMOKE_OUTPUT_PATH, "utf-8");
  const report = JSON.parse(reportRaw);
  const expectedSchemaVersion = getExpectedSchemaVersion();

  if (report.ok !== true) {
    throw new Error("Smoke report indicates failure.");
  }

  if (report.packaged !== true) {
    throw new Error(
      "Smoke report indicates app was not running in packaged mode.",
    );
  }

  if (!report.dbPath || typeof report.dbPath !== "string") {
    throw new Error("Smoke report is missing dbPath.");
  }
  if (path.resolve(report.dbPath) !== path.resolve(expectedDbPath)) {
    throw new Error(`Smoke test used an unexpected database: ${report.dbPath}`);
  }

  if (!existsSync(report.dbPath)) {
    throw new Error(
      `Smoke test database file does not exist: ${report.dbPath}`,
    );
  }

  const schemaVersion = Number.parseInt(String(report.schemaVersion ?? ""), 10);
  if (Number.isNaN(schemaVersion) || schemaVersion !== expectedSchemaVersion) {
    throw new Error(
      `Schema version check failed. Expected ${expectedSchemaVersion}, got ${String(report.schemaVersion)}.`,
    );
  }

  if (report.whatsNewEntryPresent !== true) {
    throw new Error(
      "The packaged build does not contain a readable CHANGELOG entry for the app version. " +
        "Check that the version's '## [x.y.z] - date' section exists in CHANGELOG.md and uses ### headings, bullets, limited inline formatting and at most one nested list level, " +
        "then run 'node scripts/check-changelog.mjs --version <version>'.",
    );
  }
}

function tryReadSmokeReport() {
  if (!existsSync(SMOKE_OUTPUT_PATH)) {
    return null;
  }

  try {
    const raw = readFileSync(SMOKE_OUTPUT_PATH, "utf-8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function runPackagedSmokeTest() {
  console.log("\n> Running packaged smoke test");
  const smokeAppData = mkdtempSync(path.join(tmpdir(), "personal-news-smoke-"));
  const smokeDbPath = path.join(smokeAppData, "data.db");
  const startedAt = Date.now();
  try {
    rmSync(SMOKE_OUTPUT_PATH, { force: true });

    const result = spawnSync(
      EXE_PATH,
      ["--smoke-test", `--smoke-output=${SMOKE_OUTPUT_PATH}`],
      {
        cwd: WIN_UNPACKED_DIR,
        env: {
          ...process.env,
          APPDATA: smokeAppData,
          LOCALAPPDATA: smokeAppData,
          PERSONAL_NEWS_SMOKE_PROFILE: smokeAppData,
          PERSONAL_NEWS_DB_PATH: smokeDbPath,
        },
        stdio: "inherit",
        shell: false,
        timeout: 90_000,
      },
    );

    if (result.error) {
      throw result.error;
    }

    const report = tryReadSmokeReport();
    if (typeof result.status !== "number" || result.status !== 0) {
      if (report?.error) {
        throw new Error(
          `Packaged smoke test failed (${result.status ?? "unknown"}): ${report.error}`,
        );
      }

      throw new Error(
        `Packaged smoke test failed (${result.status ?? "unknown"}). Smoke report path: ${SMOKE_OUTPUT_PATH}`,
      );
    }

    assertPathExists(
      SMOKE_OUTPUT_PATH,
      "Packaged smoke test did not write a smoke report.",
    );
    const reportRaw = readFileSync(SMOKE_OUTPUT_PATH, "utf-8");
    const parsedReport = JSON.parse(reportRaw);
    const reportTimestamp = Date.parse(String(parsedReport.timestamp ?? ""));
    if (Number.isNaN(reportTimestamp) || reportTimestamp < startedAt) {
      throw new Error(
        "Packaged smoke test report is stale or has an invalid timestamp.",
      );
    }

    verifySmokeReport(smokeDbPath);
  } finally {
    rmSync(smokeAppData, { recursive: true, force: true });
  }
}

function verifyBuildOutputs(buildStartedAt) {
  assertPathExists(DIST_DIR, "dist/ directory was not created.");
  const installerPath = findInstallerPath();
  assertPathExists(installerPath, "Windows installer executable missing.");
  verifyWindowsArtifacts(
    DIST_DIR,
    path.basename(installerPath),
    buildStartedAt,
  );

  assertPathExists(WIN_UNPACKED_DIR, "win-unpacked/ directory missing.");
  assertPathExists(EXE_PATH, "Packed app executable missing.");
  const packagedIconPath = path.join(PACKAGED_ICON_DIR, "icon.ico");
  const packagedPngPath = path.join(PACKAGED_ICON_DIR, "icon.png");
  assertPathExists(packagedIconPath, "Packaged Windows ICO missing.");
  assertPathExists(packagedPngPath, "Packaged PNG icon missing.");
  verifyIcoDimensions(packagedIconPath);
  assertPathExists(APP_ASAR_PATH, "app.asar missing from packed resources.");
  assertPathExists(MIGRATIONS_DIR, "Bundled migrations directory missing.");
  const expectedMigrationFiles = getExpectedMigrationFiles();
  const bundledMigrationFiles = readdirSync(MIGRATIONS_DIR)
    .filter((entry) => entry.endsWith(".sql"))
    .sort((left, right) =>
      left.localeCompare(right, undefined, { numeric: true }),
    );
  if (bundledMigrationFiles.join("|") !== expectedMigrationFiles.join("|")) {
    throw new Error(
      `Bundled migrations check failed. Expected: ${expectedMigrationFiles.join(", ")}. Found: ${bundledMigrationFiles.join(", ")}`,
    );
  }
  assertPathExists(
    BETTER_SQLITE_NATIVE_PATH,
    "better-sqlite3 native binary missing from packaged app output.",
  );
}

function main() {
  if (process.platform !== "win32") {
    throw new Error(
      "verify-production-build is currently implemented for Windows only.",
    );
  }

  mkdirSync(DIST_DIR, { recursive: true });

  run("node", ["--test", "scripts/verify-windows-artifacts.test.mjs"]);
  run("npm", ["run", "generate:icons", "--", "--check"]);
  run("npm", ["run", "build"]);
  const buildStartedAt = Date.now();
  run("npm", ["run", "build:win", "--", "--publish=never"]);

  verifyBuildOutputs(buildStartedAt);
  runPackagedSmokeTest();
  run("node", ["--test", "scripts/test-packaged-smoke.mjs"]);

  console.log("\nProduction build verification passed for Windows.");
}

try {
  main();
} catch (error) {
  console.error("\nProduction build verification failed.");
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
