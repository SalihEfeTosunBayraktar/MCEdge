/**
 * Q376: resource audit of the generated mods on every engine. The codegen test project (make.ts: every element type
 * the app offers) is built with the test probe (`build --probe`), then each engine runs a dedicated server (run.ts,
 * headless) for N minutes while the probe's scenario repeats a cycle: fake players join, every living / special
 * entity and projectile is summoned, every block is placed (block entities included), a hologram is placed and one
 * attached to a player, toasts are shown, 64 far chunks are force-loaded; then all of it is removed and the server
 * idles. After each cycle the probe reads `world` (entities, ticking block entities, loaded chunks, players, mean tick
 * time). Next to it this script samples the server JVM: heap after a forced GC (jcmd), GC time (jstat), threads, CPU
 * and bytes written, plus the world folder's size and the final `save-all flush`.
 * Thresholds and baseline: docs/audit/ (tools/audit/report.ts); a threshold that is exceeded fails the run.
 *
 *   node tools/codegen-test/resource-audit.ts [--minutes=5] [--engines=forge-1.16.5,...] [--no-build] [--label=run] [--update-baseline]
 *
 * No game client starts (no rendering is measured here). Skipped while C:/BrainOS/.ingame exists; every engine checks again.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { engineSetup } from "../../src/build/gradle.ts";
import { RconClient } from "../../src/build/rcon.ts";
import { clearScenario, readResult, writeScenario, type ScenarioStep } from "../../src/build/scenario.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { folderBytes, gitCommit, growth, machineCpuPct, median, processTree, round, stopIfInGame, writeReport } from "../audit/report.ts";

const T = import.meta.dirname;
const ROOT = join(T, "..", "..");
const PROJECT = join(T, "project");
const args = process.argv.slice(2);
const value = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const MINUTES = Number(value("minutes") ?? 5);
const label = value("label") ?? "run";
const engines = listEngines().filter((e) => !value("engines") || value("engines")!.split(",").includes(e.id));
const MOD = "wavethree";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

stopIfInGame();

// ---------------------------------------------------------------------------------------------------------------
// build
// ---------------------------------------------------------------------------------------------------------------
if (!args.includes("--no-build")) {
  const make = spawnSync(process.execPath, [join(T, "make.ts")], { cwd: ROOT, encoding: "utf8" });
  if (make.status !== 0) throw new Error(`make.ts failed\n${make.stderr}`);
  const builds = engines.map((e) => new Promise<[string, number]>((done) => {
    const log = join(T, "logs", `build-audit-${e.id}.log`);
    const child = spawn(process.execPath, ["src/cli.ts", "build", PROJECT, "--target", e.id, "--probe"], { cwd: ROOT, windowsHide: true });
    const out: Buffer[] = [];
    child.stdout.on("data", (d) => out.push(d));
    child.stderr.on("data", (d) => out.push(d));
    child.on("close", (code) => { writeFileSync(log, Buffer.concat(out)); done([e.id, code ?? 1]); });
  }));
  for (const [id, code] of await Promise.all(builds)) {
    console.log(`build ${id}: exit ${code}`);
    if (code !== 0) throw new Error(`build of ${id} failed; see tools/codegen-test/logs/build-audit-${id}.log`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// the scenario: one cycle of everything the project's elements can put into a world, then all of it removed
// ---------------------------------------------------------------------------------------------------------------
const ids = (folder: string) => {
  const dir = join(PROJECT, "elements", folder);
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, "")).sort() : [];
};
const entityIds = [...ids("living_entities"), ...ids("special_entities"), ...ids("projectiles")];
const blockIds = ids("blocks");
/** Seconds one cycle takes: 100 ticks loaded, 200 ticks idle, plus the steps themselves. */
const CYCLE_SECONDS = 17;
const CYCLES = Math.max(3, Math.floor((MINUTES * 60) / CYCLE_SECONDS));
const FAR = [4096, 4096, 4096 + 127, 4096 + 127];

