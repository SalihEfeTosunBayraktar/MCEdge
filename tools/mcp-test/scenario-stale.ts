/**
 * Q400: a scenario run never runs output older than the project (heavy: Gradle + a server, one engine).
 *   node tools/mcp-test/scenario-stale.ts [engine]   default neoforge-1.21.5
 * run_scenario generates the project again and lets Gradle compile before every run, so a change made after a build is
 * in the next run (stale -> rebuilt) and an unchanged project is not compiled again (fresh -> no rebuild). The change is the
 * stack size of an item: 40 of them take one slot at 64 and three at 16, which `data get entity` counts.
 */
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exampleProject } from "../ui-test/cdp.ts";
import { assert, connect } from "./client.ts";
import { makeTempDir } from "../test-temp.ts";

// This check is about runs through Gradle, the way the app starts them (Q528).
process.env.MCEDGE_TEST_FAST = "0";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting a server");
const engine = process.argv[2] ?? "neoforge-1.21.5";
const dir = join(makeTempDir("mcedge-stale-"), "hello");
cpSync(exampleProject(), dir, { recursive: true });
const mcp = await connect(dir);

const scenario = { name: "ruby stacks", steps: [
  { op: "player", name: "Ali", pos: [0.5, 101, 0.5] },
  { op: "give", item: "hellomcedge:ruby", count: 40 },
  { op: "command", command: "data get entity Ali Inventory" },
] };
const setStackSize = (size: number) => {
  const file = join(dir, "elements/items/ruby.json");
  writeFileSync(file, readFileSync(file, "utf8").replace(/"stackSize": \d+/, `"stackSize": ${size}`));
};
/** Slots the 40 rubies took, and whether Gradle compiled the mod's Java in this run (read from the run's log). */
async function run() {
  const result = await mcp.call<any>("run_scenario", { engine, scenario });
  const log = readFileSync(result.log, "utf8");
  const compile = /Task :compileJava(?: (\S+))?/.exec(log);
  assert(compile, "the run's log names the compileJava task");
  return { slots: result.steps.at(-1).value as number, compiled: compile[1] !== "UP-TO-DATE" };
}

assert((await mcp.call<string>("build", { engine })).includes('"ok": true'), "the project is built once");
const first = await run();
assert(first.slots === 1 && first.compiled, `a run after a build is generated and compiled again (${JSON.stringify(first)})`);
setStackSize(16);
const stale = await run();
assert(stale.slots === 3 && stale.compiled, `a change after the last run is in the next run, which compiled (${JSON.stringify(stale)})`);
const fresh = await run();
assert(fresh.slots === 3 && !fresh.compiled, `an unchanged project is not compiled again (${JSON.stringify(fresh)})`);
await mcp.close();
console.log("PASS scenario-stale");
