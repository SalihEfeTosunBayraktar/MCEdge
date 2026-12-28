/**
 * Q310: runs the runtime checks on every engine they support and writes one report
 * (docs/runtime/MATRIX.md, with the results in matrix.json): which check passes on which engine, and why one does not.
 *
 *   node tools/runtime-matrix.ts [words] [--engines a,b] [--changed] [--jobs N] [--gradle] [--no-build] [--failed] [--resume] [--minutes N] [--clients] [--list] [--report]
 *
 * Checks: tools/codegen-test/*-runtime.sh and rules-check.sh (a dedicated server on the codegen test project), and the
 * *-check.ts files with a `--run` option (a scenario on a headless server of a project of their own).
 * `--clients` also runs models-tests.sh (custom models, one screenshot per engine) with its game client on a hidden
 * Windows desktop: no window, no focus, no mouse. Clients never run without it.
 * Servers are compiled and started without Gradle (tools/fast-run, Q528) and many run at once, also on one engine: a check of the
 * codegen test project gets its own copy of the engine's built project. The builds before the checks and GRADLE_CHECKS still go
 * through Gradle, so what the app does stays covered. `--gradle` runs everything through Gradle, one check per engine at a time.
 * `--jobs N` runs N at once; without it the free memory decides (at most MAX_JOBS), and it is looked at again before each start.
 * A check that fails beside others runs once more alone; when it passes then, the report says so. That first failure is kept,
 * so a run stopped in between goes on with the run alone. Clients always run alone.
 * `--changed` starts servers only for what changed since it last passed here (Q528). It does not guess from file names: the mods are
 * generated, and a check whose generated project, steps and script are the same as in a run that passed takes that run's result
 * (its own assertions still run). For the daily work; a release runs everything. Every run without `--gradle` records its passes.
 * `--failed` runs only what has no pass yet. Results of other runs are kept, so a matrix can be filled in pieces.
 * `--resume` goes on with the last run that was started without it: what that run finished, passed or not, is not run again.
 * `--minutes N` starts nothing new after N minutes, for a computer shared with other work; go on with `--resume`.
 * Every server check starts in a new world.
 * Nothing heavy starts while C:/BrainOS/.ingame exists; the matrix then stops and can be continued with `--resume`.
 */
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { freemem } from "node:os";
import { join, resolve } from "node:path";
import { listEngines } from "../src/engines/registry.ts";
import { compileProject, fastRuns, hashFiles, launchOf, projectHash } from "./fast-run/launch.ts";
import { makeTempDir, removeTempDir } from "./test-temp.ts";

const ROOT = resolve(import.meta.dirname, "..");
// Every engine, whatever this computer has active; the children inherit it. Empty: as engines.json of the toolchains folder
// says, so an engine downloaded into a Gradle home of its own is used from there.
process.env.MCEDGE_ACTIVE_ENGINES ??= "all";
const TESTS = join(ROOT, "tools/codegen-test");
const OUT = join(ROOT, "docs/runtime");
const GAME_MODE = "C:/BrainOS/.ingame";
const ENGINES = listEngines().map((e) => e.id).sort();

/** Runtime scripts the matrix leaves out, with the reason. */
const LEFT_OUT: Record<string, string> = {
  "gui-keep-runtime.sh": "joins a game client",
  "etr-runtime-check.sh": "needs the ETREconomy project",
  "legacy-vars-check.sh": "prints values for a person to read, no pass or fail",
  "server-run-tests.sh": "prints a summary, no pass or fail; every check here starts a server",
  "q413-tasit-check.ts": "needs the converted tasit_modu workspace as an argument",
};
/** Scenario checks whose `--run` part reads one Minecraft version only. */
const ONLY_ENGINES: Record<string, string[]> = { "fixed-time-check.ts": ["fabric-26.3", "neoforge-26.3"] };
const EXTRA_SCRIPTS = ["rules-check.sh"];

/** Checks that start their server through Gradle in every mode: one plain scenario per engine. */
const GRADLE_CHECKS = ["q427-probe-port-check"];

interface Check { name: string; engines: string[]; project: boolean; command: (engine: string) => [string, string[]] }
/** `note` of a pass: it failed beside other checks and passed alone. */
interface Result { state: "pass" | "fail"; seconds: number; date: string; note: string }
type Results = Record<string, Record<string, Result>>;

