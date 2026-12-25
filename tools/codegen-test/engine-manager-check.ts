// Engine management: which engines are active after an update and on a fresh install, what Remove deletes and what it must
// leave (files another engine, the Java editor or the user's own Gradle folder needs), and that a removal that meets a file
// in use changes nothing. Works on temporary folders with stand-ins for the JDKs; downloads nothing.
// usage: node tools/codegen-test/engine-manager-check.ts
import assert from "node:assert/strict";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir } from "../test-temp.ts";

delete process.env.MCEDGE_ACTIVE_ENGINES;
const manager = await import("../../src/engines/manager.ts");
const { listEngines } = await import("../../src/engines/registry.ts");
const { engineSetup } = await import("../../src/build/gradle.ts");
const { createProject } = await import("../../src/ir/createProject.ts");
const { activeEngines, activateEngine, deactivateEngine, engineStatuses, markPrepared, projectEngines, removeEngine, requireActive } = manager;

const FILE = 1000;
let base = "";
let tools = "";
let userGradle = "";
/** A computer of its own: toolchains, app data and the user's Gradle folder, all temporary. */
function computer(folders: string[] = [], recent: { engines?: string[]; built?: string[] }[] = []): void {
  base = makeTempDir("mcedge-engines-");
  tools = join(base, "toolchains");
  userGradle = join(base, "user-gradle");
  Object.assign(process.env, { MCEDGE_TOOLCHAINS: tools, MCEDGE_USER_DATA: join(base, "data"), GRADLE_USER_HOME: userGradle, MCEDGE_ENGINES_DIR: join(base, "engines") });
  fill(join(userGradle, "caches", "fabric-loom", "1.21.5"));
  for (const folder of folders) fill(join(tools, folder));
  const projects = recent.map(({ engines, built }, i) => {
    const dir = join(base, `project${i}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ mod: { id: "m", ...(engines ? { engines } : {}) } }));
    for (const id of built ?? []) mkdirSync(join(dir, "out", id), { recursive: true });
    return { dir, name: "m" };
  });
  mkdirSync(join(base, "data"), { recursive: true });
  writeFileSync(join(base, "data", "app-state.json"), JSON.stringify({ recent: projects }));
}
const fill = (dir: string) => (mkdirSync(join(dir, "bin"), { recursive: true }), writeFileSync(join(dir, "bin", "file"), Buffer.alloc(FILE)));
const active = () => activeEngines().map((e) => e.id);
const status = async (id: string) => (await engineStatuses()).find((e) => e.id === id)!;
const onDisk = () => readdirSync(tools).filter((n) => !n.startsWith(".") && n !== "engines.json").sort();
const refused = (work: () => unknown, key: string) => assert.throws(work, (e: { key?: string }) => e.key === key, key);
const engine = (id: string) => listEngines().find((e) => e.id === id)!;

const [JDK8, JDK21, JDK25, G7, G9] = ["jdk8u504-b01", "jdk-21.0.12.1+1", "jdk-25.0.5+8", "gradle-7.6.4", "gradle-9.8.2"];
const MODERN = ["fabric-1.21.5", "fabric-26.3", "neoforge-1.21.5", "neoforge-26.3"];

// 1. Fresh install: one engine, and the downloads of its first build do not switch others on.
computer();
assert.deepEqual(active(), ["neoforge-26.3"], "fresh install: the default engine");
for (const f of [JDK21, JDK25, G9]) fill(join(tools, f));
assert.deepEqual(active(), ["neoforge-26.3"], "the first build's downloads do not activate engines");
assert.equal(engineSetup(engine("neoforge-26.3"), base).gradleUserHome, join(tools, "gradle-home", "neoforge-26.3"), "a new engine has a Gradle home of its own");
assert.equal((await status("neoforge-26.3")).downloaded, false, "Minecraft is still missing");
markPrepared(engine("neoforge-26.3"));
assert.equal((await status("neoforge-26.3")).downloaded, true, "downloaded after a finished build");

// 2. Update: engines with downloaded JDKs, or that a recent project uses, stay active on the user's Gradle folder.
computer([JDK21, JDK25, G9]);
assert.deepEqual(active(), MODERN, "update: downloaded engines are active, a new engine is not");
assert.equal(engineSetup(engine("neoforge-1.21.5"), base).gradleUserHome, undefined, "they keep the user's Gradle folder");
computer([], [{ engines: ["forge-1.16.5"] }, { built: ["fabric-1.21.5"] }]);
assert.deepEqual(active(), ["fabric-1.21.5", "forge-1.16.5"], "update: engines of recent projects are active");

// 3. Remove: shared JDKs stay, the engine's own go, the user's Gradle folder is not touched.
computer([JDK8, JDK21, JDK25, G7, G9, "mods"]);
let s = await status("forge-1.16.5");
const forgeAlone = [JDK8, G7].length * FILE;
assert.deepEqual([s.size, s.sharedSize, s.userGradleHome], [forgeAlone, 0, true], "sizes of forge-1.16.5");
s = await status("neoforge-1.21.5");
assert.equal(s.size, 0, "removing one of four engines on the same JDKs frees nothing, and the size says so");
assert.deepEqual([s.sharedSize, [...s.sharedWith].sort()], [3 * FILE, MODERN.filter((id) => id !== "neoforge-1.21.5")], "what is shared, and with whom");
assert.deepEqual(await removeEngine("forge-1.16.5").then((r) => [r.freed, r.kept]), [forgeAlone, []], "freed as announced");
assert.deepEqual(onDisk(), [G9, JDK21, JDK25, "mods"].sort(), "only JDK 8 and Gradle 7 are gone");
await removeEngine("neoforge-1.21.5");
assert.deepEqual(onDisk(), [G9, JDK21, JDK25, "mods"].sort(), "shared files stay");
assert.ok(existsSync(join(userGradle, "caches", "fabric-loom", "1.21.5", "bin", "file")), "the user's Gradle folder is untouched");
assert.ok(!active().includes("neoforge-1.21.5"), "a removed engine is not active");

// 4. A turned-off engine keeps its files and still protects shared ones; the last active engine stays.
deactivateEngine("fabric-1.21.5");
await removeEngine("fabric-26.3");
refused(() => deactivateEngine("neoforge-26.3"), "error.engine.last");
await assert.rejects(removeEngine("neoforge-26.3"), (e: { key?: string }) => e.key === "error.engine.last");
assert.ok(onDisk().includes(JDK21), "JDK 21 stays for the turned-off fabric-1.21.5");
await removeEngine("fabric-1.21.5");
assert.ok(!onDisk().includes(JDK21) && onDisk().includes(JDK25), "JDK 21 goes with its last engine, JDK 25 stays");

// 5. An own Gradle home is sized and removed; the Java editor keeps its JDK.
computer([JDK8, G7, JDK25, G9, "jdtls-1.63.0"], [{ engines: ["forge-1.16.5"] }]);
await removeEngine("fabric-26.3");
await removeEngine("neoforge-26.3");
assert.ok(onDisk().includes(JDK25) && !onDisk().includes(G9), "JDK 25 stays for the Java editor");
activateEngine("neoforge-26.3");
const home = engineSetup.bind(undefined, engine("neoforge-26.3"), base);
fill(join(tools, G9));
fill(home().gradleUserHome!);
s = await status("neoforge-26.3");
assert.deepEqual([s.size, s.sharedWith], [2 * FILE, [manager.JAVA_EDITOR]], "own Gradle home and Gradle; the JDK is shared with the editor");
await removeEngine("neoforge-26.3");
assert.ok(!existsSync(join(tools, "gradle-home", "neoforge-26.3")), "the own Gradle home is gone");

// 6. A file in use: nothing is lost and the engine stays as it was.
if (process.platform === "win32") {
  computer([JDK8, G7, JDK21, JDK25, G9]);
  const before = onDisk();
  const open = openSync(join(tools, JDK8, "bin", "file"), "r");
  await assert.rejects(removeEngine("forge-1.16.5"), (e: { key?: string }) => e.key === "error.engine.inUse");
  closeSync(open);
  assert.deepEqual(onDisk(), before, "every folder is back");
  assert.ok(active().includes("forge-1.16.5"), "still active");
}

// 7. A linked JDK belongs to someone else: neither counted nor removed.
computer([G7, JDK21, JDK25, G9]);
const foreign = join(base, "foreign-jdk8");
fill(foreign);
symlinkSync(foreign, join(tools, JDK8), "junction");
assert.equal((await status("forge-1.16.5")).size, FILE, "the link is not counted");
await removeEngine("forge-1.16.5");
assert.ok(existsSync(join(foreign, "bin", "file")) && existsSync(join(tools, JDK8)), "the linked JDK is untouched");

// 8. Projects: inactive engines are refused for new projects and builds, and an existing project is never rewritten.
computer();
refused(() => requireActive("forge-1.16.5"), "error.engine.inactive");
refused(() => activateEngine("nope"), "error.engine.unknown");
const options = { parent: base, name: "Engines", modId: "enginetest", package: "com.example.enginetest", template: "empty" as const };
refused(() => createProject({ ...options, engines: ["forge-1.16.5"] }), "error.engine.inactive");
const dir = createProject(options);
const saved = readFileSync(join(dir, "mcedge.json"), "utf8");
assert.deepEqual(projectEngines(["forge-1.16.5", "neoforge-26.3"]).map((e) => e.id), ["neoforge-26.3"], "a project builds for its active engines");
activateEngine("forge-1.16.5");
await removeEngine("neoforge-26.3");
assert.equal(readFileSync(join(dir, "mcedge.json"), "utf8"), saved, "the project is unchanged");

// 9. Only the proxy settings of the user's Gradle folder reach an own home.
writeFileSync(join(userGradle, "gradle.properties"), "systemProp.https.proxyHost=proxy.local\nmavenPassword=secret\nsystemProp.https.proxyPassword=secret\n");
fill(join(tools, JDK8));
fill(join(tools, G7));
const own = engineSetup(engine("forge-1.16.5"), base).gradleUserHome!;
assert.equal(readFileSync(join(own, "gradle.properties"), "utf8"), "systemProp.https.proxyHost=proxy.local\n", "the proxy only");

// 10. An unreadable state file is worked out again.
writeFileSync(join(tools, "engines.json"), "{");
assert.ok(active().length > 0, "a broken state file still gives engines");
rmSync(join(tools, "engines.json"));
console.log("engine-manager-check: ok");
