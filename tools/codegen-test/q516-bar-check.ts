// Q516: the bar widget in a GUI, a HUD overlay and an overlay above entities: value and maximum from procedures or fixed,
// four directions, colour or cropped texture, track, smooth fill, server-side numbers synced by the menu when they change.
// The shared preview rules, the generated code on every engine and the fill's maths run in plain Java (no Gradle);
// `--compile [engine...]` also compiles the project with Gradle.
// usage: node tools/codegen-test/q516-bar-check.ts [--compile [neoforge-26.3 ...]]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { barFill } from "../../src/elements/barWidget.ts";
import { overheadBox } from "../../src/elements/overlayLayout.ts";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { readPngFile } from "../../src/generator/png.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const at = process.argv.indexOf("--compile");
const named = at < 0 ? [] : process.argv.slice(at + 1);
const compiled = at < 0 ? [] : named.length ? named : listEngines().map((e) => e.id);

// The preview's rule.
assert.deepEqual(barFill({ value: 25 }, 80, 8), { x: 0, y: 0, width: 20, height: 8 });
assert.deepEqual(barFill({ value: 5, maximum: 20, direction: "left" }, 80, 8), { x: 60, y: 0, width: 20, height: 8 });
assert.deepEqual(barFill({ value: 5, maximum: 20, direction: "up" }, 8, 40), { x: 0, y: 30, width: 8, height: 10 });
assert.deepEqual(barFill({ value: 500, direction: "down" }, 8, 40), { x: 0, y: 0, width: 8, height: 40 });
assert.deepEqual(barFill({ value: 5, maximum: 0 }, 80, 8), { x: 0, y: 0, width: 0, height: 8 });
assert.deepEqual(overheadBox({ components: [{ kind: "bar", x: 10, y: 20 }, { kind: "label", x: 0, y: 0 }] }), { x: 10, y: 20, width: 80, height: 8 });

const dir = makeTempDir("mcedge-q516-");
const pkg = "dev.mcedge.barq";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "barq", name: "Barq", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q516", license: "MIT", website: "", credits: "", logo: "", dependencies: [] }, engines: listEngines().map((e) => e.id) }));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
copyFileSync(join(ROOT, "examples/hello/textures/ruby_block.png"), join(dir, "textures/still.png"));
for (const f of ["toggle_on.png", "toggle_on.png.mcmeta"]) copyFileSync(join(ROOT, "tools/codegen-test/project/textures", f), join(dir, "textures", f));
const number = (id: string, value: unknown, before: unknown[] = []) => write("procedure", id, { title: id, returnType: "number", globalTrigger: "no_ext_trigger",
  program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...before, { block: "return_number", inputs: { value } }] }] } });
const entity = { block: "dep_entity", fields: { dep: "entity" } };
number("health", { block: "entity_health", inputs: { entity } });
number("max_health", { block: "entity_max_health", inputs: { entity } });
number("stored", 40, [{ block: "run_on_server", inputs: { do: [] } }]);
write("procedure", "seen", { title: "seen", returnType: "logic", globalTrigger: "no_ext_trigger", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, { block: "return_logic", inputs: { value: { block: "logic_boolean", fields: { value: true } } } }] }] } });
const bars = [
  { kind: "bar", name: "hp", x: 10, y: 10, width: 100, height: 6, valueProcedure: "health", maxProcedure: "max_health", smooth: true, color: "#c02020", background: "#102030", backgroundOpacity: 60 },
  { kind: "bar", x: 10, y: 20, width: 40, height: 40, value: 30, maximum: 60, direction: "up", image: "textures/still.png", condition: "seen" },
  { kind: "bar", x: 60, y: 20, width: 32, height: 32, value: 0.5, maximum: 1, direction: "left", image: "textures/toggle_on.png", z: 3 },
  { kind: "bar", x: 100, y: 20, width: 8, height: 40, value: 5, direction: "down" },
];
write("gui", "panel", { type: 0, width: 176, height: 100, components: [...bars, { kind: "bar", x: 10, y: 70, width: 100, height: 6, valueProcedure: "stored", maxProcedure: "stored", smooth: true }] });
write("overlay", "hud", { components: bars });
write("overlay", "late", { components: [{ kind: "bar", x: 0, y: 0, valueProcedure: "stored", value: 12 }] });
write("overlay", "above", { overlayTarget: "AboveEntity", worldTarget: "Living", worldShowSelf: true, components: bars });

