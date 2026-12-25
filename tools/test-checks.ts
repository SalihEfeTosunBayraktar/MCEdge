/**
 * Runs the checks that need neither Gradle nor a window (Q307), one node process each, with a time limit; a failed check is
 * retried once and reported as flaky when the second run passes.
 *
 *   npm run test:codegen    tools/codegen-test/*-check.ts, then `build examples/hello --no-gradle`
 *   npm run test:mcp        tools/mcp-test/*.ts over the real `mcedge mcp` server
 *   npm run test:codegen -- tags rename    only checks whose name contains one of the words
 *
 * A check that prints `SKIP <reason>` and exits 0 is listed as skipped, never as passed. Exit code 1 when any check fails.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO = resolve(import.meta.dirname, "..");
// The checks run every engine, whatever this computer has active (src/engines/manager.ts).
process.env.MCEDGE_ACTIVE_ENGINES ??= "all";

/** Files of each folder that are not Gradle-free checks, with the reason. Everything else in the folder is run. */
const EXCLUDED: Record<string, Record<string, string>> = {
  codegen: {
    "multi-client-check": "starts a server and two game clients through Gradle (manual: needs an engine and a built project)",
    "bubble-other-check": "runs Gradle on a built project (manual)",
    "rename-real-check": "needs a project dir argument (a real project)",
    "q413-tasit-check": "needs the converted tasit_modu copy as an argument (local project, not in the repo)",
    "q486-q489-runtime-check": "heavy: Gradle and a dedicated server per engine, needs engine names",
  },
  mcp: {
    "client": "helper, not a test",
    "cascade-fixture": "helper, not a test",
    "list-tools": "prints the tool table for docs/MCP.md",
    "scenario-run": "heavy tool: Gradle and a dedicated server",
    "scenario": "heavy: Gradle and a dedicated server",
    "tick-profile": "heavy: Gradle and a dedicated server",
    "projectile-bounce": "heavy: Gradle and a dedicated server",
    "profile": "heavy: Gradle, a dedicated server, and with --client a game client",
    "build-errors": "runs a real Gradle build",
    "build-explain": "runs real failing Gradle builds",
    "code-mode": "needs the ETREconomy-Legacy project and Gradle",
    "blockbench": "needs the ETREconomy project and Blockbench",
    "installed": "needs an installed or packaged MCEdge",
    "curseforge": "downloads the Gradle toolchains it needs",
  },
};
const TIMEOUT_MS = Number(process.env.CHECK_LIMIT_MS ?? 300_000);
/** Checks that run every engine over the big codegen project (coverage-check took 8.6 min): six times the limit. */
const SLOW = new Set(["coverage-check"]);

const kind = process.argv[2];
if (kind !== "codegen" && kind !== "mcp") {
  console.error("usage: node tools/test-checks.ts codegen|mcp [words]");
  process.exit(2);
}
const words = process.argv.slice(3);
const folder = join(REPO, "tools", kind === "codegen" ? "codegen-test" : "mcp-test");
const names = readdirSync(folder)
  .filter((f) => (kind === "codegen" ? f.endsWith("-check.ts") : f.endsWith(".ts")))
  .map((f) => f.slice(0, -3))
  .filter((n) => !EXCLUDED[kind][n] && (words.length === 0 || words.some((w) => n.includes(w))))
  .sort();

// Most checks read the codegen test project (tools/codegen-test/project, gitignored, so a fresh checkout or worktree has none):
// build it from spec.ts first. An existing one is left alone.
if (kind === "codegen" && !existsSync(join(folder, "project", "mcedge.json"))) {
  console.log("building tools/codegen-test/project from spec.ts");
  const made = spawnSync(process.execPath, [join(folder, "make.ts")], { cwd: REPO, stdio: "inherit" });
  if (made.status !== 0) process.exit(1);
}

