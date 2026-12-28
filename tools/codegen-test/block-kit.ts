// A small project made of procedures for the block checks (Q513, Q514, Q515): elements and variables on disk, block
// shorthands, generated code per engine and one scenario per engine on a headless dedicated server (no game client).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");

export type Node = { block: string; fields?: Record<string, unknown>; inputs?: Record<string, unknown> };
export const b = (block: string, inputs: Record<string, unknown> = {}, fields: Record<string, unknown> = {}): Node => ({ block, fields, inputs });
export const dep = (name = "entity") => b("dep_entity", {}, { dep: name });
export const depNumber = (name = "amount") => b("dep_number", {}, { dep: name });
export const get = (name: string) => b("global_number_get", {}, { var: name });
export const set = (name: string, value: unknown) => b("global_number_set", { value }, { var: name });
export const add = (name: string, amount: unknown = 1) => b("global_number_change", { amount }, { var: name });
export const local = (name: string) => b("local_entity_get", {}, { var: name });
export const setLocal = (name: string, value: unknown) => b("local_entity_set", { value }, { var: name });
export const when = (cond: unknown, then: unknown[]) => b("if", { cond, then });
export const math = (op: string, a: unknown, z: unknown) => b("math_arithmetic", { a, b: z }, { op });
export const spawn = (type: string, x: number, z: number, y = 100) => b("world_spawn_entity_get", { x, y, z, yaw: 0 }, { type });

export function blockProject(mod: string, vars: (string | { name: string; type: string; scope: string; initial?: string })[]) {
  const dir = makeTempDir(`mcedge-${mod}-`);
  const pkg = `dev.mcedge.${mod}`;
  writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: mod, name: mod, version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
  writeFileSync(join(dir, "variables.json"), JSON.stringify({ variables: vars.map((v) => (typeof v === "string" ? { name: v, type: "number", scope: "global_map", initial: "0" } : { initial: "", ...v })) }));
  const write = (typeId: string, id: string, values: Record<string, unknown>) => {
    const type = typeRegistry().byId.get(typeId)!;
    mkdirSync(join(dir, "elements", type.folder), { recursive: true });
    writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
  };
  mkdirSync(join(dir, "textures"), { recursive: true });
  copyFileSync(join(ROOT, "tools/codegen-test/project/textures/ruby.png"), join(dir, "textures/mob.png"));
  /** A procedure; its entity locals are found in its blocks. */
  const procedure = (id: string, blocks: unknown[], values: Record<string, unknown> = {}) => {
    const names = [...new Set([...JSON.stringify(blocks).matchAll(/"block":"(?:local_entity_set|for_each_entity|for_each_player)","fields":\{"var":"(\w+)"/g)].map((m) => m[1]))];
    write("procedure", id, { title: id, returnType: "none", program: { format: 1, variables: names.map((name) => ({ name, type: "entity" })), stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] }, ...values });
  };
  const generate = (engine: string) => {
    const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", engine, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
    assert.equal(out.status, 0, `${engine}: generate failed\n${out.stdout}${out.stderr}`);
    const text = `${out.stdout}${out.stderr}`;
    const java = (path: string) => readFileSync(join(dir, "out", engine, "src/main/java", pkg.replaceAll(".", "/"), `${path}.java`), "utf8");
    return { text, java };
  };
  /** Runs a scenario on each engine; prints every labelled step and throws at the end when one engine failed. `again` runs in the same world after a restart. */
  const run = async (engines: string[], name: string, steps: (engine: string) => Record<string, unknown>[], again?: (engine: string) => Record<string, unknown>[]) => {
    const { connect } = await import("../mcp-test/client.ts");
    let failed = 0;
    for (const engine of engines) for (const [freshWorld, part] of [[true, steps], [false, again]] as const) {
      if (!part) continue;
      // One server at a time; game mode stops the run before Gradle starts.
      if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
      // The world keeps the rule, and setting it again is an error.
      const list = [...(freshWorld ? [{ op: "command", command: `gamerule ${engine.endsWith("26.3") ? "spawn_mobs" : "doMobSpawning"} false` }] : []), ...part(engine)];
      const mcp = await connect(dir);
      const result = await mcp.call<any>("run_scenario", { engine, scenario: { name, freshWorld, steps: list }, timeoutSeconds: 1200 });
      await mcp.close();
      const done: any[] = result.steps ?? [];
      const wrong = done.filter((s) => s.pass === false || s.error);
      for (const s of done) if (s.label) console.log(`  ${engine} ${s.label}: ${JSON.stringify(s.error ?? s.value)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
      if (!done.length || result.fatal) console.log(`  ${engine}: ${JSON.stringify(result).slice(0, 4000)}`);
      const ok = done.length === list.length && !result.fatal && !wrong.length;
      if (!ok) failed++;
      console.log(`${engine}: ${freshWorld ? "" : "after a restart: "}scenario ${ok ? "OK" : "FAILED"} (${done.filter((s) => s.pass).length} passed, ${wrong.length} wrong)`);
    }
    assert.equal(failed, 0, `${failed} scenario(s) failed`);
  };
  return { dir, write, procedure, generate, run };
}

/** `--run` alone runs every engine, `--run <engine>...` those. */
export function runEngines(): string[] {
  const at = process.argv.indexOf("--run");
  if (at < 0) return [];
  const named = process.argv.slice(at + 1);
  return named.length ? named : listEngines().map((e) => e.id);
}

/** A stone floor at y 99 around 8 8, loaded chunks and a player who can be hurt. */
export const arena = (player = "Tester"): Record<string, unknown>[] => [
  { op: "command", command: "forceload add 0 0" }, { op: "wait", ticks: 20 },
  { op: "command", command: "fill 0 99 0 15 99 15 minecraft:stone" },
  { op: "player", name: player, pos: [8.5, 100, 8.5], damageable: true, ticking: true },
];
export const call = (procedure: string, extra: Record<string, unknown> = {}) => ({ label: `call ${procedure}`, op: "call", procedure, ...extra });
export const read = (label: string, name: string, expect: unknown) => ({ label, op: "read", what: "var", name, expect });
export const wait = (ticks: number) => ({ op: "wait", ticks });