const args = process.argv.slice(2);
const value = (flag: string) => { const at = args.indexOf(flag); return at < 0 ? undefined : args[at + 1]; };
const only = value("--engines")?.split(",");
if (args.includes("--gradle")) process.env.MCEDGE_TEST_FAST = "0";
const fast = fastRuns();
const MAX_JOBS = fast ? 10 : 3;
/** Memory a check needs: the server, and with Gradle its JVM too. */
const JOB_BYTES = (fast ? 1.4 : 4) * 2 ** 30;
const words = args.filter((a, i) => !a.startsWith("--") && !["--engines", "--jobs", "--minutes"].includes(args[i - 1]));
const jobs = Number(value("--jobs") ?? Math.min(MAX_JOBS, Math.max(1, Math.floor(freemem() / JOB_BYTES))));
if (!Number.isInteger(jobs) || jobs < 1) throw new Error("--jobs takes a whole number from 1");
for (const e of only ?? []) if (!ENGINES.includes(e)) throw new Error(`unknown engine ${e}; the engines are ${ENGINES.join(", ")}`);

const gitBash = [process.env.MCEDGE_BASH, "C:/Program Files/Git/bin/bash.exe"].find((p) => p && existsSync(p)) ?? "bash";

/** Scripts whose default is one engine but that know every engine. */
const ALL_ENGINES = new Set(["hooks-runtime.sh", "triggers-runtime.sh"]);

/**
 * Engines a script runs on: its default list (`E=${@:-...}`) or the one engine it is written for (`e=...`), and those its
 * probe class (`<name>probe/<engine>/`) is written for.
 */
function scriptEngines(file: string): string[] {
  if (ALL_ENGINES.has(file)) return ENGINES;
  const text = readFileSync(join(TESTS, file), "utf8");
  const list = (text.match(/^E=\$\{@:-([^}]*)\}/m)?.[1] ?? text.match(/^e=(\S+)$/m)?.[1] ?? "").split(/\s+/);
  const probe = text.match(/codegen-test\/(\w+probe)\//)?.[1];
  if (/^E=/m.test(text) && probe && existsSync(join(TESTS, probe))) list.push(...readdirSync(join(TESTS, probe)));
  return ENGINES.filter((e) => list.includes(e));
}

function checks(): Check[] {
  const list: Check[] = [];
  for (const file of readdirSync(TESTS).sort()) {
    const script = (file.endsWith("-runtime.sh") || EXTRA_SCRIPTS.includes(file)) && !LEFT_OUT[file];
    if (script) {
      const engines = scriptEngines(file);
      if (engines.length) list.push({ name: file.replace(/\.sh$/, ""), engines, project: true, command: (e) => [gitBash, [`tools/codegen-test/${file}`, e]] });
    } else if (file.endsWith("-check.ts") && !LEFT_OUT[file] && /indexOf\("--run"\)|includes\("--run"\)/.test(readFileSync(join(TESTS, file), "utf8"))) {
      list.push({ name: file.replace(/\.ts$/, ""), engines: ONLY_ENGINES[file] ?? ENGINES, project: false, command: (e) => [process.execPath, [`tools/codegen-test/${file}`, "--run", e]] });
    }
  }
  if (args.includes("--clients")) {
    const hidden = (e: string): [string, string[]] => ["powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(TESTS, "rpshot/hidden_run.ps1"), `mcedge_matrix_${process.pid}`, ROOT, gitBash, "tools/codegen-test/models-tests.sh", e]];
    list.push({ name: "client-models", engines: ENGINES, project: true, command: hidden });
  }
  return list
    .filter((c) => words.length === 0 || words.some((w) => c.name.includes(w)))
    .map((c) => ({ ...c, engines: c.engines.filter((e) => !only || only.includes(e)) }))
    .filter((c) => c.engines.length);
}

const file = join(OUT, "matrix.json");
const results: Results = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};

