/**
 * Downloads engines for real, each into an empty Gradle home in a temporary toolchains folder, and proves that nothing is
 * left to download: the first test server of a new project then starts with Gradle offline, no game file is added, and
 * what a client run needs resolves offline too (no client is started). `--cancel` stops the first engine's download in
 * the middle of the game's files and starts it again. `--remove` removes every engine at the end and compares the size
 * the page announced with what the disk got back. Heavy: gigabytes of downloads, Gradle and a server per engine.
 *
 *   node tools/engine-download.ts [--cancel] [--remove] <engine>...
 */
import assert from "node:assert/strict";
import { createWriteStream, existsSync, lstatSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir } from "./test-temp.ts";

const args = process.argv.slice(2);
const ids = args.filter((a) => !a.startsWith("--"));
const base = makeTempDir("mcedge-download-");
const tools = process.env.MCEDGE_DOWNLOAD_DIR ?? join(base, "tc");
for (const dir of [join(base, "data"), tools]) mkdirSync(dir, { recursive: true });
Object.assign(process.env, { MCEDGE_TOOLCHAINS: tools, MCEDGE_USER_DATA: join(base, "data"), GRADLE_USER_HOME: join(base, "user-gradle"), MCEDGE_ACTIVE_ENGINES: "" });

const { prepareEngine } = await import("../src/build/prepareEngine.ts");
const { engineSetup, ownGradleDaemons, runGradle, stopGradleDaemons } = await import("../src/build/gradle.ts");
const { serverTasks, useFreeServerPort } = await import("../src/build/runs.ts");
const { engineStatuses, removeEngine } = await import("../src/engines/manager.ts");
const { listEngines } = await import("../src/engines/registry.ts");
const { generateTarget } = await import("../src/generator/generate.ts");
const { createProject } = await import("../src/ir/createProject.ts");
const { loadProject } = await import("../src/ir/storage.ts");

ownGradleDaemons("mcp");
const files = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)])) : []);
const bytes = (dir: string) => files(dir).reduce((sum, f) => sum + lstatSync(f).size, 0);
const status = async (id: string) => (await engineStatuses()).find((e) => e.id === id)!;
/** Folders of the game's files under a Gradle home: NeoForm, Loom, ForgeGradle. */
const assetsOf = (home: string) => ["neoformruntime", "fabric-loom", "forge_gradle"].flatMap((name) => files(join(home, "caches", name, "assets")));
/** NeoForge's tool asks for its lists (Minecraft versions, game files: one JSON file each) again in a new project, whatever is there. */
const LIST = /asset index \d+$|piston-meta\.mojang\.com\/\S+\.json$/;
const DOWNLOADS = /\d+\/\d+ downloads|^\s*DL\s|Downloading/;