function scenario(): { name: string; steps: ScenarioStep[] } {
  const steps: ScenarioStep[] = [
    // The rule names of 1.16.5-1.21.5, then the snake_case names of 26.x; the one an engine lacks fails harmlessly.
    { op: "command", command: "gamerule doMobSpawning false" },
    { op: "command", command: "gamerule doDaylightCycle false" },
    { op: "command", command: "gamerule spawn_mobs false" },
    { op: "command", command: "gamerule advance_time false" },
    { op: "command", command: "forceload add 0 0 15 15" },
    // What the world spawned by itself goes, so the baseline is the same on every run and engine.
    { op: "command", command: "kill @e[type=!minecraft:player]" },
    { op: "wait", ticks: 20 },
    // A new world can have a mountain here. In rock the mobs suffocate, and an enderman teleports into a chunk that does not
    // tick, where a killed mob is never removed.
    // Stone first: a fill that changes nothing counts as a probe error.
    { op: "command", command: "fill 0 98 0 15 138 15 minecraft:stone" },
    { op: "command", command: "fill 0 98 0 15 138 15 minecraft:air" },
    { op: "command", command: "kill @e[type=!minecraft:player]" },
    { op: "wait", ticks: 100 },
    { op: "read", what: "world", label: "base" },
  ];
  for (let c = 0; c < CYCLES; c++) {
    steps.push({ op: "player", name: "audit_a", pos: [4.5, 100, 4.5], ticking: true }, { op: "player", name: "audit_b", pos: [8.5, 100, 8.5], ticking: true });
    entityIds.forEach((id, i) => steps.push({ op: "command", command: `summon ${MOD}:${id} ${1 + (i % 14)} 100 ${1 + Math.floor(i / 14)} {NoAI:1b,PersistenceRequired:1b}` }));
    blockIds.forEach((id, i) => steps.push({ op: "command", command: `setblock ${1 + (i % 14)} 140 ${1 + Math.floor(i / 14)} ${MOD}:${id}` }));
    steps.push(
      { op: "call", procedure: "hologram_blocks", player: "audit_a" },
      { op: "call", procedure: "toast_blocks", player: "audit_b" },
      { op: "command", command: `forceload add ${FAR.join(" ")}` },
      { op: "wait", ticks: 100 },
      { op: "read", what: "world", label: `peak${c}` },
      { op: "call", procedure: "hologram_clear", player: "audit_a" },
      { op: "removePlayer", name: "audit_a" },
      { op: "removePlayer", name: "audit_b" },
      { op: "command", command: "fill 0 139 0 15 143 15 minecraft:air" },
      { op: "command", command: `forceload remove ${FAR.join(" ")}` },
      { op: "command", command: "kill @e[type=!minecraft:player]" },
      { op: "wait", ticks: 20 },
      // Drops of the killed mobs (items, experience) go too.
      { op: "command", command: "kill @e[type=!minecraft:player]" },
      { op: "wait", ticks: 180 },
      { op: "read", what: "world", label: `after${c}` },
    );
  }
  steps.push({ op: "wait", ticks: 200 }, { op: "read", what: "world", label: "final" });
  return { name: "resource audit", steps };
}

// ---------------------------------------------------------------------------------------------------------------
// one engine
// ---------------------------------------------------------------------------------------------------------------
/** Error lines that come from this machine, not from the mod (OSHI cannot read Windows' performance counter names in a Turkish locale). */
const ENVIRONMENT_NOISE = /HkeyPerformanceDataUtil/;

interface World { entities: number; blockEntityTickers: number; tickerTypes: Record<string, number>; blockEntities?: number; chunks: number; players: number; mspt: number; tick: number }

/** The descendants of `root` that are the game's JVM (not Gradle's own). */
function serverJvm(root: number): number | undefined {
  // The game's launcher class is on its command line; Gradle's own JVMs (wrapper, daemon, workers) carry org.gradle.* instead.
  const tree = processTree(root, (cmd) => /java(w)?\.exe/i.test(cmd) && /fml\.|net\.fabricmc|devlaunch|cpw\.mods|minecraftforge|bootstraplauncher|net\.minecraft/.test(cmd) && !/org\.gradle\.(launcher|wrapper|appname)|GradleWorkerMain/.test(cmd));
  return tree.pids.length === 1 ? tree.pids[0] : undefined;
}

