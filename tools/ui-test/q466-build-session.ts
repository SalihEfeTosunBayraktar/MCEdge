/**
 * Q466: Build generates all its engines in one generator process. With a fake Gradle (no JVM, no game): a 3-engine Build
 * forks the generator once and still sends start / generation lines / done per engine in order; an engine whose
 * generation fails reports its error and the next engine still builds; Cancel task during a generation stops it and
 * the engines after it; a later Regenerate code works with a new process.
 * Hidden window. Windows only (fake gradle.bat). Needs `npm run build:app`.
 *   node tools/ui-test/q466-build-session.ts
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir } from "../test-temp.ts";
import { assert, exampleProject, launchApp } from "./cdp.ts";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on; the test must not start anything heavy");
if (process.platform !== "win32") {
  console.log("SKIP q466-build-session (Windows only)");
  process.exit(0);
}

// A Gradle that ends at once (the build then has no jar: done with ok false, which is fine here).
const toolchains = makeTempDir("mcedge-q466-toolchains-");
for (const name of ["gradle-7.6.4", "gradle-9.8.2", "jdk8-fake", "jdk-21-fake", "jdk-25-fake"]) {
  mkdirSync(join(toolchains, name), { recursive: true });
  if (!name.startsWith("gradle")) continue;
  mkdirSync(join(toolchains, name, "bin"));
  writeFileSync(join(toolchains, name, "bin", "gradle.bat"), "@echo off\r\nexit /b 0\r\n");
  chmodSync(join(toolchains, name, "bin", "gradle.bat"), 0o755);
}
process.env.MCEDGE_TOOLCHAINS = toolchains;

const engines = ["fabric-1.21.5", "forge-1.16.5", "neoforge-26.3"];
const dir = exampleProject();
const info = JSON.parse(readFileSync(join(dir, "mcedge.json"), "utf8"));
info.mod.dependencies = [];
writeFileSync(join(dir, "mcedge.json"), JSON.stringify(info, null, 2));

type Event = { type: string; engineId: string; line?: string; ok?: boolean; stopped?: boolean };
const app = await launchApp({ project: dir });
try {
  await app.waitFor(`document.querySelector(".tile, .rail")`, 60000);
  await app.eval(`(window.__events = [], window.mcedge.onBuildEvent((e) => window.__events.push(e)), 1)`);
  // Count generator processes the main process forks.
  await app.mainEval(`(() => { const up = (process.mainModule ? process.mainModule.require : require)("electron").utilityProcess; const fork = up.fork.bind(up); globalThis.__forks = 0; up.fork = (...a) => (globalThis.__forks++, fork(...a)); return 1; })()`);
  const d = JSON.stringify(dir);
  const events = () => app.eval<Event[]>(`window.__events`);
  const reset = () => app.eval(`(window.__events.length = 0, globalThis.__forks = 0, 1)`).then(() => app.mainEval(`(globalThis.__forks = 0, 1)`));

  // 1. Three engines, one process, per-engine events in order.
  await reset();
  await app.eval(`window.mcedge.build(${d}, ${JSON.stringify(engines)})`);
  let seen = await events();
  const order = seen.filter((e) => e.type === "start" || e.type === "done").map((e) => `${e.type}:${e.engineId}`);
  assert(JSON.stringify(order) === JSON.stringify(engines.flatMap((id) => [`start:${id}`, `done:${id}`])), `events per engine in order: ${order.join(", ")}`);
  for (const id of engines) assert(existsSync(join(dir, "out", id, "src", "main", "java")), `${id} generated`);
  const forks = await app.mainEval<number>(`globalThis.__forks`);
  assert(forks === 1, `one generator process for the build (forked ${forks})`);
  console.log("ok   3 engines: one generator process, events per engine in order");

  // 2. A failing generation (out/<engine>/src is a file) is that engine's error; the next engine still builds.
  rmSync(join(dir, "out", engines[1], "src"), { recursive: true, force: true });
  writeFileSync(join(dir, "out", engines[1], "src"), "not a folder");
  rmSync(join(dir, "out", engines[2], "src"), { recursive: true, force: true });
  await reset();
  await app.eval(`window.mcedge.build(${d}, ${JSON.stringify(engines)})`);
  seen = await events();
  assert(seen.some((e) => e.engineId === engines[1] && e.type === "line" && /ENOTDIR/.test(e.line ?? "")), `${engines[1]}: its error is shown: ${JSON.stringify(seen.filter((e) => e.engineId === engines[1])).slice(0, 400)}`);
  assert(seen.some((e) => e.engineId === engines[1] && e.type === "done" && e.ok === false), `${engines[1]}: done, failed`);
  assert(existsSync(join(dir, "out", engines[2], "src", "main", "java")) && seen.some((e) => e.engineId === engines[2] && e.type === "done"), `${engines[2]} still generated after the failure`);
  assert(seen.filter((e) => e.engineId === engines[2] && /not generated|error/i.test(e.line ?? "")).every((e) => !/ENOTDIR|not a folder/.test(e.line ?? "")), `${engines[2]} is not affected by the other engine's error`);
  rmSync(join(dir, "out", engines[1], "src"), { force: true });
  console.log("ok   a failed generation stays with its engine; the next engine builds");

  // 3. Cancel task during the first engine's generation: it and the engines after it end as stopped.
  await reset();
  const build = app.eval(`window.mcedge.build(${d}, ${JSON.stringify(engines)})`);
  await app.waitFor(`window.__events.some((e) => e.type === "start")`, 30000);
  await app.mainEval(`new Promise((r) => { const t = setInterval(() => { if (globalThis.__forks > 0) { clearInterval(t); r(1); } }, 5); })`);
  await app.eval(`window.mcedge.cancelGradle()`);
  await build;
  seen = await events();
  const done = seen.filter((e) => e.type === "done");
  assert(done.length === engines.length && done.every((e) => e.ok === false && e.stopped === true), `every engine ends stopped: ${JSON.stringify(done)}`);
  console.log("ok   Cancel task during generation stops the build");

  // 4. Afterwards Regenerate code runs in a new process.
  await reset();
  rmSync(join(dir, "out", engines[0], "src"), { recursive: true, force: true });
  await app.eval(`window.mcedge.regenerate(${d}, ${JSON.stringify(engines)})`);
  seen = await events();
  assert(engines.every((id) => seen.some((e) => e.engineId === id && e.type === "done" && e.ok === true)), `regenerate after cancel: ${JSON.stringify(seen.filter((e) => e.type === "done"))}`);
  assert(existsSync(join(dir, "out", engines[0], "src", "main", "java")), "regenerated");
  console.log("ok   Regenerate code after a cancel");
} finally {
  await app.close();
}
console.log("PASS q466-build-session");
