// Q371: a living entity with a bound GUI has a working inventory: Shift+right-click (plain right-click too unless it is
// ridable) opens it, it is saved, dropped once on death, keeps the mob from despawning, and its menu follows the mob.
// Generated code on every engine (no Gradle), with a GUI the inventory is too small for reported.
// `--run [engine...]` also runs a scenario on a headless dedicated server per engine (heavy: Gradle + server). Fabric's
// fake player opens no menus, so there the items go in and out through entity data only.
// usage: node tools/codegen-test/mob-inventory-check.ts [--run neoforge-26.3 fabric-1.21.5]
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

const MOD = "mobinv";
const dir = makeTempDir("mcedge-q371-");
const pkg = "dev.mcedge.mobinv";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Mob Inv", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q371", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/mob.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
const slots = (n: number) => Array.from({ length: n }, (_, id) => ({ kind: "slot", x: 8 + 18 * (id % 9), y: 20 + 18 * Math.floor(id / 9), id }));
write("procedure", "log_pos", { title: "Log pos", returnType: "none", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [
  { block: "start" },
  { block: "log", inputs: { text: { block: "text_join", inputs: { a: "[q371] x ", b: { block: "text_from_number", inputs: { value: { block: "dep_number", fields: { dep: "x" } } } } } } } },
] }] } });
write("gui", "fuel", { title: "Fuel", type: 1, width: 176, height: 166, onTick: "log_pos", components: slots(5) });
write("gui", "far", { title: "Far", type: 1, width: 176, height: 166, anyDistance: true, components: slots(5) });
write("gui", "big", { title: "Big", type: 1, width: 176, height: 166, components: slots(18) });
const mob = { mobModelTexture: "textures/mob.png", spawnThisMob: false, inventorySize: 5, inventoryStackSize: 64 };
write("living_entity", "plane", { ...mob, mobName: "Plane", ridable: true, guiBoundTo: "fuel" });
write("living_entity", "cart", { ...mob, mobName: "Cart", guiBoundTo: "far" });
write("living_entity", "small", { ...mob, mobName: "Small", guiBoundTo: "big" });

