// Q312: every toolchain MCEdge downloads has a SHA-256, and an archive that does not match is never extracted (downloads
// are stubbed; nothing is fetched).
// usage: node tools/codegen-test/toolchain-checksum-check.ts
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const dir = makeTempDir("mcedge-q312-");
process.env.MCEDGE_TOOLCHAINS = dir;
const { ensureToolchain } = await import("../../src/engines/toolchains.ts");
const config = JSON.parse(readFileSync(join(ROOT, "config/toolchains.json"), "utf8"));

const asked: string[] = [];
globalThis.fetch = (async (url: string) => { asked.push(String(url)); return new Response("not the archive"); }) as typeof fetch;

for (const kind of ["jdk", "gradle", "jdtls"] as const) {
  for (const [version, entry] of Object.entries<any>(config[kind])) {
    const sums: string[] = typeof entry.sha256 === "string" ? [entry.sha256] : Object.values(entry.sha256);
    assert.ok(sums.length && sums.every((s) => /^[0-9a-f]{64}$/.test(s)), `${kind} ${version}: SHA-256`);
    await assert.rejects(ensureToolchain(kind, version), /checksum mismatch/, `${kind} ${version}: another archive is refused`);
    assert.ok(!/[{}]/.test(asked.at(-1)!), `${kind} ${version}: the URL is filled in: ${asked.at(-1)}`);
    if (kind === "jdk") assert.ok(asked.at(-1)!.includes(encodeURIComponent(entry.release)), `${kind} ${version}: the pinned release is asked for`);
  }
}
assert.deepEqual(readdirSync(dir).filter((n) => n !== ".locks"), [], "nothing is extracted");
console.log(`toolchain-checksum-check OK (${asked.length} toolchains)`);
