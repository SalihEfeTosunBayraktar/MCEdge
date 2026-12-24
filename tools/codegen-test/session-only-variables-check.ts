// Q490: a project whose global variables are all global_session scope compiles. The Variables class then has nothing to
// sync to the client (no syncTick, receive or flush), so nothing may register, call or declare a packet for them; a GUI
// is included because opening one flushes variables. A world variable added to the same project brings the sync back.
// Generated on every engine, no Gradle. `--build [engine...]` also runs the Gradle build of the session-only project.
// usage: node tools/codegen-test/session-only-variables-check.ts [--build neoforge-26.3 forge-1.16.5]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const buildAt = process.argv.indexOf("--build");
const wanted = buildAt < 0 ? [] : process.argv.slice(buildAt + 1);

const dir = makeTempDir("mcedge-q490-");
const pkg = "dev.mcedge.sessionvars";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "sessionvars", name: "Session Vars", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q490", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/box.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
write("gui", "box_gui", { title: "Box", type: 1, width: 176, height: 166, components: [{ kind: "slot", x: 8, y: 20, id: 0 }] });
write("block", "box", { texture: "textures/box.png", name: "Box", hasInventory: true, inventorySize: 1, guiBoundTo: "box_gui", openGUIOnRightClick: true });
write("procedure", "count", { title: "count", globalTrigger: "player_right_click_block", returnType: "none", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [
  { block: "start" },
  { block: "global_number_change", fields: { var: "clicks" }, inputs: { amount: 1 } },
  { block: "global_logic_set", fields: { var: "clicked" }, inputs: { value: true } },
] }] } });
const SESSION = [
  { name: "clicks", type: "number", scope: "global_session", initial: "0" },
  { name: "clicked", type: "logic", scope: "global_session", initial: "false" },
];
const variables = (list: unknown[]) => writeFileSync(join(dir, "variables.json"), JSON.stringify({ variables: list }));

const javaDir = `src/main/java/${pkg.replaceAll(".", "/")}`;
const generate = (engine: string) => {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", engine, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${engine}: generate failed\n${out.stdout}${out.stderr}`);
  const root = join(dir, "out", engine, javaDir);
  return readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".java")).map((f) => readFileSync(join(root, f), "utf8")).join("\n");
};
const SYNC = /VariablesSync|Variables(\.|::)(syncTick|flush|receive)/;

for (const e of listEngines()) {
  variables([...SESSION, { name: "shared", type: "number", scope: "global_world", initial: "0" }]);
  const synced = generate(e.id);
  assert.ok(/Variables(\.|::)syncTick/.test(synced) && /VariablesSync/.test(synced) && /Variables\.flush\(player\)/.test(synced), `${e.id}: a world variable is synced and flushed`);
  variables(SESSION);
  const session = generate(e.id);
  assert.ok(session.includes("get_clicks()"), `${e.id}: the session accessors are generated`);
  assert.ok(!SYNC.test(session), `${e.id}: session-only variables reference no sync (${session.match(SYNC)?.[0]})`);
  console.log(`${e.id}: generated code OK`);
}

if (buildAt >= 0) {
  variables(SESSION);
  const failed: string[] = [];
  for (const e of listEngines().filter((x) => !wanted.length || wanted.includes(x.id))) {
    // One build at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle");
    const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id], { cwd: ROOT, encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
    console.log(`${e.id}: build exit ${out.status}`);
    if (out.status !== 0) {
      const log = join(dir, "out", e.id, "build/mcedge-build.log");
      const text = existsSync(log) ? readFileSync(log, "utf8") : out.stdout + out.stderr;
      console.log(text.split(/\r?\n/).filter((l) => /error:|symbol:|\.java:\d+|BUILD|What went wrong/.test(l)).slice(0, 12).join("\n"));
    }
    if (out.status !== 0) failed.push(e.id);
  }
  assert.deepEqual(failed, [], "Gradle build failed");
}
console.log("session-only-variables-check ok");
