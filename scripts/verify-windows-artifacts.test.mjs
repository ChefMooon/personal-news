import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  expectedWindowsInstaller,
  verifyWindowsArtifacts,
} from "./verify-windows-artifacts.mjs";

test("installer name stays aligned with build and release configuration", () => {
  const pkg = {
    version: "1.7.0",
    build: {
      win: { artifactName: "Personal-News-${version}-Setup-${arch}.${ext}" },
    },
  };
  const release = {
    platforms: {
      windows: {
        assets: [
          "Personal-News-{version}-Setup-x64.exe",
          "Personal-News-{version}-Setup-x64.exe.blockmap",
        ],
      },
    },
  };
  assert.equal(
    expectedWindowsInstaller(pkg, release),
    "Personal-News-1.7.0-Setup-x64.exe",
  );
  assert.throws(
    () =>
      expectedWindowsInstaller(
        { ...pkg, build: { win: { artifactName: "other" } } },
        release,
      ),
    /naming differs/,
  );
  assert.throws(
    () =>
      expectedWindowsInstaller(pkg, { platforms: { windows: { assets: [] } } }),
    /naming differs/,
  );
});

test("requires fresh installer, blockmap and matching update metadata", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "pn-artifacts-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const name = "Personal-News-1.7.0-Setup-x64.exe";
  const start = Date.now();
  writeFileSync(path.join(dir, name), "installer");
  writeFileSync(path.join(dir, `${name}.blockmap`), "blockmap");
  const hash = createHash("sha512").update("installer").digest("base64");
  const metadata = (file, size, digest = hash) =>
    `files:\n  - url: ${file}\n    sha512: ${digest}\n    size: ${size}\npath: ${file}\nsha512: ${digest}\n`;
  writeFileSync(path.join(dir, "latest.yml"), metadata(name, 9));
  assert.doesNotThrow(() => verifyWindowsArtifacts(dir, name, start));
  writeFileSync(path.join(dir, "latest.yml"), metadata("old.exe", 9));
  assert.throws(() => verifyWindowsArtifacts(dir, name, start), /metadata/);
  writeFileSync(path.join(dir, "latest.yml"), metadata(name, 8));
  assert.throws(() => verifyWindowsArtifacts(dir, name, start), /size/);
  writeFileSync(path.join(dir, "latest.yml"), metadata(name, 9, "bad"));
  assert.throws(() => verifyWindowsArtifacts(dir, name, start), /SHA-512/);
  writeFileSync(path.join(dir, "latest.yml"), metadata(name, 9));
  const old = new Date(start - 60_000);
  utimesSync(path.join(dir, name), old, old);
  assert.throws(() => verifyWindowsArtifacts(dir, name, start), /stale/);
  const now = new Date();
  utimesSync(path.join(dir, name), now, now);
  rmSync(path.join(dir, `${name}.blockmap`));
  assert.throws(() => verifyWindowsArtifacts(dir, name, start), /ENOENT/);
});