function save(): void {
  mkdirSync(OUT, { recursive: true });
  const names = Object.keys(results).sort();
  // Sorted, so the file does not depend on which check ended first.
  const sorted = Object.fromEntries(names.map((n) => [n, Object.fromEntries(Object.entries(results[n]).sort(([a], [b]) => (a < b ? -1 : 1)))]));
  writeFileSync(file, JSON.stringify(sorted, null, 1) + "\n");
  const cell = (r?: Result) => (r ? (r.state === "pass" ? (r.note ? "pass (alone)" : "pass") : "**FAIL**") : "-");
  const all = names.flatMap((n) => Object.values(results[n]));
  const lines = [
    "# Runtime check matrix",
    "",
    `Written by \`node tools/runtime-matrix.ts\` (Q310). ${all.filter((r) => r.state === "pass").length} of ${all.length} runs pass; \`-\`: the check is not written for that engine, or was not run.`,
    "",
    `| Check | ${ENGINES.join(" | ")} |`,
    `| --- | ${ENGINES.map(() => "---").join(" | ")} |`,
    ...names.map((n) => `| ${n} | ${ENGINES.map((e) => cell(results[n][e])).join(" | ")} |`),
  ];
  const failed = names.flatMap((n) => Object.entries(results[n]).filter(([, r]) => r.state === "fail").map(([e, r]) => ({ n, e, r })));
  if (failed.length) lines.push("", "## Failures", "", ...failed.flatMap(({ n, e, r }) => [`### ${n} on ${e} (${r.date})`, "", "```", r.note, "```", ""]));
  const alone = names.flatMap((n) => Object.entries(results[n]).filter(([, r]) => r.state === "pass" && r.note).map(([e, r]) => ({ n, e, r })));
  if (alone.length) lines.push("", "## Passed only alone", "", "Failed beside other checks, passed when run again by itself.", "", ...alone.flatMap(({ n, e, r }) => [`### ${n} on ${e} (${r.date})`, "", "```", r.note, "```", ""]));
  lines.push("", "## Left out", "", ...Object.entries(LEFT_OUT).map(([n, why]) => `- \`${n}\`: ${why}.`), "- Game clients run only with `--clients` (on a hidden desktop).");
  writeFileSync(join(OUT, "MATRIX.md"), lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n");
}

/** The lines of a run that say what went wrong, else its end. */
function why(output: string): string {
  const lines = output.split(/\r?\n/).filter((l) => l.trim());
  const told = lines.filter((l) => /MISSING|\bFAIL|ERROR|AssertionError|error:/.test(l));
  return (told.length ? told.slice(0, 12) : lines.slice(-8)).map((l) => l.trim().slice(0, 300)).join("\n");
}

/** Runs a program to its end without a window. */
function output(program: string, argv: string[], env: Record<string, string>): Promise<{ status: number | null; text: string }> {
  return new Promise((done) => {
    const child = spawn(program, argv, { cwd: ROOT, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, RUN_SERVER_PROPERTIES: "server-ip=127.0.0.1", ...env } });
    const parts: Record<"stdout" | "stderr", Buffer[]> = { stdout: [], stderr: [] };
    child.stdout.on("data", (d: Buffer) => parts.stdout.push(d));
    child.stderr.on("data", (d: Buffer) => parts.stderr.push(d));
    const end = (status: number | null, error = "") => done({ status, text: `${Buffer.concat(parts.stdout)}\n${Buffer.concat(parts.stderr)}${error}` });
    child.on("error", (error) => end(null, String(error)));
    child.on("close", (status) => end(status));
  });
}

/** What passed, for --changed: results of scenarios (tools/fast-run/server.ts) and an empty file per script, named by hashes of what ran. */
const PASSED = join(TESTS, "logs/passed");
const changed = fast && args.includes("--changed");
if (args.includes("--changed") && !fast) throw new Error("--changed needs runs without Gradle");

/** The mark of a script check that passed: the engine's generated test project, the script and the files it names. */
function scriptMark(check: Check, engine: string): string {
  const script = join(TESTS, `${check.name}.sh`);
  const named = [...readFileSync(script, "utf8").matchAll(/codegen-test\/([\w.-]+)(\$?)/g)].filter(([, name]) => name !== "project" && name !== "logs");
  const files = readdirSync(TESTS).filter((f) => named.some(([, name, open]) => (open ? f.startsWith(name) : f === name))).sort();
  const parts = [projectHash(join(TESTS, "project/out", engine)), hashFiles([script, join(TESTS, "run.ts"), ...files.map((f) => join(TESTS, f))])];
  return join(PASSED, `${check.name}-${engine}-${parts.map((h) => h.slice(0, 12)).join("-")}`);
}
const isScript = (check: Check) => check.project && check.name !== "client-models";
const samePass = (check: Check, engine: string) => changed && isScript(check) && existsSync(scriptMark(check, engine));
let records = 0;

/** A copy of the engine's built test project for one check: its own world, run folder and probe classes. */
function projectCopy(engine: string): string {
  const copy = makeTempDir("mcedge-matrix-");
  const from = join(TESTS, "project/out", engine);
  for (const part of ["src", "build.gradle", "settings.gradle", "gradle.properties", "build/classes", "build/resources", "build/mcedge-fast"]) {
    if (existsSync(join(from, part))) cpSync(join(from, part), join(copy, "out", engine, part), { recursive: true });
  }
  return copy;
}

