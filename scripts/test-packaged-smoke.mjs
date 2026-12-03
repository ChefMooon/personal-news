import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { test } from "node:test";

test("packaged smoke without an isolated profile produces a failure report", (t) => {
  const root = mkdtempSync(
    path.join(tmpdir(), "personal-news-smoke-negative-"),
  );
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const output = path.join(root, "report.json");
  const env = { ...process.env, APPDATA: root, LOCALAPPDATA: root };
  delete env.PERSONAL_NEWS_SMOKE_PROFILE;
  delete env.PERSONAL_NEWS_DB_PATH;
  const result = spawnSync(
    path.resolve("dist/win-unpacked/Personal News.exe"),
    ["--smoke-test", `--smoke-output=${output}`],
    { env, encoding: "utf8", timeout: 30_000 },
  );
  assert.ifError(result.error);
  const report = JSON.parse(readFileSync(output, "utf8"));
  assert.equal(report.ok, false);
  assert.match(report.error, /requires an isolated profile/);
});
