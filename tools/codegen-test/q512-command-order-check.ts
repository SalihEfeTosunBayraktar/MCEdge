// Q512: a command a "run command" block runs has taken effect when the next block runs, also when the procedure itself was
// started by a command, a function or /execute (the game queues such a command until the running one has finished).
// Generated code on every engine (no Gradle). `--run [engine...]` also builds the mod (Gradle) and runs a scenario per
// engine on a headless dedicated server (no game client): order for plain commands, functions, redirects and return, a
// failing command, and commands that start themselves again (ends, server alive).
// usage: node tools/codegen-test/q512-command-order-check.ts [--run neoforge-26.3 fabric-1.21.5 ...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "cmdorder";
const pkg = `dev.mcedge.${MOD}`;
const dir = makeTempDir("mcedge-q512-");
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Cmd Order", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q512", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const GLOBALS = ["plain", "as_entity", "fn", "redirect", "after_error", "again_runs", "again_ends", "once_runs", "twice_runs", "fn_runs"];
writeFileSync(join(dir, "variables.json"), JSON.stringify({ variables: GLOBALS.map((name) => ({ name, type: "number", scope: "global_map", initial: "0" })) }));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
const command = (name: string, blocks: unknown[]) =>
  write("command", name, { commandName: name, permissionLevel: "No requirement", argsxml: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });

const global = (name: string) => ({ block: "global_number_get", fields: { var: name } });
const add = (name: string) => ({ block: "global_number_set", fields: { var: name }, inputs: { value: { block: "math_arithmetic", fields: { op: "ADD" }, inputs: { a: global(name), b: 1 } } } });
const run = (text: string) => ({ block: "command_run", inputs: { x: 0, y: 100, z: 0, command: text } });
/** Counts `name` up when the block is there at this moment of the procedure. */
const seen = (name: string, x: number, block: string) => ({ block: "if", inputs: { cond: { block: "block_at_is", fields: { block }, inputs: { x, y: 100, z: 0 } }, then: [add(name)] } });

command("plain", [run("setblock 1 100 0 minecraft:stone"), seen("plain", 1, "minecraft:stone"), run("setblock 1 100 0 minecraft:dirt"), seen("plain", 1, "minecraft:dirt")]);
command("asentity", [{ block: "entity_run_command", inputs: { entity: { block: "dep_entity", fields: { dep: "entity" } }, command: "setblock 2 100 0 minecraft:stone" } }, seen("as_entity", 2, "minecraft:stone")]);
write("function", "place", { name: "place", code: "setblock 3 100 0 minecraft:stone\nsetblock 4 100 0 minecraft:stone" });
command("runsfn", [run(`function ${MOD}:place`), seen("fn", 3, "minecraft:stone"), seen("fn", 4, "minecraft:stone")]);
command("redirect", [run("execute if block 0 98 0 minecraft:stone run setblock 5 100 0 minecraft:stone"), seen("redirect", 5, "minecraft:stone")]);
command("failing", [run("setblock 6 100 0 minecraft:no_such_block"), run("no_such_command"), add("after_error")]);
// Functions that start them, one after the other.
write("function", "start_plain", { name: "start_plain", code: "plain\nsetblock 1 100 0 minecraft:air" });
write("function", "start_fn", { name: "start_fn", code: "runsfn" });
// 200 commands, each started by the one before it: all run, and each goes on after it.
command("again", [add("again_runs"), { block: "if", inputs: { cond: { block: "logic_compare", fields: { op: "LT" }, inputs: { a: global("again_runs"), b: 200 } }, then: [run("again")] } }, add("again_ends")]);
// Without an end: by itself, twice by itself, and through a function.
command("once", [add("once_runs"), run("once")]);
command("twice", [add("twice_runs"), run("twice"), run("twice")]);
command("fnloop", [add("fn_runs"), run(`function ${MOD}:loop`)]);
write("function", "loop", { name: "loop", code: "fnloop\nfnloop" });

