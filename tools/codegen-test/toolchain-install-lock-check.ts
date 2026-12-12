// Q415: two processes installing the same toolchain at once both succeed, the archive is downloaded once, nothing half
// extracted is left, and a lock left by a dead process does not block the install (downloads are stubbed; nothing is fetched).
// usage: node tools/codegen-test/toolchain-install-lock-check.ts
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir } from "../test-temp.ts";

const [, , mode, dir, archive] = process.argv;

if (mode === "child") {
  // A slow download, so the two processes overlap for certain.
  let fetches = 0;
  globalThis.fetch = (async () => {
    fetches++;
    await new Promise((done) => setTimeout(done, 1500));
    return new Response(readFileSync(archive));
  }) as typeof fetch;
  const { ensureToolchain } = await import("../../src/engines/toolchains.ts");
  const path = await ensureToolchain("jdk", 99);
  console.log(JSON.stringify({ path, fetches }));
  process.exit(0);
}

const work = makeTempDir("mcedge-q415-");
const win = process.platform === "win32";
const tar = win ? join(process.env.SystemRoot ?? "C:\Windows", "System32", "tar.exe") : "tar";
const source = join(work, "src", "jdk-99-fake");
mkdirSync(join(source, "bin"), { recursive: true });
for (let i = 0; i < 200; i++) writeFileSync(join(source, "bin", `file${i}.txt`), `payload ${i}`.repeat(200));
const archiveFile = join(work, win ? "fake.zip" : "fake.tar.gz");
const made = spawnSync(tar, win ? ["-a", "-cf", archiveFile, "-C", join(work, "src"), "jdk-99-fake"] : ["-czf", archiveFile, "-C", join(work, "src"), "jdk-99-fake"], { encoding: "utf8" });
assert.equal(made.status, 0, made.stderr);
const sha = createHash("sha256").update(readFileSync(archiveFile)).digest("hex");
const platform = `${{ win32: "windows", darwin: "mac", linux: "linux" }[process.platform as string] ?? process.platform}-${{ x64: "x64", arm64: "aarch64" }[process.arch as string] ?? process.arch}`;
const config = { jdk: { "99": { folder: "jdk-99*", release: "x", download: "http://localhost/{os}/{arch}", sha256: { [platform]: sha } } }, gradle: {}, jdtls: {} };
const configFile = join(work, "toolchains.json");
writeFileSync(configFile, JSON.stringify(config));
const toolchains = join(work, "toolchains");
mkdirSync(join(toolchains, ".locks", "jdk-99"), { recursive: true });
writeFileSync(join(toolchains, ".locks", "jdk-99", "owner"), "99999999"); // a lock of a process that is gone

const env = { ...process.env, MCEDGE_TOOLCHAINS: toolchains, MCEDGE_TOOLCHAINS_CONFIG: configFile };
const run = () => new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
  const child = spawn(process.execPath, [import.meta.filename, "child", toolchains, archiveFile], { env, windowsHide: true });
  let out = "", err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  child.on("close", (code) => resolve({ code, out, err }));
});
const results = await Promise.all([run(), run(), run()]);
for (const r of results) assert.equal(r.code, 0, `child failed: ${r.err}`);
const parsed = results.map((r) => JSON.parse(r.out.trim().split("\n").at(-1)!) as { path: string; fetches: number });
assert.equal(new Set(parsed.map((p) => p.path)).size, 1, "all three get the same folder");
assert.equal(parsed.reduce((n, p) => n + p.fetches, 0), 1, "the archive is downloaded once");
assert.equal(readdirSync(join(parsed[0].path, "bin")).length, 200, "the folder is complete");
assert.deepEqual(readdirSync(toolchains).filter((n) => n.startsWith(".staging")), [], "no staging folder is left");
assert.ok(!existsSync(join(toolchains, ".locks", "jdk-99")), "the lock is released");
console.log("toolchain-install-lock-check OK (3 concurrent installs, 1 download)");