/** The first raw GC.heap_info answer of the run, kept in the report so the parsed number can be checked. */
let heapInfo: string | undefined;
function jvmHeapAfterGc(jcmd: string, pid: number): number {
  spawnSync(jcmd, [String(pid), "GC.run"], { encoding: "utf8", windowsHide: true });
  const info = spawnSync(jcmd, [String(pid), "GC.heap_info"], { encoding: "utf8", windowsHide: true }).stdout;
  heapInfo ??= info;
  // The generations' totals (G1: one "garbage-first heap" line; JDK 8 parallel GC: PSYoungGen + ParOldGen).
  const used = [...info.matchAll(/total [^\n]*?used (\d+)K/g)].reduce((sum, m) => sum + Number(m[1]), 0);
  return used ? round(used / 1024, 1) : -1;
}

/** Total GC time (ms) and collections so far (jstat -gc: the GCT column is seconds). */
function jvmGc(jstat: string, pid: number): { ms: number; count: number } {
  const lines = spawnSync(jstat, ["-gc", String(pid)], { encoding: "utf8", windowsHide: true }).stdout.trim().split(/\r?\n/);
  if (lines.length < 2) return { ms: -1, count: -1 };
  const head = lines[0].trim().split(/\s+/);
  // The JVM prints decimals in the machine's locale (Turkish: a comma).
  const row = lines[1].trim().split(/\s+/).map((v) => Number(v.replace(",", ".")));
  const at = (name: string) => row[head.indexOf(name)] ?? 0;
  return { ms: at("GCT") * 1000, count: at("YGC") + at("FGC") + (head.includes("CGC") && Number.isFinite(at("CGC")) ? at("CGC") : 0) };
}