const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const read = (path: string) => readFileSync(join(dir, "out", e.id, base, path), "utf8");
  const plane = read("entity/PlaneLivingEntity.java");
  for (const [what, pattern] of [
    ["sneaking opens the GUI, else it is ridden", /isSecondaryUseActive\(\)\) \{\s*if \(player instanceof [\w.]+\) [\w.]+\.openFuel\([^\n]*this\.inventory\);[\s\S]*?startRiding\(this\)/],
    ["the items are saved", /InventoryCustom[\s\S]*InventoryCustom/],
    ["loading replaces the items", /clearContent\(\);\s*[^\n]*InventoryCustom/],
    ["dropped items leave the inventory", /dropEquipment[\s\S]*?spawnAtLocation[\s\S]*?this\.inventory\.clearContent\(\);\s*\}/],
    ["a mob with items stays", /removeWhenFarAway\(double distance\) \{\s*return super\.removeWhenFarAway\(distance\) && this\.inventory/],
    ["the menu needs the mob in the player's level", /this\.mob\.isAlive\(\) && player\.level(\(\))? == this\.mob\.level/],
  ] as const) assert.match(plane, pattern, `${e.id}: ${what}`);
  const fuel = read("world/inventory/FuelMenu.java");
  assert.match(fuel, /public int x, y, z;/, `${e.id}: the menu position can change`);
  assert.match(fuel, /EntityContainer\) this\.container\)\.owner\(\)\.blockPosition\(\);\s*this\.x = at\.getX\(\);/, `${e.id}: the menu follows the mob`);
  assert.match(read("world/inventory/FarMenu.java"), /stillValid[\s\S]{0,120}return !\(this\.container instanceof [\w.]+\) \|\|/, `${e.id}: any distance still needs the mob`);
  assert.match(`${out.stdout}${out.stderr}`, /GUI "big" has slots up to 17/, `${e.id}: the too small inventory is reported`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const fabric = engine.startsWith("fabric");
    const legacy = engine === "forge-1.16.5";
    const type = `${MOD}:plane`;
    const sel = `@e[type=${type},limit=1]`;
    const cart = `@e[type=${MOD}:cart,limit=1]`;
    const count = legacy ? "Count" : "count";
    const diamonds = (n: number) => `{Slot:2b,id:"minecraft:diamond",${count}:${n}${legacy ? "b" : ""}}`;
    const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
    const menu = (label: string, expect: unknown) => ({ label, op: "read", what: "menu", expect });
    const wait = (ticks: number) => ({ op: "wait", ticks });
    const stored = (n: number, label: string) => command(label, `data get entity ${sel} InventoryCustom.Items[0].${count}`, n);
    const click = (label: string, entity: string, z: number, sneak: boolean) => ({ label, op: "useEntity", target: { type: `${MOD}:${entity}`, pos: [0.5, 100, z], radius: 3 }, sneak });
    const open = fabric
      ? [command("put 7 diamonds in slot 2", `data merge entity ${sel} {InventoryCustom:{Items:[${diamonds(7)}]}}`)]
      : [
        click("sneak right-click the ridable mob", "plane", 0.5, true),
        menu("it opens the GUI", { contains: "FuelMenu" }),
        { label: "put 7 diamonds in slot 2", op: "setSlot", slot: 2, item: "minecraft:diamond", count: 7 },
        wait(2),
        command("the mob moves within reach", `tp ${sel} 4.5 100 0.5`),
        wait(5),
        menu("the GUI stays open", { contains: "FuelMenu" }),
        command("the mob moves out of reach", `tp ${sel} 30.5 100 0.5`),
        wait(5),
        menu("the GUI closed", { not: { contains: "FuelMenu" } }),
        click("plain right-click a mob that is not ridable", "cart", 4.5, false),
        menu("it opens its GUI", { contains: "FarMenu" }),
        command("it moves far away", `tp ${cart} 30.5 100 4.5`),
        wait(5),
        menu("any distance: the GUI stays open", { contains: "FarMenu" }),
        command("it dies", `kill ${cart}`),
        wait(5),
        menu("its GUI closed", { not: { contains: "FarMenu" } }),
      ];
    const steps = [
      { op: "command", command: "forceload add 0 0 40 15" },
      { op: "wait", ticks: 20 },
      { op: "player", name: "Dev", pos: [0.5, 100, -1.5], ticking: !fabric },
      command("floor", "fill 0 99 -3 40 99 8 minecraft:stone"),
      // A new world has hills here: a mob summoned inside one suffocates. The corner keeps the fill from failing in open air.
      { op: "setblock", label: "corner", pos: [40, 110, 8], block: "minecraft:stone" },
      command("air", "fill 0 100 -3 40 110 8 minecraft:air"),
      command("summon the ridable mob", `summon ${type} 0.5 100 0.5 {NoAI:1b,NoGravity:1b}`),
      command("summon the other mob", `summon ${MOD}:cart 0.5 100 4.5 {NoAI:1b,NoGravity:1b}`),
      wait(100),
      ...open,
      stored(7, "the items are in the saved data"),
      command("the mob loads its own data", `data merge entity ${sel} {CustomNameVisible:0b}`),
      stored(7, "the items are still there"),
      command("loading an empty list", `data merge entity ${sel} {InventoryCustom:{Items:[]}}`),
      command("empties the inventory", `execute unless data entity ${sel} InventoryCustom.Items[0]`, 1),
      command("put 9 diamonds back", `data merge entity ${sel} {InventoryCustom:{Items:[${diamonds(9)}]}}`),
      stored(9, "9 are stored"),
      command("the mob dies", `kill ${sel}`),
      wait(2),
      command("one diamond stack dropped", `execute if entity @e[type=minecraft:item,nbt={Item:{id:"minecraft:diamond",${count}:9${legacy ? "b" : ""}}}]`, 1),
    ];
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q371 mob inventory", steps }, timeoutSeconds: 900 });
    await mcp.close();
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    assert.ok(result.ok && result.failed === 0, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`mob-inventory-check OK (${dir})`);