for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const helpers = readFileSync(join(dir, "out", e.id, `src/main/java/${pkg.replaceAll(".", "/")}/procedures/ProcedureHelpers.java`), "utf8");
  for (const name of ["runCommand", "runCommandAs"]) assert.match(helpers, new RegExp(`static void ${name}\\([^}]*?\\n\\s*performCommand\\(`), `${e.id}: ${name} runs its command through performCommand`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  let failed = 0;
  for (const engine of runEngines) {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const cmd = (text: string, extra: Record<string, unknown> = {}) => ({ label: `/${text}`, op: "command", command: text, ...extra });
    const read = (label: string, name: string, expect: unknown) => ({ label, op: "read", what: "var", name, expect });
    const reset = (name: string) => ({ op: "set", name, value: 0 });
    const legacy = engine.includes("1.16.5");
    const steps = [
      cmd("forceload add 0 0"), { op: "wait", ticks: 20 },
      cmd("fill 0 98 0 15 98 0 minecraft:stone"), cmd("fill 0 100 0 15 100 0 minecraft:air"),
      { op: "player", name: "Tester", pos: [8.5, 99, 0.5] },
      cmd("plain", { player: "Tester" }), read("a player's command: each block sees the command before it", "plain", 2), reset("plain"),
      cmd("asentity", { player: "Tester" }), read("run as the entity", "as_entity", 1),
      cmd("redirect"), read("a command behind /execute if", "redirect", 1),
      cmd("runsfn"), read("a whole function", "fn", 2), reset("fn"),
      cmd("execute positioned 1 100 1 run plain"), read("started by /execute", "plain", 2), reset("plain"),
      cmd("fill 0 100 0 15 100 0 minecraft:air"),
      cmd(`function ${MOD}:start_plain`), read("started by a function", "plain", 2), reset("plain"),
      { label: "the function goes on after it", op: "read", what: "block", pos: [1, 100, 0], expect: "minecraft:air" },
      cmd("fill 0 100 0 15 100 0 minecraft:air"),
      cmd(`function ${MOD}:start_fn`), read("a function inside a function", "fn", 2),
      ...(legacy ? [] : [cmd("return run plain"), read("started by /return run", "plain", 2)]),
      cmd("failing"), read("a failing command does not stop the procedure", "after_error", 1),
      cmd("again"), read("200 commands deep: all run", "again_runs", 200), read("200 commands deep: all go on", "again_ends", 200),
      cmd("once"), read("a command that starts itself ends", "once_runs", { min: 1000, max: 200_000 }),
      cmd("twice"), read("one that starts itself twice ends", "twice_runs", { min: 1000, max: 3_000_000 }),
      cmd("fnloop"), read("one that starts itself through a function ends", "fn_runs", { min: 1000, max: 3_000_000 }),
      reset("plain"), cmd("fill 0 100 0 15 100 0 minecraft:air"), { op: "wait", ticks: 5 },
      cmd("plain"), read("the order holds after them", "plain", 2),
    ];
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q512 command order", freshWorld: true, steps }, timeoutSeconds: 1200 });
    await mcp.close();
    // `fill` with nothing to change is an error of the command, not of the check.
    const wrong = (result.steps ?? []).filter((s: any) => s.pass === false || (s.error && !/^\/fill/.test(s.label ?? "")));
    for (const s of result.steps ?? []) if (s.label) console.log(`  ${engine} ${s.label}: ${JSON.stringify(s.error ?? s.value)} (${s.ms} ms)${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    if (!result.steps?.length || result.fatal) console.log(`  ${engine}: ${JSON.stringify(result).slice(0, 2500)}`);
    const ok = result.steps?.length === steps.length && !result.fatal && !wrong.length;
    if (!ok) failed++;
    console.log(`${engine}: scenario ${ok ? "OK" : "FAILED"} (${(result.steps ?? []).filter((s: any) => s.pass).length} passed, ${wrong.length} wrong)`);
  }
  assert.equal(failed, 0, `${failed} engine(s) failed`);
}
console.log(`q512-command-order-check OK (${dir})`);