const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
let part = "";
for (const e of listEngines()) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  const text = `${out.stdout}${out.stderr}`;
  assert.equal(out.status, 0, `${e.id}: generate failed\n${text}`);
  const root = join(dir, "out", e.id);
  const read = (path: string) => readFileSync(join(root, base, path), "utf8");
  const [screen, menu, hud, world] = ["client/gui/PanelScreen.java", "world/inventory/PanelMenu.java", "client/BarqModOverlays.java", "client/BarqModWorldOverlays.java"].map(read);
  const calls = /Math\.round\(100 \* barPart\([\w.]*HealthProcedure\.execute\(([\w.]+)\), [\w.]*MaxHealthProcedure\.execute\(\1\), (?:this\.)?(\w+)\)\)/;
  assert.match(screen, calls, `${e.id}: GUI bar reads its procedures on the client`);
  assert.match(hud, calls, `${e.id}: HUD bar`);
  assert.match(screen, /private final double\[\] widget0Bar = new double\[\] \{-1\.0D, 0\.0D\};/, `${e.id}: a smooth bar's state`);
  assert.match(hud, /private static final double\[\] hud0Bar = /, `${e.id}: a smooth overlay bar's state`);
  assert.match(screen, /0x99102030\);/, `${e.id}: the track`);
  assert.match(screen, /0xFFC02020\);/, `${e.id}: the fill colour`);
  assert.match(screen, /\+ 40 - part, (?:40, part, )?\(float\) \(0\), \(float\) \(40 - part\), 40, part, 40, 40\b/, `${e.id}: upwards, the texture's bottom part shows`);
  assert.match(screen, /\+ 32 - part, 20, (?:part, 32, )?\(float\) \(32 - part\), \(float\) \(.*\* 32 \+ 0\), part, 32, 32, \d+/, `${e.id}: to the left, the shown frame of an animation`);
  assert.match(screen, /if \([\w.]*SeenProcedure\.execute\(\)\) \{\s*\{\s*int part/, `${e.id}: a bar's condition`);
  // Numbers from the server: the menu sends them when they change, the screen only reads what came.
  assert.match(menu, /syncText\(4, String\.valueOf\([\w.]*StoredProcedure\.execute\(/, `${e.id}: value synced`);
  assert.match(menu, /syncText\(-5, String\.valueOf\([\w.]*StoredProcedure\.execute\(/, `${e.id}: maximum synced`);
  assert.match(screen, /barPart\(barNumber\([\w.]+GuiText\.text\(this\.menu\.containerId, 4\)\), barNumber\([\w.]+GuiText\.text\(this\.menu\.containerId, -5\)\), this\.widget4Bar\)/, `${e.id}: synced numbers read`);
  assert.doesNotMatch(screen, /StoredProcedure/, `${e.id}: the screen does not run a server procedure`);
  assert.match(text, /overlay\/late: a bar's procedure "stored" has blocks that run on the server/, `${e.id}: overlay warned\n${text}`);
  assert.match(hud, /barPart\(12D, 100D, null\)/, `${e.id}: the overlay keeps its own number`);
  // Above entities: per entity, colours as one-pixel textures.
  assert.match(world, /barPart\([\w.]*HealthProcedure\.execute\(entity\), [\w.]*MaxHealthProcedure\.execute\(entity\), above0Bar\.computeIfAbsent\(entity, /, `${e.id}: a bar per entity`);
  assert.match(world, /if \(part > 0\.0F\)/, `${e.id}: drawn in the world`);
  const pixel = (name: string) => [...readPngFile(join(root, "src/main/resources/assets/barq/textures/screens", `${name}.png`)).data];
  assert.deepEqual(pixel("above_0_track"), [16, 32, 48, 153], `${e.id}: track colour`);
  assert.deepEqual(pixel("above_0_fill"), [192, 32, 32, 255], `${e.id}: fill colour`);
  for (const name of ["panel_1", "hud_2", "above_1"]) assert.ok(existsSync(join(root, "src/main/resources/assets/barq/textures/screens", `${name}.png`)), `${e.id}: ${name}`);
  part = /    private static float barPart[\s\S]*?\n    \}/.exec(screen)![0];
  console.log(`${e.id}: generated code OK`);
  if (compiled.includes(e.id)) {
    const run = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id], { cwd: ROOT, encoding: "utf8", windowsHide: true });
    const log = join(root, "build/mcedge-build.log");
    assert.equal(run.status, 0, `${e.id}: compile failed\n${existsSync(log) ? readFileSync(log, "utf8").slice(-6000) : run.stdout + run.stderr}`);
    console.log(`${e.id}: compiled OK`);
  }
}

// The generated maths itself, with the clock in our hands.
const toolchains = process.env.MCEDGE_TOOLCHAINS ?? join(ROOT, ".toolchains");
const java = join(toolchains, "jdk-21.0.12.1+1/bin/java.exe");
if (!existsSync(java)) console.log(`fill maths skipped: no ${java}`);
else {
  const file = join(dir, "Bar.java");
  writeFileSync(file, `public class Bar {
    static double clock = 1.0E12D;
${part.replace("System.currentTimeMillis()", "clock")}
    static double run(double from, double to, double ms, double step) {
        double[] s = {-1.0D, 0.0D};
        barPart(from, 100.0D, s);
        for (double t = 0; t < ms; t += step) { clock += step; barPart(to, 100.0D, s); }
        return s[0];
    }
    static void show(double v) { System.out.println(v); }
    public static void main(String[] a) {
        show(barPart(50, 200, null)); show(barPart(-5, 100, null)); show(barPart(500, 100, null)); show(barPart(5, 0, null)); show(barPart(Double.NaN, 100, null));
        show(run(100, 100, 0, 5));
        show(run(100, 0, 100, 5)); show(run(100, 0, 100, 25)); show(run(100, 0, 1500, 16));
        double[] s = {-1.0D, 0.0D}; barPart(100, 100, s); clock += 5000; show(barPart(20, 100, s));
        s = new double[] {-1.0D, 0.0D}; show(barPart(Double.NaN, 100, s)); show(barPart(80, 100, s));
    }
}
`);
  const out = spawnSync(java, [file], { encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, out.stderr);
  const got = out.stdout.trim().split(/\s+/).map((n) => Math.round(Number(n) * 1000) / 1000);
  // Same glide at 200 and at 40 frames a second; a bar out of view for a while, or one whose number just came, shows it at once.
  assert.deepEqual(got, [0.25, 0, 1, 0, 0, 1, 0.368, 0.368, 0, 0.2, 0, 0.8], out.stdout);
  console.log("fill maths OK");
}
console.log(`q516-bar-check OK (${dir})`);
