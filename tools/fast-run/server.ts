/**
 * Loaded into the MCP server the tests start (node --import, tools/mcp-test/client.ts): its dedicated servers compile and
 * start without Gradle (launch.ts, Q528). Everything else, such as builds, clients and runs with options, still goes to Gradle.
 */
import { spawnSync, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { createInterface } from "node:readline";
import { setTestRunner } from "../../src/build/gradle.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { probeDir } from "../../src/build/scenario.ts";
import { compileProject, launchOf, projectHash, startServer } from "./launch.ts";

/**
 * Results of scenarios for `runtime-matrix.ts --changed`: MCEDGE_TEST_RECORD is where a run leaves its result, MCEDGE_TEST_REPLAY
 * where the results of checks that passed lie. A scenario whose generated project, steps and check file (MCEDGE_TEST_CHECK) are the
 * same as then gets that result again without a server; the check itself still judges it.
 */
const { MCEDGE_TEST_RECORD: record, MCEDGE_TEST_REPLAY: replay, MCEDGE_TEST_CHECK: check } = process.env;
function scenarioKey(projectDir: string): string | undefined {
  const scenario = join(probeDir(projectDir), "scenario.json");
  if (!record || !check || !existsSync(scenario)) return undefined;
  return createHash("sha1").update(`${basename(projectDir)} ${projectHash(projectDir, [scenario, check])}`).digest("hex");
}

setTestRunner((setup, task, logFile, onLine) => {
  // A project is generated into out/<engine>.
  const engine = listEngines().find((e) => e.id === basename(setup.projectDir));
  if (!engine || String(task) !== "runServer") return undefined;
  const log = createWriteStream(logFile);
  const emit = (line: string) => { log.write(`${line}\n`); onLine(line); };
  let child: ChildProcess | undefined;
  let stopped = false;
  const key = scenarioKey(setup.projectDir);
  const result = join(probeDir(setup.projectDir), "result.json");
  let stopReplay = () => {};
  const done = (async () => {
    try {
      const known = key && replay ? join(replay, `${key}.json`) : "";
      if (known && existsSync(known)) {
        const saved = JSON.parse(readFileSync(known, "utf8")) as { result: string; log: string };
        const stopping = new Promise<void>((resolve) => { stopReplay = resolve; });
        emit("[fast-run] nothing of this run changed since it passed: its result is used again");
        for (const line of saved.log.split("\n")) emit(line);
        writeFileSync(result, saved.result);
        await stopping;
        return 0;
      }
      const launch = await launchOf(engine, setup.projectDir, emit);
      const compiled = await compileProject(launch, setup.projectDir, emit);
      if (compiled !== 0 || stopped) return compiled || 1;
      emit(`[fast-run] starting the server of ${engine.id}`);
      const server = child = startServer(launch, setup.projectDir);
      for (const stream of [server.stdout!, server.stderr!]) createInterface({ input: stream }).on("line", emit);
      const lines: string[] = [];
      if (key) for (const stream of [server.stdout!, server.stderr!]) createInterface({ input: stream }).on("line", (line) => lines.push(line));
      const code = await new Promise<number>((resolve) => {
        server.on("error", (error) => (emit(String(error)), resolve(-1)));
        // Gradle's last line, which tests wait for.
        server.on("close", (code) => (emit(`BUILD ${code === 0 ? "SUCCESSFUL" : "FAILED"}`), resolve(code ?? -1)));
      });
      if (key && existsSync(result)) {
        mkdirSync(record!, { recursive: true });
        writeFileSync(join(record!, `${key}.json`), JSON.stringify({ result: readFileSync(result, "utf8"), log: lines.join("\n") }));
      }
      return code;
    } catch (error) {
      emit(`[fast-run] ${error instanceof Error ? error.message : error}`);
      return -1;
    } finally {
      log.end();
    }
  })();
  // An MCP server that ends must not leave its game server behind.
  const end = () => { if (child?.pid && child.exitCode === null) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }); };
  process.once("exit", end);
  void done.then(() => process.off("exit", end));
  return { done, get pid() { return child?.pid; }, stop() { stopped = true; stopReplay(); end(); } };
});

// The test is done: end at once. A timer of the last run otherwise keeps the server alive until the client kills it, 2 s later.
process.stdin.once("close", () => process.exit());
process.stdin.once("end", () => process.exit());
