// Q341: secrets in app-state.json are sealed with Windows DPAPI ("enc:dpapi:"), opened by plain node (the CLI and MCP
// servers) as well as the app; garbage and foreign values are handled; no secret text reaches a command line. No Gradle, no window.
// usage: node tools/codegen-test/secrets-dpapi-check.ts
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dpapiVault } from "../../src/dpapi.ts";
import { isSealed, openSecrets, plainSecret, sealSecrets } from "../../src/secrets.ts";
import { makeTempDir } from "../test-temp.ts";

if (process.platform !== "win32") {
  assert.equal(dpapiVault.isAvailable(), false, "not Windows: no sealing");
  const p = { curseforgeKey: "k" };
  assert.equal(sealSecrets(p, dpapiVault), false);
  assert.equal(p.curseforgeKey, "k");
  console.log("SKIP DPAPI is Windows only (checked: other systems stay plain)");
  process.exit(0);
}

const SECRET = "mr-SECRET-token-" + "x".repeat(20);
const CF = "cf-key-üñí-€";
const tmp = makeTempDir("mcedge-q341-");

// Record every spawn so no secret can hide in a command line.
const argvSeen: string[] = [];
const real = childProcess.spawnSync;
childProcess.spawnSync = ((cmd: string, args?: readonly string[], ...rest: unknown[]) => {
  argvSeen.push(cmd, ...(args ?? []));
  return (real as (...a: unknown[]) => unknown)(cmd, args, ...rest);
}) as typeof childProcess.spawnSync;
syncBuiltinESMExports();

const prefs = () => ({ language: "en", curseforgeKey: CF, modrinthToken: SECRET, curseforgeToken: "", ai: { provider: "anthropic", apiKey: "sk-ai", model: "m" } });

// ---- round trip ----
const sealed = prefs();
assert.equal(sealSecrets(sealed, dpapiVault), true);
assert.ok(sealed.modrinthToken.startsWith("enc:dpapi:") && isSealed(sealed.curseforgeKey) && isSealed(sealed.ai.apiKey));
assert.equal(sealed.curseforgeToken, "", "an empty secret stays as it is");
const text = JSON.stringify(sealed);
assert.ok(!text.includes(SECRET) && !text.includes("sk-ai") && !text.includes(CF), "no plain secret in the stored text");
const reopened = structuredClone(sealed);
assert.deepEqual(openSecrets(reopened, dpapiVault), []);
assert.deepEqual(reopened, prefs(), "opening restores every value, unicode included");
assert.equal(plainSecret(sealed.modrinthToken), SECRET);

// ---- per-process cache: a second open costs no process ----
const before = argvSeen.length;
assert.equal(plainSecret(sealed.modrinthToken), SECRET);
assert.equal(argvSeen.length, before, "cached read spawns nothing");

// ---- garbage and foreign values ----
assert.equal(plainSecret("enc:dpapi:" + Buffer.from("not a dpapi blob").toString("base64")), undefined, "garbage is not a value");
assert.equal(plainSecret("enc:dpapi:%%%"), undefined);
assert.equal(plainSecret("enc:v1:AAAA"), undefined, "a safeStorage value is not available outside the app");
const lost = prefs();
lost.modrinthToken = "enc:dpapi:" + Buffer.from("garbage").toString("base64");
assert.deepEqual(openSecrets(lost, dpapiVault), ["modrinthToken"], "an unopenable value is dropped, not passed on");
assert.equal((lost as { modrinthToken?: string }).modrinthToken, undefined);
assert.equal(lost.curseforgeKey, CF);

// ---- no secret in any command line ----
for (const arg of argvSeen) assert.ok(![SECRET, CF, "sk-ai"].some((s) => arg.includes(s)), "a secret reached argv");
assert.ok(argvSeen.length > 0);

// ---- a sealed app-state read by a plain node process, as the MCP server would ----
const userData = join(tmp, "userdata");
childProcess.spawnSync = real;
syncBuiltinESMExports();
import("node:fs").then(({ mkdirSync }) => {
  mkdirSync(userData, { recursive: true });
  writeFileSync(join(userData, "app-state.json"), JSON.stringify({ preferences: sealed }));
  assert.ok(!readFileSync(join(userData, "app-state.json"), "utf8").includes(SECRET));
  const script = `import { publishToken } from ${JSON.stringify("file:///" + join(import.meta.dirname, "../../src/build/publish.ts").replaceAll("\\", "/"))};
import { curseforgeKey } from ${JSON.stringify("file:///" + join(import.meta.dirname, "../../src/build/modDependencies.ts").replaceAll("\\", "/"))};
process.stdout.write(JSON.stringify([publishToken("modrinth"), curseforgeKey(), publishToken("curseforge") ?? null]));`;
  const env = { ...process.env, MCEDGE_USER_DATA: userData };
  delete env.MCEDGE_MODRINTH_TOKEN; delete env.MCEDGE_CURSEFORGE_KEY; delete env.MCEDGE_CURSEFORGE_TOKEN;
  const out = real(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8" });
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(JSON.parse(out.stdout), [SECRET, CF, null], "a plain node process opens the sealed values");
  // Env vars keep priority.
  const out2 = real(process.execPath, ["--input-type=module", "-e", script], { env: { ...env, MCEDGE_MODRINTH_TOKEN: "from-env" }, encoding: "utf8" });
  assert.equal(JSON.parse(out2.stdout)[0], "from-env");
  console.log("secrets-dpapi-check: ok");
});
