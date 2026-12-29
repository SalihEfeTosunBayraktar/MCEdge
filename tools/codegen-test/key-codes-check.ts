// Q529: the default keys of generated key bindings and radial menus, for every key the editor lists, on all engines (no
// Gradle). 26.3 numbers must be the game's own (SDL scancodes, mouse buttons from 1), read with javap from the 26.3 jar;
// the older engines keep their GLFW codes. Also the number keys and the left click of the radial menu screen.
// usage: node tools/codegen-test/key-codes-check.ts   (jar: MCEDGE_MC_JAR, else the one a neoforge-26.3 build of
// tools/codegen-test/project left behind)
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const jar = process.env.MCEDGE_MC_JAR ?? join(import.meta.dirname, "project/out/neoforge-26.3/build/moddev/artifacts/minecraft-patched-26.3.0.99-merged.jar");
const javap = join(process.env.MCEDGE_TOOLCHAINS ?? join(ROOT, ".toolchains"), "jdk-25.0.5+8/bin/javap");
const missing = [jar, process.platform === "win32" ? `${javap}.exe` : javap].find((file) => !existsSync(file));
if (missing) {
  console.log(`SKIP needs the 26.3 game jar (MCEDGE_MC_JAR) and JDK 25: no ${missing}`);
  process.exit(0);
}
const disassemble = (...args: string[]) => {
  const run = spawnSync(javap, ["-cp", jar, ...args], { encoding: "utf8", windowsHide: true, maxBuffer: 1 << 26 });
  assert.equal(run.status, 0, `javap failed: ${run.error ?? run.stderr}`);
  return run.stdout;
};

// The game's numbers: the InputConstants constants, and the names its key types register (some keys have no constant).
const constants = new Map([...disassemble("-constants", "com.mojang.blaze3d.platform.InputConstants").matchAll(/ int (\w+) = (-?\d+);/g)].map((m) => [m[1], Number(m[2])]));
const named = new Map([...disassemble("-c", "-p", "com.mojang.blaze3d.platform.InputConstants$Type").matchAll(/String key\.([\w.]+)\r?\n\s*\d+: (?:iconst_|[bs]ipush\s+)(\d+)/g)].map((m) => [m[1], Number(m[2])]));
const CONSTANT: Record<string, string> = {
  BACK: "KEY_BACKSPACE", ENTER: "KEY_RETURN", LWIN: "KEY_LGUI", RWIN: "KEY_RGUI", MOUSELEFT: "MOUSE_BUTTON_LEFT", MOUSERIGHT: "MOUSE_BUTTON_RIGHT", MOUSEMIDDLE: "MOUSE_BUTTON_MIDDLE",
};
const NAMED: Record<string, string> = { NONE: "keyboard.unknown", DECIMAL: "keyboard.keypad.period", DIVIDE: "keyboard.keypad.divide", SCROLL: "keyboard.scroll.lock" };
const gameCode = (key: string): number => {
  const code = key in NAMED ? named.get(NAMED[key]) : constants.get(CONSTANT[key] ?? `KEY_${key}`);
  assert.ok(code !== undefined, `the game has no number for ${key}`);
  return code;
};

// The GLFW codes of the older engines.
const GLFW: Record<string, number> = {
  NONE: -1, ADD: 334, APOSTROPHE: 39, BACK: 259, BACKSLASH: 92, DECIMAL: 330, DELETE: 261, DIVIDE: 331, DOWN: 264, END: 269,
  EQUALS: 61, ESCAPE: 256, HOME: 268, INSERT: 260, LCONTROL: 341, LEFT: 263, LSHIFT: 340, LWIN: 343, MOUSELEFT: 0, MOUSERIGHT: 1,
  MOUSEMIDDLE: 2, MINUS: 45, NUMLOCK: 282, NUMPADCOMMA: 330, NUMPADENTER: 335, NUMPADEQUALS: 336, PERIOD: 46, RCONTROL: 345,
  ENTER: 257, RIGHT: 262, RSHIFT: 344, RWIN: 347, SCROLL: 281, SLASH: 47, SPACE: 32, TAB: 258, UP: 265,
};
const glfwCode = (key: string): number => GLFW[key] ?? (key.length === 1 ? key.charCodeAt(0) : key.startsWith("F") ? 289 + Number(key.slice(1)) : 320 + Number(key.slice(6)));