async function run(check: Check, engine: string): Promise<Result> {
  const started = Date.now();
  if (samePass(check, engine)) return { state: "pass", seconds: results[check.name]?.[engine]?.seconds ?? 0, date: today(), note: "" };
  const copy = fast && isScript(check) ? projectCopy(engine) : undefined;
  // A check that also drives a server by hand needs the world its scenarios left, so it never takes an old result.
  const file = join(TESTS, `${check.name}.ts`);
  const record = fast && !check.project && !GRADLE_CHECKS.includes(check.name) && !readFileSync(file, "utf8").includes('"run_server"') ? join(PASSED, `new-${process.pid}-${records++}`) : undefined;
  // A world of its own: mobs an earlier check left there, or land that is already made, change what a check sees.
  if (check.project && !copy) rmSync(join(TESTS, "project/out", engine, "run/world"), { recursive: true, force: true });
  const [program, argv] = check.command(engine);
  const done = await output(program, argv, { ...(copy ? { RUN_PROJECT: copy.replaceAll("\\", "/") } : {}), ...(record ? { MCEDGE_TEST_RECORD: record, MCEDGE_TEST_CHECK: file, ...(changed ? { MCEDGE_TEST_REPLAY: PASSED } : {}) } : {}), ...(GRADLE_CHECKS.includes(check.name) ? { MCEDGE_TEST_FAST: "0" } : {}) });
  if (copy) removeTempDir(copy);
  let text = done.text;
  let ok = done.status === 0;
  if (check.name === "client-models") {
    // The hidden desktop's child has no console of its own to read from; the script writes its results to a file.
    const log = join(TESTS, "logs/models-results.txt");
    text = existsSync(log) ? readFileSync(log, "utf8") : text;
    ok = /client:.*shot \S+\.png, crash: 0, model errors: 0/.test(text);
  }
  if (ok && copy) (mkdirSync(PASSED, { recursive: true }), writeFileSync(scriptMark(check, engine), ""));
  if (record && existsSync(record)) {
    if (ok) for (const name of readdirSync(record)) renameSync(join(record, name), join(PASSED, name));
    rmSync(record, { recursive: true, force: true });
  }
  return { state: ok ? "pass" : "fail", seconds: (changed && results[check.name]?.[engine]?.seconds) || Math.round((Date.now() - started) / 1000), date: today(), note: ok ? "" : why(text) };
}

const todo = checks();
if (args.includes("--list")) {
  for (const c of todo) console.log(`${c.name}: ${c.engines.join(" ")}`);
  process.exit(0);
}
if (args.includes("--report")) { save(); process.exit(0); }
// What this run has finished, for --resume.
const RUN = join(TESTS, "logs/matrix-run.json");
const finished = new Set<string>(args.includes("--resume") && existsSync(RUN) ? JSON.parse(readFileSync(RUN, "utf8")) as string[] : []);
const cellOf = (c: Check, e: string) => `${c.name} ${e}`;
/** First failures, beside other checks, of checks that have not run alone yet: a stop must not lose them. */
const FIRST = join(TESTS, "logs/matrix-first.json");
const firsts: Record<string, string> = args.includes("--resume") && existsSync(FIRST) ? JSON.parse(readFileSync(FIRST, "utf8")) : {};
const wanted = (c: Check, e: string) => !finished.has(cellOf(c, e)) && (!args.includes("--failed") || results[c.name]?.[e]?.state !== "pass");
const saveRun = () => (mkdirSync(join(TESTS, "logs"), { recursive: true }), writeFileSync(RUN, JSON.stringify([...finished])), writeFileSync(FIRST, JSON.stringify(firsts)));
const gameMode = () => existsSync(GAME_MODE);
const until = Date.now() + Number(value("--minutes") ?? Infinity) * 60_000;
const mustStop = () => gameMode() || Date.now() > until;
const stop = () => { console.log(`${gameMode() ? `game mode is on (${GAME_MODE})` : "time is up"}: stopped, continue with --resume`); process.exit(9); };

if (gameMode()) stop();
saveRun();
const today = () => new Date().toISOString().slice(0, 10);
let failed = 0;

/** Builds the codegen test project on an engine with Gradle, for the checks that run it; with --changed it is only generated, and compiled when one of them runs. */
async function build(engine: string, forChecks: Check[]): Promise<boolean> {
  const started = Date.now();
  const built = await output(process.execPath, ["src/cli.ts", "build", join(TESTS, "project"), "--target", engine, ...(changed ? ["--no-gradle"] : [])], {});
  let ok = built.status === 0;
  if (ok && fast && !forChecks.every((c) => samePass(c, engine))) {
    const dir = join(TESTS, "project/out", engine);
    const log: string[] = [];
    ok = (await compileProject(await launchOf(listEngines().find((e) => e.id === engine)!, dir), dir, (line) => log.push(line))) === 0;
    if (!ok) built.text = log.join("\n");
  }
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(`build ${engine}: ${ok ? "OK" : "FAILED"}  ${seconds} s`);
  if (!changed) results["build (codegen test project)"] = { ...results["build (codegen test project)"], [engine]: { state: ok ? "pass" : "fail", seconds, date: today(), note: ok ? "" : why(built.text) } };
  save();
  return ok;
}

