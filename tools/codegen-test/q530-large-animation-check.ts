// Q530: a model with many or long animations. Java allows 64 KB of code to a method (all static fields of a class are set
// in one) and 65535 constants to a class, so large animations are written as text the class reads when it loads.
// Generated code on every engine (no Gradle): the animations of three models are compiled with javac against stand-ins and
// every key is compared with the model's; a small model is written as arrays, as before. `--run [engine...]` builds the
// whole mod (Gradle, client classes too; its World map element brings the map screen of Q533 along).
// Not verified (needs a game client and an eye): how the animations look.
// usage: node tools/codegen-test/q530-large-animation-check.ts [--run [neoforge-26.3 ...]]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { listEngines } from "../../src/engines/registry.ts";
import { genEnv } from "../../src/generator/generate.ts";
import { loadModel } from "../../src/generator/mob/models.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { blockProject, runEngines } from "./block-kit.ts";

const ROOT = join(import.meta.dirname, "../..");
const p = blockProject("bigq", []);
mkdirSync(join(p.dir, "models"), { recursive: true });
/** A model of `bones` bones; each animation turns and moves every bone with `keys` keys that are all different. */
function model(name: string, bones: number, animations: number, keys: number) {
  const ids = Array.from({ length: bones }, (_, i) => i);
  let n = 0;
  const next = () => String(Math.round(Math.sin(++n) * 1e7) / 1e5);
  const frames = (channel: string) => Array.from({ length: keys }, (_, k) => ({ channel, data_points: [{ x: next(), y: next(), z: next() }], time: k / 20, interpolation: k % 3 ? "linear" : "catmullrom" }));
  writeFileSync(join(p.dir, `models/${name}.bbmodel`), JSON.stringify({
    meta: { format_version: "4.10", model_format: "modded_entity", box_uv: true }, name, resolution: { width: 64, height: 64 },
    elements: ids.map((i) => ({ name: `c${i}`, type: "cube", box_uv: true, from: [i, 0, 0], to: [i + 1, 1, 1], origin: [i, 0, 0], uv_offset: [0, 0], uuid: `c${i}` })),
    outliner: ids.map((i) => ({ name: `bone${i}`, origin: [i, 0, 0], uuid: `g${i}`, children: [`c${i}`] })),
    animations: Array.from({ length: animations }, (_, a) => ({ uuid: `a${a}`, name: `animation.${name}.move${a}`, loop: a % 2 ? "once" : "loop", length: keys / 20,
      animators: Object.fromEntries(ids.map((i) => [`g${i}`, { name: `bone${i}`, type: "bone", keyframes: [...frames("rotation"), ...frames("position")] }])) })),
  }));
}
model("small", 2, 2, 3);
// Many animations that each fit a method: too large together. 65535 constants are not reached.
model("many", 10, 20, 8);
// Baked animations: each alone is over 64 KB and together they have more than 65535 different numbers.
model("baked", 40, 6, 60);
const mob = { mobModelTexture: "textures/mob.png", mobBehaviourType: "Creature", spawnThisMob: false, aixml: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }] }] } };
for (const name of ["small", "many", "baked"]) p.write("living_entity", name, { ...mob, mobName: name, mobModelName: name, animations: [{ animation: "move1", walking: true, speed: 1, amplitude: 1 }] });
p.write("world_map", "atlas", {});