async function auditEngine(id: string): Promise<{ metrics: Record<string, number>; detail: Record<string, unknown>; notes: string[] }> {
  stopIfInGame();
  const engine = engines.find((e) => e.id === id)!;
  const engineDir = join(PROJECT, "out", id);
  if (!existsSync(join(engineDir, "build.gradle"))) throw new Error(`${id} is not built; run without --no-build`);
  const notes: string[] = [];
  heapInfo = undefined;
  // A fresh world each run, so the baseline is the same world every time (run/ is the test project's own output folder).
  rmSync(join(engineDir, "run", "world"), { recursive: true, force: true });
  writeScenario(engineDir, scenario());
  const runId = `audit${process.pid}${id.replace(/\W/g, "")}`;
  const commands = join(T, "logs", `audit-commands-${runId}.txt`);
  writeFileSync(commands, "@wait 880\n");
  const log = join(T, "logs", `run-runServer-${id}-${runId}.log`);
  const runner = spawn(process.execPath, [join(T, "run.ts"), id, "runServer", commands], { cwd: ROOT, env: { ...process.env, RUN_ID: runId }, windowsHide: true, stdio: "ignore" });
  const s = engineSetup(engine, engineDir);
  const jcmd = join(s.javaHome, "bin", "jcmd.exe");
  const jstat = join(s.javaHome, "bin", "jstat.exe");
  const started = Date.now();
  const logText = () => (existsSync(log) ? readFileSync(log, "utf8") : "");
  try {
    // Started: the server's "Done (" line, then its JVM in the runner's process tree.
    while (!/Done \(/.test(logText())) {
      if (runner.exitCode !== null) throw new Error(`${id}: the server ended before it started\n${logText().slice(-3000)}`);
      if (Date.now() - started > 600_000) throw new Error(`${id}: no server start after 10 minutes`);
      await sleep(1000);
    }
    const startupS = round((Date.now() - started) / 1000, 1);
    let pid: number | undefined;
    for (let i = 0; i < 20 && !pid; i++, await sleep(500)) pid = serverJvm(runner.pid!);
    if (!pid) throw new Error(`${id}: the server JVM was not found under run.ts (pid ${runner.pid})`);
    const runDirStart = folderBytes(join(engineDir, "run"));
    const series: Record<string, number[]> = { heap_after_gc_mb: [], threads: [], rss_mb: [] };
    const cpu: number[] = [];
    const load: number[] = [];
    let naturalGcMs = 0;
    let lastGc = jvmGc(jstat, pid).ms;
    const first = processTree(pid);
    let lastTree = first;
    let lastAt = Date.now();
    let nextSample = Date.now();
    // Sampled every 30 s until the probe's result is there (the scenario's own length is the run's length).
    while (!readResult(engineDir)) {
      if (runner.exitCode !== null) throw new Error(`${id}: the server ended during the scenario\n${logText().slice(-3000)}`);
      if (Date.now() - started > 870_000) throw new Error(`${id}: the scenario did not finish in time`);
      if (Date.now() >= nextSample) {
        const before = jvmGc(jstat, pid).ms;
        naturalGcMs += Math.max(0, before - lastGc);
        series.heap_after_gc_mb.push(jvmHeapAfterGc(jcmd, pid));
        lastGc = jvmGc(jstat, pid).ms;
        const tree = processTree(pid);
        series.threads.push(tree.threads);
        series.rss_mb.push(tree.mb);
        cpu.push(round(((tree.cpuS - lastTree.cpuS) / ((Date.now() - lastAt) / 1000)) * 100, 1));
        load.push(machineCpuPct());
        lastTree = tree;
        lastAt = Date.now();
        nextSample = Date.now() + 30_000;
      }
      await sleep(1000);
    }
    const scenarioMinutes = (Date.now() - started) / 60000 - startupS / 60;
    naturalGcMs += Math.max(0, jvmGc(jstat, pid).ms - lastGc);
    const end = processTree(pid);
    // Save and stop through RCON, timing the world save.
    const entry = JSON.parse(readFileSync(join(T, "logs", "runs", `${runId}-runServer-${id}.json`), "utf8")) as { rconPort: number };
    const rcon = await RconClient.open({ port: entry.rconPort, password: "wavethree" });
    const saveStart = Date.now();
    await rcon.command("save-all flush");
    const saveMs = Date.now() - saveStart;
    const runDirEnd = folderBytes(join(engineDir, "run"));
    await rcon.command("stop").catch(() => "");
    rcon.close();
    for (let i = 0; i < 60 && runner.exitCode === null; i++) await sleep(1000);

    const result = readResult(engineDir)!;
    const reads = result.steps.filter((st) => st.op === "read" && st.label);
    const world = (labelName: string) => reads.find((r) => r.label === labelName)?.value as World | undefined;
    const after = reads.filter((r) => /^after\d+$/.test(String(r.label))).map((r) => r.value as World);
    const peak = reads.filter((r) => /^peak\d+$/.test(String(r.label))).map((r) => r.value as World);
    const base = world("base");
    const final = world("final");
    // The residual is measured against the world after the first cleanup: chunks generated on the first load bring their
    // own animals and the first force-load leaves generated chunks, so "base" is not yet the steady state.
    const steady = after[0] ?? base;
    // An element the engine has no such thing for (a 1.16.5 chest raft) answers "Unknown entity"; counted apart.
    // Expected answers too: a rule name of another generation, a kill with nothing left to kill.
    const unsupported = /Unknown (entity|block)|Unknown or incomplete command|Incorrect argument for command.*gamerule|No entity was found/;
    const errors = result.steps.filter((st) => st.error && !unsupported.test(st.error));
    const skipped = [...new Set(result.steps.filter((st) => st.error && unsupported.test(st.error)).map((st) => String(st.error).replace(/^.*?: /, "")))];
    if (skipped.length) notes.push(`${id}: not on this engine (skipped each cycle): ${skipped.slice(0, 6).join("; ")}`);
    if (errors.length) notes.push(`${id}: ${errors.length} probe step errors, first: ${errors[0].op} ${String(errors[0].error).slice(0, 160)}`);
    if (median(load) > 50) notes.push(`${id}: machine CPU load median ${median(load)}% during the run (other sessions): MSPT and CPU are noisy`);
    const text = logText();
    const logErrors = text.split(/\r?\n/).filter((l) => /Exception in server tick loop|Crash report|\/ERROR\]|^\s*at net\.minecraft/.test(l) && !ENVIRONMENT_NOISE.test(l)).length;
    if (logErrors) notes.push(`${id}: ${logErrors} error lines in ${log.slice(ROOT.length + 1).replaceAll("\\", "/")}`);
    // The world brings its own ticking block entities (spawners, bee nests in the force-loaded chunks), a different number in every
    // world; only the mod's own are comparable between engines (Q378).
    const ownTickers = (w: World) => Object.entries(w.tickerTypes).filter(([type]) => type.startsWith(`${MOD}:`)).reduce((sum, [, n]) => sum + n, 0);
    const metrics: Record<string, number> = {
      startup_s: startupS,
      cycles_n: after.length,
      entities_base_n: base?.entities ?? -1,
      entities_peak_median: median(peak.map((p) => p.entities)),
      entities_residual_n: (final?.entities ?? -1) - (steady?.entities ?? 0),
      block_entity_tickers_base_n: base?.blockEntityTickers ?? -1,
      block_entity_tickers_peak_median: median(peak.map((p) => p.blockEntityTickers)),
      own_block_entity_tickers_peak_median: median(peak.map(ownTickers)),
      block_entity_tickers_residual_n: (final?.blockEntityTickers ?? -1) - (steady?.blockEntityTickers ?? 0),
      chunks_base_n: base?.chunks ?? -1,
      chunks_peak_median: median(peak.map((p) => p.chunks)),
      chunks_residual_n: (final?.chunks ?? -1) - (steady?.chunks ?? 0),
      players_residual_n: (final?.players ?? -1) - (steady?.players ?? 0),
      mspt_median: median(after.map((a) => a.mspt)),
      mspt_peak_median: median(peak.map((p) => p.mspt)),
      heap_after_gc_growth_mb: round((series.heap_after_gc_mb.at(-1) ?? 0) - (series.heap_after_gc_mb[1] ?? series.heap_after_gc_mb[0] ?? 0), 1),
      gc_pause_ms_per_min: round(naturalGcMs / scenarioMinutes, 0),
      cpu_pct_median: median(cpu.slice(1)),
      threads_end_n: end.threads,
      rss_end_mb: end.mb,
      disk_write_mb_per_min: round((end.writeMb - first.writeMb) / scenarioMinutes, 2),
      run_dir_growth_mb: round((runDirEnd - runDirStart) / 1048576, 2),
      save_all_ms: saveMs,
      probe_errors_n: errors.length,
      unsupported_elements_n: skipped.length,
      log_errors_n: logErrors,
      ...growth({ heap_after_gc_mb: series.heap_after_gc_mb, threads: series.threads, entities_after: after.map((a) => a.entities), block_entity_tickers_after: after.map((a) => a.blockEntityTickers), chunks_after: after.map((a) => a.chunks), players_after: after.map((a) => a.players) }, 1),
    };
    return { metrics, detail: { series, cpu, load, base, final, after, peak, heapInfo, log: log.slice(ROOT.length + 1) }, notes };
  } finally {
    clearScenario(engineDir);
    // Only the runner this script started, by pid (its tree: Gradle and the server).
    if (runner.exitCode === null && runner.pid) spawnSync("taskkill", ["/PID", String(runner.pid), "/T", "/F"], { windowsHide: true });
    rmSync(commands, { force: true });
  }
}

const groups: Record<string, Record<string, number>> = {};
const detail: Record<string, unknown> = {};
const notes: string[] = [];
let failedEngines = 0;
for (const e of engines) {
  console.log(`== ${e.id}`);
  try {
    const r = await auditEngine(e.id);
    groups[e.id] = r.metrics;
    detail[e.id] = r.detail;
    notes.push(...r.notes);
    console.log(JSON.stringify(r.metrics));
  } catch (error) {
    failedEngines++;
    notes.push(`${e.id}: audit failed: ${String(error).split("\n")[0].slice(0, 300)}`);
    console.error(String(error).slice(0, 2000));
  }
}
const ok = writeReport({
  kind: "engines",
  label,
  at: new Date().toISOString(),
  commit: gitCommit(),
  options: { minutes: MINUTES, cycles: CYCLES, engines: engines.map((e) => e.id), entities: entityIds.length, blocks: blockIds.length },
  groups,
  detail,
  notes,
}, args.includes("--update-baseline"));
process.exit(ok && failedEngines === 0 ? 0 : 1);