/** Runs the checks of `list`, `limit` at once, the longest first; through Gradle never two on one engine. */
async function runAll(list: Check[], limit: number): Promise<void> {
  const seconds = (c: Check, e: string) => results[c.name]?.[e]?.seconds ?? 60;
  const left = list.flatMap((check) => check.engines.filter((engine) => wanted(check, engine)).map((engine) => ({ check, engine }))).sort((a, b) => seconds(b.check, b.engine) - seconds(a.check, a.engine));
  const running = new Map<Promise<void>, string>();
  const start = (engine: string, work: () => Promise<void>) => {
    const job: Promise<void> = work().then(() => void running.delete(job));
    running.set(job, engine);
  };
  const again: ((typeof left)[number] & { first: string })[] = [];
  const needed = [...left];
  // What failed beside others before a stop runs alone, at the end.
  for (let i = left.length; i--;) {
    const first = firsts[cellOf(left[i].check, left[i].engine)];
    if (first !== undefined) again.push({ ...left.splice(i, 1)[0], first });
  }
  const finish = (check: Check, engine: string, result: Result) => {
    results[check.name] = { ...results[check.name], [engine]: result };
    if (result.state === "fail") failed++;
    console.log(`${result.state.toUpperCase()}  ${check.name}  ${engine}  ${result.seconds} s${result.note ? `\n  ${result.note.split("\n").slice(0, 4).join("\n  ")}` : ""}`);
    save();
    finished.add(cellOf(check, engine));
    delete firsts[cellOf(check, engine)];
    saveRun();
  };
  const toBuild = args.includes("--no-build") ? [] : ENGINES.filter((e) => needed.some((l) => l.check.project && l.engine === e));
  const building = new Set(toBuild);
  if (toBuild.length) spawnSync(process.execPath, [join(TESTS, "make.ts")], { cwd: ROOT, stdio: "ignore", windowsHide: true });
  while (left.length || toBuild.length || running.size) {
    // Game mode or --minutes: what runs ends, nothing new starts.
    if (mustStop()) { await Promise.all(running.keys()); stop(); }
    if (running.size < limit && (!running.size || freemem() > JOB_BYTES)) {
      const free = (engine: string) => fast || ![...running.values()].includes(engine);
      const engine = toBuild.find(free);
      if (engine) {
        toBuild.splice(toBuild.indexOf(engine), 1);
        start(engine, async () => {
          const ok = await build(engine, needed.filter((l) => l.check.project && l.engine === engine).map((l) => l.check));
          building.delete(engine);
          if (ok) return;
          failed++;
          for (const list of [left, again]) for (let i = list.length; i--;) if (list[i].check.project && list[i].engine === engine) list.splice(i, 1);
        });
        continue;
      }
      const at = left.findIndex((l) => free(l.engine) && !(l.check.project && building.has(l.engine)));
      if (at >= 0) {
        const [{ check, engine }] = left.splice(at, 1);
        start(engine, async () => {
          const result = await run(check, engine);
          if (result.state === "fail" && limit > 1) {
            again.push({ check, engine, first: result.note });
            firsts[cellOf(check, engine)] = result.note;
            saveRun();
            console.log(`fails beside others, runs again alone: ${check.name}  ${engine}\n  ${result.note.split("\n").slice(0, 4).join("\n  ")}`);
          } else finish(check, engine, result);
        });
        continue;
      }
    }
    await Promise.race([...running.keys(), new Promise((done) => setTimeout(done, 1000))]);
  }
  for (const { check, engine, first } of again) {
    if (mustStop()) stop();
    const result = await run(check, engine);
    finish(check, engine, result.state === "pass" ? { ...result, note: `beside other checks: ${first}` } : result);
  }
}
const began = Date.now();
console.log(`${jobs} at once${fast ? "" : ", through Gradle"}`);
await runAll(todo.filter((c) => c.name !== "client-models"), jobs);
await runAll(todo.filter((c) => c.name === "client-models"), 1);
console.log(`${Math.round((Date.now() - began) / 60_000)} min`);
console.log(`report: ${join(OUT, "MATRIX.md")}`);
process.exit(failed ? 1 : 0);