const jdk = join(process.env.MCEDGE_TOOLCHAINS ?? join(ROOT, ".toolchains"), "jdk-21.0.12.1+1/bin");
const failed: string[] = [];
for (const e of listEngines()) {
  p.generate(e.id);
  const env = genEnv(loadProject(p.dir), p.dir, e, {});
  for (const name of ["small", "many", "baked"]) {
    const cls = `${name[0].toUpperCase()}${name.slice(1)}Model`;
    const file = ["main", "client"].map((set) => join(p.dir, "out", e.id, `src/${set}/java/dev/mcedge/bigq/client/model/${cls}.java`)).find(existsSync)!;
    const code = readFileSync(file, "utf8");
    if (name === "small") assert.match(code, /ANIMATION_0 = new \S+\.Animation\(0\.15F, true, false, new \S+\.Channel\[\] \{\s+new \S+\.Channel\(0, \d, new float\[\] \{0F, 0\.05F, 0\.1F\}/, `${e.id}: a small model as before`);
    if (!existsSync(join(jdk, "javac.exe"))) continue;
    const src = join(p.dir, "plain", e.id, name);
    const put = (path: string, text: string) => { mkdirSync(dirname(join(src, path)), { recursive: true }); writeFileSync(join(src, path), text); return join(src, path); };
    const from = code.indexOf("    /** animation."), to = code.indexOf(`    public ${cls}(`);
    assert.ok(from > 0 && to > from, `${e.id}: ${cls}'s animations`);
    const animator = code.match(/new (dev\.mcedge\.bigq\.client\.model\.(\w+))\.Animation\(/)!;
    const files = [
      put(`${animator[2]}.java`, `package dev.mcedge.bigq.client.model; public class ${animator[2]} {
        public static class Channel { public int bone, kind; public float[] times, values; public int[] interp; public Channel(int b, int k, float[] t, float[] v, int[] i) { bone = b; kind = k; times = t; values = v; interp = i; } }
        public static class Animation { public float length; public boolean loop, hold; public Channel[] channels; public Animation(float l, boolean o, boolean h, Channel[] c) { length = l; loop = o; hold = h; channels = c; } } }`),
      put("Model.java", `class Model {\n${code.slice(from, to)}\n}\n`),
      put("Check.java", `public class Check { public static void main(String[] args) throws Exception { java.io.PrintStream out = new java.io.PrintStream(new java.io.BufferedOutputStream(System.out)); for (${animator[1]}.Animation a : Model.ANIMATIONS) { out.println("A " + a.length + " " + a.loop + " " + a.hold);
        for (${animator[1]}.Channel c : a.channels) { StringBuilder s = new StringBuilder("C " + c.bone + " " + c.kind); for (float x : c.times) s.append(' ').append(x); for (float x : c.values) s.append(' ').append(x); for (int x : c.interp) s.append(' ').append(x); out.println(s); } } out.flush(); } }`),
    ];
    const compiled = spawnSync(join(jdk, "javac.exe"), ["-nowarn", "-encoding", "UTF-8", "--release", env.mc === "1.16.5" ? "8" : "21", "-d", join(src, "out"), ...files], { encoding: "utf8", windowsHide: true });
    if (compiled.status !== 0) { failed.push(`${e.id} ${name}: ${compiled.stderr.split("\n").filter((l) => l.includes("error:")).join(" | ").slice(0, 300)}`); continue; }
    const ran = spawnSync(join(jdk, "java.exe"), ["-cp", join(src, "out"), "Check"], { encoding: "utf8", windowsHide: true, maxBuffer: 1 << 28 });
    assert.equal(ran.status, 0, ran.stderr);
    const got = ran.stdout.trim().split(/\r?\n/).map((l) => l.split(" "));
    const near = (x: string, y: number) => Math.abs(Number(x) - y) < 2e-5;
    let line = 0, keys = 0;
    for (const a of loadModel(env, name).animations) {
      const head = got[line++];
      assert.ok(near(head[1], a.length) && head[2] === String(a.mode === "loop") && head[3] === String(a.mode === "hold"), `${e.id} ${a.name}`);
      for (const c of a.channels) {
        const row = got[line++].slice(3), want = [...c.keys.map((k) => k.time), ...c.keys.flatMap((k) => k.value), ...c.keys.map((k) => k.interp)];
        assert.equal(row.length, want.length, `${e.id} ${a.name} ${c.bone}`);
        assert.ok(row.every((x, i) => near(x, want[i])), `${e.id} ${a.name} ${c.bone}: the same keys`);
        keys += c.keys.length;
      }
    }
    assert.equal(line, got.length);
    console.log(`${e.id} ${name}: ${keys} keys compiled and read back OK`);
  }
}
assert.deepEqual(failed, []);

for (const engine of runEngines()) {
  if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle");
  const out = spawnSync("node", ["src/cli.ts", "build", p.dir, "--target", engine], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  if (out.status !== 0) console.log(`${out.stdout}${out.stderr}`.slice(-3000));
  console.log(`${engine}: build ${out.status === 0 ? "OK" : "FAILED"}`);
  if (out.status !== 0) failed.push(engine);
}
assert.deepEqual(failed, []);
console.log(existsSync(join(jdk, "javac.exe")) ? "q530-large-animation-check OK" : `SKIP the animations were not compiled: no ${jdk}`);
