import { closeSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

export function expectedWindowsInstaller(packageConfig, releaseConfig) {
  const pattern = "Personal-News-{version}-Setup-x64.exe";
  const builderPattern = "Personal-News-${version}-Setup-${arch}.${ext}";
  if (
    packageConfig.build?.win?.artifactName !== builderPattern ||
    !releaseConfig.platforms?.windows?.assets?.includes(pattern) ||
    !releaseConfig.platforms?.windows?.assets?.includes(`${pattern}.blockmap`)
  ) {
    throw new Error(
      "Windows installer naming differs between build and release configuration.",
    );
  }
  if (typeof packageConfig.version !== "string" || !packageConfig.version) {
    throw new Error("Package version is missing.");
  }
  return pattern.replace("{version}", packageConfig.version);
}

export function verifyWindowsArtifacts(dist, installerName, buildStartedAt) {
  for (const name of [
    installerName,
    `${installerName}.blockmap`,
    "latest.yml",
  ]) {
    const file = path.join(dist, name);
    const stat = statSync(file);
    if (!stat.isFile() || stat.size === 0 || stat.mtimeMs < buildStartedAt) {
      throw new Error(`Missing, empty, or stale build artifact: ${file}`);
    }
  }
  const metadata = readFileSync(path.join(dist, "latest.yml"), "utf8");
  const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (
    !new RegExp(`^\\s*- url: ${escape(installerName)}\\s*$`, "m").test(
      metadata,
    ) ||
    !new RegExp(`^path: ${escape(installerName)}\\s*$`, "m").test(metadata)
  ) {
    throw new Error(
      "Windows update metadata does not name the expected installer.",
    );
  }
  const size = metadata.match(/^\s+size: (\d+)\s*$/m);
  if (
    !size ||
    Number(size[1]) !== statSync(path.join(dist, installerName)).size
  ) {
    throw new Error("Windows update metadata installer size does not match.");
  }
  const expectedHash = metadata.match(/^sha512: ([A-Za-z0-9+/=]+)\s*$/m)?.[1];
  const fileHash = metadata.match(/^\s+sha512: ([A-Za-z0-9+/=]+)\s*$/m)?.[1];
  const hash = createHash("sha512");
  const fd = openSync(path.join(dist, installerName), "r");
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    let count;
    while ((count = readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, count));
    }
  } finally {
    closeSync(fd);
  }
  const actualHash = hash.digest("base64");
  if (!expectedHash || expectedHash !== actualHash || fileHash !== actualHash) {
    throw new Error(
      "Windows update metadata installer SHA-512 does not match.",
    );
  }
}
