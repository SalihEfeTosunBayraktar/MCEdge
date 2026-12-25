/**
 * Q310: runs the runtime checks on every engine they support and writes one report
 * (docs/runtime/MATRIX.md, with the results in matrix.json): which check passes on which engine, and why one does not.
 *
 *   node tools/runtime-matrix.ts [words] [--engines a,b] [--jobs N] [--no-build] [--failed] [--resume] [--clients] [--list] [--report]
 *
 * Checks: tools/codegen-test/*-runtime.sh and rules-check.sh (a dedicated server on the codegen test project), and the
 * *-check.ts files with a `--run` option (a scenario on a headless server of a project of their own).
 * `--clients` also runs models-tests.sh (custom models, one screenshot per engine) with its game client on a hidden
 * Windows desktop: no window, no focus, no mouse. Clients never run without it.
 * `--jobs N` (Q471) runs N checks at once, each on another engine: an engine never runs two, so its built project, world and
 * run folder are used by one check; every server has free ports of its own. Without it the free memory decides (at most
 * MAX_JOBS); `--jobs 1` is one after another. The builds before the checks and the clients always run alone.
 * `--failed` runs only what has no pass yet. Results of other runs are kept, so a matrix can be filled in pieces.
 * `--resume` goes on with the last run that was started without it: what that run finished, passed or not, is not run again.
 * Every server check starts in a new world (the test project's run/world is deleted first).
 * Nothing heavy starts while C:/BrainOS/.ingame exists; the matrix then stops and can be continued with `--resume`.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { freemem } from "node:os";
import { join, resolve } from "node:path";
import { listEngines } from "../src/engines/registry.ts";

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

const MAX_JOBS = 3;
/** Memory a check needs: the Gradle JVM and the server. */
const JOB_BYTES = 4 * 2 ** 30;

interface Check { name: string; engines: string[]; project: boolean; command: (engine: string) => [string, string[]] }
interface Result { state: "pass" | "fail"; seconds: number; date: string; note: string }
type Results = Record<string, Record<string, Result>>;

const args = process.argv.slice(2);
const value = (flag: string) => { const at = args.indexOf(flag); return at < 0 ? undefined : args[at + 1]; };
const only = value("--engines")?.split(",");
const words = args.filter((a, i) => !a.startsWith("--") && !["--engines", "--jobs"].includes(args[i - 1]));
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
  const cell = (r?: Result) => (r ? (r.state === "pass" ? "pass" : "**FAIL**") : "-");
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
function output(program: string, argv: string[]): Promise<{ status: number | null; text: string }> {
  return new Promise((done) => {
    const child = spawn(program, argv, { cwd: ROOT, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, RUN_SERVER_PROPERTIES: "server-ip=127.0.0.1" } });
    const parts: Record<"stdout" | "stderr", Buffer[]> = { stdout: [], stderr: [] };
    child.stdout.on("data", (d: Buffer) => parts.stdout.push(d));
    child.stderr.on("data", (d: Buffer) => parts.stderr.push(d));
    const end = (status: number | null, error = "") => done({ status, text: `${Buffer.concat(parts.stdout)}\n${Buffer.concat(parts.stderr)}${error}` });
    child.on("error", (error) => end(null, String(error)));
    child.on("close", (status) => end(status));
  });
}

async function run(check: Check, engine: string): Promise<Result> {
  const started = Date.now();
  // A world of its own: mobs an earlier check left there, or land that is already made, change what a check sees.
  if (check.project) rmSync(join(TESTS, "project/out", engine, "run/world"), { recursive: true, force: true });
  const [program, argv] = check.command(engine);
  const done = await output(program, argv);
  let text = done.text;
  let ok = done.status === 0;
  if (check.name === "client-models") {
    // The hidden desktop's child has no console of its own to read from; the script writes its results to a file.
    const log = join(TESTS, "logs/models-results.txt");
    text = existsSync(log) ? readFileSync(log, "utf8") : text;
    ok = /client:.*shot \S+\.png, crash: 0, model errors: 0/.test(text);
  }
  return { state: ok ? "pass" : "fail", seconds: Math.round((Date.now() - started) / 1000), date: new Date().toISOString().slice(0, 10), note: ok ? "" : why(text) };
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
const wanted = (c: Check, e: string) => !finished.has(cellOf(c, e)) && (!args.includes("--failed") || results[c.name]?.[e]?.state !== "pass");
const saveRun = () => (mkdirSync(join(TESTS, "logs"), { recursive: true }), writeFileSync(RUN, JSON.stringify([...finished])));
const gameMode = () => existsSync(GAME_MODE);
const stop = () => { console.log(`game mode is on (${GAME_MODE}): stopped, continue with --resume`); process.exit(9); };

if (gameMode()) stop();
saveRun();
const notBuilt = new Set<string>();
const projectEngines = ENGINES.filter((e) => todo.some((c) => c.project && c.engines.includes(e) && wanted(c, e)));
if (projectEngines.length && !args.includes("--no-build")) {
  spawnSync(process.execPath, [join(TESTS, "make.ts")], { cwd: ROOT, stdio: "ignore", windowsHide: true });
  for (const e of projectEngines) {
    if (gameMode()) stop();
    const built = spawnSync(process.execPath, ["src/cli.ts", "build", join(TESTS, "project"), "--target", e], { cwd: ROOT, encoding: "utf8", windowsHide: true, maxBuffer: 1 << 27 });
    console.log(`build ${e}: ${built.status === 0 ? "OK" : "FAILED"}`);
    results["build (codegen test project)"] = { ...results["build (codegen test project)"], [e]: { state: built.status === 0 ? "pass" : "fail", seconds: 0, date: new Date().toISOString().slice(0, 10), note: built.status === 0 ? "" : why(`${built.stdout}\n${built.stderr}`) } };
    if (built.status !== 0) notBuilt.add(e);
    save();
  }
}

let failed = notBuilt.size;
/** Runs the checks of `list`, `limit` at once and never two on one engine; the engine with the most left goes first. */
async function runAll(list: Check[], limit: number): Promise<void> {
  const queues = new Map(ENGINES.map((e) => [e, list.filter((c) => c.engines.includes(e) && wanted(c, e) && !(c.project && notBuilt.has(e)))]));
  const busy = new Map<string, Promise<void>>();
  for (;;) {
    // Game mode: what runs ends, nothing new starts.
    if (gameMode()) { await Promise.all(busy.values()); stop(); }
    const [engine, queue] = [...queues].filter(([e]) => !busy.has(e)).sort((a, b) => b[1].length - a[1].length)[0] ?? [];
    if (engine && queue?.length && busy.size < limit) {
      const check = queue.shift()!;
      busy.set(engine, run(check, engine).then((result) => {
        results[check.name] = { ...results[check.name], [engine]: result };
        if (result.state === "fail") failed++;
        console.log(`${result.state.toUpperCase()}  ${check.name}  ${engine}  ${result.seconds} s${result.note ? `\n  ${result.note.split("\n").slice(0, 4).join("\n  ")}` : ""}`);
        save();
        finished.add(cellOf(check, engine));
        saveRun();
        busy.delete(engine);
      }));
    } else if (busy.size) await Promise.race(busy.values());
    else return;
  }
}
console.log(`${jobs} at once`);
await runAll(todo.filter((c) => c.name !== "client-models"), jobs);
await runAll(todo.filter((c) => c.name === "client-models"), 1);
console.log(`report: ${join(OUT, "MATRIX.md")}`);
process.exit(failed ? 1 : 0);