/** The keys the editor offers for a field of an element type. */
const listed = (typeId: string, field: string): string[] => {
  let values: string[] | undefined;
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const o = node as { key?: string; id?: string; name?: string; options?: { value: string }[] };
    if (o.options?.some((x) => x.value === "NUMPADENTER") && [o.key, o.id, o.name].includes(field)) values = o.options.map((x) => x.value);
    Object.values(node).forEach(walk);
  };
  walk(JSON.parse(readFileSync(join(ROOT, `element-types/${typeId}/type.json`), "utf8")));
  assert.ok(values && values.length > 90, `no key list for ${typeId}.${field}`);
  return values;
};
const keys = listed("key_binding", "triggerKey");
assert.deepEqual(listed("radial_menu", "openKey"), keys, "both key lists are the same");

const dir = makeTempDir("mcedge-q529-");
const pkg = "dev.mcedge.keyq";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "keyq", name: "Key Q", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q529", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
for (const key of keys) {
  write("key_binding", `k_${key.toLowerCase()}`, { triggerKey: key, keyBindingName: key });
  write("radial_menu", `r_${key.toLowerCase()}`, { openKey: key, keyName: key });
}

const failures: string[] = [];
for (const e of listEngines()) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const v26 = e.id.endsWith("26.3");
  const expected = v26 ? gameCode : glfwCode;
  // Fabric keeps the client classes in their own source set.
  const files = readdirSync(join(dir, "out", e.id, "src"), { recursive: true, encoding: "utf8" });
  const read = (name: string) => {
    const file = files.find((f) => f.endsWith(name));
    assert.ok(file, `${e.id}: no ${name}`);
    return readFileSync(join(dir, "out", e.id, "src", file), "utf8");
  };
  const before = failures.length;
  const numbers = (code: string, pattern: RegExp) => new Map([...code.matchAll(pattern)].map((m) => [m[1], { type: m[2], code: Number(m[3]) }]));
  const bindings = numbers(read("KeyqModKeyMappings.java"), /"key\.keyq\.k_(\w+)", [\w.]+\.Type\.(\w+), (-?\d+),/g);
  const radials = numbers(read("RadialMenusClient.java"), /"key\.keyq\.radial\.r_(\w+)", [\w.]+\.Type\.(\w+), (-?\d+),/g);
  for (const key of keys) {
    const id = key.toLowerCase();
    const binding = bindings.get(id);
    if (binding?.code !== expected(key)) failures.push(`${e.id}: key binding ${key} is ${binding?.code}, expected ${expected(key)}`);
    const type = key.startsWith("MOUSE") ? "MOUSE" : v26 ? "KEYBOARD" : "KEYSYM";
    if (binding?.type !== type) failures.push(`${e.id}: key binding ${key} has type ${binding?.type}, expected ${type}`);
    // A radial menu without a key has no key mapping at all.
    const radial = radials.get(id)?.code;
    if (radial !== (key === "NONE" ? undefined : expected(key))) failures.push(`${e.id}: radial menu ${key} is ${radial}`);
  }
  const screen = read("RadialMenuScreen.java");
  const first = v26 ? gameCode("1") : glfwCode("1");
  const left = v26 ? gameCode("MOUSELEFT") : glfwCode("MOUSELEFT");
  if (!screen.includes(`int index = key - ${first};`)) failures.push(`${e.id}: the radial menu's tab keys do not start at ${first}`);
  if (!screen.includes(`if (button != ${left}) return false;`)) failures.push(`${e.id}: the radial menu's left click is not button ${left}`);
  console.log(`${e.id}: ${keys.length} keys, ${failures.length - before} wrong`);
}
if (failures.length) console.log(`${failures.slice(0, 25).join("\n")}\nFAIL (${failures.length})`);
else console.log("PASS");
process.exit(failures.length ? 1 : 0);