for (const [i, id] of ids.entries()) {
  if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame)");
  const engine = listEngines().find((e) => e.id === id)!;
  const home = join(tools, "gradle-home", id);
  const announced = (await status(id)).downloadSize;
  const started = Date.now();
  let filesFrom = 0;
  const steps = new Set<string>();
  let count = "";
  const log = createWriteStream(join(tools, `download-${id}.log`), { flags: "a" });
  const download = (signal?: AbortSignal, onCount: (done: number) => void = () => {}) => prepareEngine(id, (p) => {
    steps.add(p.step === "files" && p.total ? "files counted" : p.step);
    if (p.step === "files") (filesFrom ||= Date.now(), onCount(p.done ?? 0));
    if (p.step === "files" && p.total) count = `${p.done} of ${p.total}`;
  }, (line) => log.write(`${line}\n`), signal);
  if (args.includes("--cancel") && i === 0) {
    const cancel = new AbortController();
    await assert.rejects(download(cancel.signal, (done) => done >= 500 && cancel.abort()), "a cancelled download ends");
    const kept = assetsOf(home).length;
    await new Promise((r) => setTimeout(r, 15_000));
    assert.equal(assetsOf(home).length, kept, "nothing goes on downloading after a cancel");
    assert.ok(kept >= 500 && !(await status(id)).downloaded, `cancelled: ${kept} files stay, the engine does not count as downloaded`);
    console.log(`${id}: cancelled with ${kept} game files; downloading again`);
    const oldest = assetsOf(home).map((f) => [f, lstatSync(f).mtimeMs] as const);
    await download();
    const again = oldest.filter(([f, time]) => /objects/.test(f) && lstatSync(f).mtimeMs !== time).length;
    // Files that were being written when it stopped are fetched again.
    assert.ok(again < 100, `resumed: ${again} of ${kept} files were fetched again`);
    console.log(`${id}: resumed, ${again} of the ${kept} files fetched again`);
  } else await download();
  const after = await status(id);
  assert.ok(after.downloaded && after.downloadSize === 0, `${id} is downloaded`);
  const assets = assetsOf(home);
  const seconds = (from: number) => Math.round((Date.now() - from) / 1000);
  console.log(`${id}: downloaded in ${seconds(started)} s, game files ${filesFrom ? seconds(filesFrom) : "?"} s of it; steps ${[...steps].join(", ")}; last count ${count}`);
  assert.ok(steps.has("files counted"), `${id}: the game's files are counted`);
  console.log(`${id}: home ${(bytes(home) / 1e6).toFixed(0)} MB, of it game files ${(assets.reduce((s, f) => s + lstatSync(f).size, 0) / 1e6).toFixed(0)} MB in ${assets.length} files; announced ${(announced / 1e6).toFixed(0)} MB`);

  const dir = createProject({ parent: base, name: `First ${id}`, modId: `first${i}`, package: `com.example.first${i}`, template: "empty", engines: [id] });
  const out = join(dir, "out", id);
  generateTarget(loadProject(dir), dir, engine, out);
  const setup = engineSetup(engine, out);
  const tasks = serverTasks(setup);
  await useFreeServerPort(out);
  let done = false;
  const lines: string[] = [];
  const run = runGradle(setup, ["--offline", ...tasks], join(out, "first-run.log"), (line) => {
    lines.push(line);
    if (/Done \([\d.,]+s\)!/.test(line) && !done) (done = true, run.stop());
  });
  const limit = setTimeout(() => run.stop(), 10 * 60_000);
  await run.done;
  clearTimeout(limit);
  assert.ok(done, `${id}: the first server starts offline\n${lines.slice(-25).join("\n")}`);
  const fetched = lines.filter((l) => DOWNLOADS.test(l) && !LIST.test(l.trim()));
  assert.deepEqual(assetsOf(home).length, assets.length, `${id}: no game file was added\n${fetched.join("\n")}`);
  assert.deepEqual(fetched, [], `${id}: nothing but lists was downloaded`);
  const prepared = await runGradle(setup, ["--offline", "-I", join(out, "build", "mcedge-run-marker.gradle"), ...engine.gradle.runTasks!], join(out, "client.log"), (line) => lines.push(line)).done;
  assert.equal(prepared, 0, `${id}: a client run is prepared offline\n${lines.slice(-25).join("\n")}`);
  if (lines.some((l) => LIST.test(l.trim()))) console.log(`${id}: the loader asked for its lists again`);
  console.log(`${id}: first server started offline, ${assets.length} game files before and after; client run prepared offline`);
}

await stopGradleDaemons();
if (args.includes("--remove")) {
  // The last active engine stays: the default one of a fresh install, unless it is removed too.
  for (const id of ids) {
    const before = bytes(tools);
    const { size } = await status(id);
    const own = join(tools, "gradle-home", id);
    for (let i = 0; ; i++) {
      // A daemon that was asked to stop needs a moment to let go of its files.
      try { const r = await removeEngine(id); console.log(`${id}: removed ${r.removed.join(", ")}; kept ${r.kept.join(", ") || "nothing"}`); break; } catch (error) { if (i > 10) throw error; await new Promise((r) => setTimeout(r, 2000)); }
    }
    const freed = before - bytes(tools);
    // engines.json shrinks by its entry.
    assert.ok(Math.abs(freed - size) < 1000 && !existsSync(own), `${id}: announced ${size}, freed ${freed}`);
    console.log(`${id}: announced ${size} bytes, freed ${freed}`);
  }
}
console.log("engine-download OK");
