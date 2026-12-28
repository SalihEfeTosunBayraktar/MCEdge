// Q521: camera_shake, screen_flash and screen_fade, for a player or for everyone within a radius.
// Generated code on every engine, and the curves (<Mod>CameraMath, plain Java) compiled and run with a JDK of the toolchains
// (MCEDGE_TOOLCHAINS); `--run [engine...]` also builds the mod (client classes compile) and calls the blocks on a headless
// dedicated server, whose fake players get the packets.
// Not verified (needs a game client): the picture on the screen and the accessibility settings' effect.
// usage: node tools/codegen-test/q521-camera-effects-check.ts [--run [neoforge-26.3 ...]]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listEngines } from "../../src/engines/registry.ts";
import { arena, b, blockProject, call, dep, depNumber, runEngines, wait } from "./block-kit.ts";

const MOD = "camq";
const p = blockProject(MOD, []);
const e = dep(), here = { x: depNumber("x"), y: depNumber("y"), z: depNumber("z"), radius: 20 };
p.procedure("one", [b("camera_shake", { entity: e, strength: 3, seconds: 2, fade: 1 }), b("screen_flash", { entity: e, color: "#FFEEAA", opacity: 80, seconds: 0.5 }), b("screen_fade", { entity: e, color: "black", in: 1, hold: 2, out: 1 })]);
p.procedure("all", [b("camera_shake_near", { ...here, strength: 3, seconds: 2, fade: 1 }, { weaker: true }), b("screen_flash_near", { ...here, color: "#FFFFFF", opacity: 80, seconds: 0.5 }), b("screen_fade_near", { ...here, color: "#000000", in: 1, hold: 2, out: 1 })]);

const file = (engine: string, path: string) => readFileSync(join(p.dir, "out", engine, `src/main/java/dev/mcedge/${MOD}`, path), "utf8");
for (const engine of listEngines()) {
  const { text } = p.generate(engine.id);
  assert.ok(!/not generated|unknown/.test(text), `${engine.id}: no warnings\n${text}`);
  const client = file(engine.id, "procedures/client/CamqModCameraClient.java");
  assert.match(client, /screenEffectScale/, `${engine.id}: distortion effects`);
  if (engine.minecraft !== "1.16.5") assert.match(client, /damageTiltStrength[\s\S]*|hideLightningFlash/, `${engine.id}: damage tilt`);
  assert.equal(client.includes("hideLightningFlash"), engine.minecraft !== "1.16.5", `${engine.id}: hide lightning flashes`);
  if (engine.loader === "fabric") assert.match(file(engine.id, "mixin/CameraEffectsMixin.java"), /setRotation/);
  else assert.match(client, /setRoll/);
  console.log(`${engine.id}: generated code OK`);
}

// ---- The curves, in Java.
const tools = process.env.MCEDGE_TOOLCHAINS ?? join(import.meta.dirname, "../../.toolchains");
const jdk = existsSync(tools) ? readdirSync(tools).find((d) => d.startsWith("jdk-21")) : undefined;
if (!jdk) console.log(`camera maths skipped: no jdk-21 in ${tools}`);
else {
  const dir = join(p.dir, "maths");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "CamqModCameraMath.java"), file("neoforge-26.3", "procedures/CamqModCameraMath.java"));
  writeFileSync(join(dir, "Check.java"), `import dev.mcedge.camq.procedures.CamqModCameraMath;
public class Check {
    static void is(String what, double got, double want) { if (Math.abs(got - want) > 1.0e-9) throw new AssertionError(what + ": " + got + " instead of " + want); }
    public static void main(String[] a) {
        is("full", CamqModCameraMath.shakeLeft(0.5, 2, 1), 1); is("half gone", CamqModCameraMath.shakeLeft(1.5, 2, 1), 0.5); is("over", CamqModCameraMath.shakeLeft(2, 2, 1), 0);
        is("no fade", CamqModCameraMath.shakeLeft(1.99, 2, 0), 1); is("a fade longer than it", CamqModCameraMath.shakeLeft(0, 1, 2), 0.5);
        is("middle", CamqModCameraMath.reach(0, 20), 1); is("half way", CamqModCameraMath.reach(10, 20), 0.5); is("edge", CamqModCameraMath.reach(20, 20), 0); is("no radius", CamqModCameraMath.reach(0, 0), 0);
        is("in", CamqModCameraMath.tint(0.5, 1, 2, 1), 0.5); is("hold", CamqModCameraMath.tint(2.9, 1, 2, 1), 1); is("out", CamqModCameraMath.tint(3.25, 1, 2, 1), 0.75); is("after", CamqModCameraMath.tint(4, 1, 2, 1), 0);
        is("a flash is there at once", CamqModCameraMath.tint(0, 0, 0, 0.5), 1); is("no out", CamqModCameraMath.tint(1, 1, 0, 0), 0); is("nothing at all", CamqModCameraMath.tint(0, 0, 0, 0), 0);
        for (int axis = 0; axis < 3; axis++) {
            double sum = 0, top = 0, step = 0, last = CamqModCameraMath.jitter(0, axis);
            for (int i = 1; i <= 60000; i++) { double v = CamqModCameraMath.jitter(i / 1000.0, axis); sum += v; top = Math.max(top, Math.abs(v)); step = Math.max(step, Math.abs(v - last)); last = v; }
            if (top > 1 || top < 0.9) throw new AssertionError("range " + top);
            if (Math.abs(sum / 60000) > 0.01) throw new AssertionError("it drifts " + sum / 60000);
            if (step > 0.08) throw new AssertionError("it jumps " + step);
        }
        System.out.println("camera maths OK");
    }
}
`);
  const bin = (name: string) => join(tools, jdk, "bin", name);
  for (const [cmd, ...args] of [[bin("javac"), "-d", dir, join(dir, "CamqModCameraMath.java"), join(dir, "Check.java")], [bin("java"), "-cp", dir, "Check"]]) {
    const out = spawnSync(cmd, args, { encoding: "utf8", windowsHide: true });
    assert.equal(out.status, 0, `${out.stdout}${out.stderr}${out.error ?? ""}`);
    if (out.stdout) console.log(out.stdout.trim());
  }
}
const engines = runEngines();
if (engines.length) await p.run(engines, "Q521", () => [...arena("Viewer"), wait(5), call("one", { player: "Viewer" }), call("all", { pos: [8, 100, 8] }), wait(5)]);
console.log("q521 ok");