interface Job { label: string; args: string[] }
// Most MCP tests build only with `--build`; menu-commands builds unless it gets `--no-gradle`.
const EXTRA_ARGS: Record<string, string[]> = { "menu-commands": ["--no-gradle"] };
const jobs: Job[] = names.map((n) => ({ label: n, args: [join(folder, `${n}.ts`), ...(kind === "mcp" ? EXTRA_ARGS[n] ?? [] : [])] }));
// The CI build step: the generator for every engine without running Gradle.
if (kind === "codegen" && words.length === 0 && existsSync(join(REPO, "examples", "hello"))) {
  jobs.push({ label: "build examples/hello --no-gradle", args: [join(REPO, "src", "cli.ts"), "build", join(REPO, "examples", "hello"), "--no-gradle"] });
}

interface Outcome { label: string; state: "pass" | "fail" | "skip" | "flaky"; ms: number; note: string }
function attempt(job: Job, limit: number): { ok: boolean; skip?: string; note: string; ms: number; timedOut: boolean; tail: string } {
  const started = Date.now();
  const result = spawnSync(process.execPath, job.args, { cwd: REPO, encoding: "utf8", timeout: limit, windowsHide: true, maxBuffer: 1 << 26 });
  const tail = `${result.stdout ?? ""}\n${result.stderr ?? ""}`.slice(-4000);
  const timedOut = result.error !== undefined && (result.error as NodeJS.ErrnoException).code === "ETIMEDOUT";
  const skip = result.status === 0 ? tail.match(/^SKIP (.*)$/m)?.[1] : undefined;
  const ok = result.status === 0 && !timedOut && skip === undefined;
  // Q465: "ok  gate failed: ..." is a passing step of a check; the reason is a line that starts with FAIL or names an Error, else the last line.
  const lines = tail.trim().split("\n");
  const line = lines.find((l) => /^(FAIL|Error|AssertionError|\S*Error:)/.test(l.trim())) ?? lines.filter((l) => !/^ok\b/.test(l.trim())).at(-1) ?? "";
  return { ok, skip, timedOut, ms: Date.now() - started, tail, note: timedOut ? `timed out after ${limit / 1000} s` : (line || `exit ${result.status}`).slice(0, 160) };
}

const outcomes: Outcome[] = [];
for (const job of jobs) {
  if (existsSync("C:/BrainOS/.ingame") && kind === "mcp") {
    console.error("C:/BrainOS/.ingame exists (the user is in a game): the MCP checks start servers, not running them.");
    process.exit(2);
  }
  const limit = SLOW.has(job.label) ? TIMEOUT_MS * 6 : TIMEOUT_MS;
  let run = attempt(job, limit);
  let state: Outcome["state"] = run.skip !== undefined ? "skip" : run.ok ? "pass" : "fail";
  let note = run.skip ?? (run.ok ? "" : run.note);
  let ms = run.ms;
  if (state === "fail" && !run.timedOut) {
    run = attempt(job, limit);
    ms += run.ms;
    if (run.ok) { state = "flaky"; note = `failed once: ${note}`; }
  }
  outcomes.push({ label: job.label, state, ms, note });
  // The end of a failed run, so a failure can be read without running the check again (Q465).
  if (state === "fail") console.log(run.tail.trim().split("\n").slice(-12).map((l) => `    | ${l.slice(0, 240)}`).join("\n"));
  console.log(`${state === "fail" ? "FAIL" : state === "skip" ? "SKIP" : state === "flaky" ? "FLAKY" : "PASS"}  ${job.label}  ${(ms / 1000).toFixed(1)} s${note ? `  ${note}` : ""}`);
}

const of = (state: Outcome["state"]) => outcomes.filter((o) => o.state === state);
console.log(["", `${kind} checks: ${of("pass").length} passed, ${of("flaky").length} flaky, ${of("fail").length} failed, ${of("skip").length} skipped`,
  ...of("flaky").map((o) => `  FLAKY ${o.label} ${o.note}`), ...of("fail").map((o) => `  FAIL ${o.label} ${o.note}`), ...of("skip").map((o) => `  SKIP ${o.label} ${o.note}`)].join("\n"));
process.exitCode = of("fail").length ? 1 : 0;
