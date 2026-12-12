// Writes the pinned JDK releases and the SHA-256 of every toolchain archive into config/toolchains.json (Q312), read from
// the checksums the publishers list (Adoptium's API, gradle.org). Review the diff, build once with the new JDKs, commit.
// usage: node tools/release/pin-toolchains.ts              refreshes the checksums of the pinned releases
//        node tools/release/pin-toolchains.ts --latest     also moves the JDKs to their latest release
//        node tools/release/pin-toolchains.ts --check      changes nothing; exit code 1 when a checksum differs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../../src/paths.ts";

const FILE = join(ROOT, "config/toolchains.json");
const API = "https://api.adoptium.net/v3";
const PLATFORMS = ["windows-x64", "windows-aarch64", "linux-x64", "linux-aarch64", "mac-x64", "mac-aarch64"];
interface Release { release_name: string; binaries: { os: string; architecture: string; image_type: string; package: { checksum: string } }[] }

async function get(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status}: ${url}`);
  return response;
}

const text = readFileSync(FILE, "utf8");
const config = JSON.parse(text);
for (const [major, entry] of Object.entries<any>(config.jdk)) {
  if (process.argv.includes("--latest")) {
    const latest = await (await get(`${API}/info/release_names?version=%5B${major},${Number(major) + 1})&release_type=ga&image_type=jdk&jvm_impl=hotspot&vendor=eclipse&sort_order=DESC&page_size=1`)).json();
    entry.release = latest.releases[0];
  }
  const release: Release = await (await get(`${API}/assets/release_name/eclipse/${encodeURIComponent(entry.release)}?image_type=jdk&jvm_impl=hotspot&heap_size=normal`)).json();
  entry.sha256 = Object.fromEntries(PLATFORMS.flatMap((platform) => {
    const found = release.binaries.find((b) => b.image_type === "jdk" && `${b.os}-${b.architecture}` === platform);
    return found ? [[platform, found.package.checksum]] : [];
  }));
}
for (const entry of Object.values<any>(config.gradle)) entry.sha256 = (await (await get(`${entry.download}.sha256`)).text()).trim();

const next = JSON.stringify(config, null, 2) + "\n";
const same = JSON.stringify(JSON.parse(text)) === JSON.stringify(config);
if (process.argv.includes("--check")) {
  console.log(same ? "the checksums match what the publishers list" : "config/toolchains.json differs from what the publishers list");
  process.exit(same ? 0 : 1);
}
if (!same) writeFileSync(FILE, next);
console.log(same ? "already up to date" : "config/toolchains.json updated");
