// Q517: animations procedures play on living entities with their own model: play / stop / is playing / at a second of it,
// blending over the entity's condition rows, and condition rows with a blend time.
// Generated code on every engine (no Gradle): entity, renderer, warnings, rows without the new settings as before. The
// generated animator and entity state run in plain Java against small stand-ins (JDK 21): poses while blending, a watcher
// who comes late, stopping, replacing. `--run [engine...]` also builds the mod (Gradle, client classes too) and runs a
// scenario per engine on a headless dedicated server: the tick a moment lands at, by speed, and when it must not land.
// Not verified (needs a game client and an eye): how it looks on screen.
// usage: node tools/codegen-test/q517-entity-animation-check.ts [--run [neoforge-26.3 ...]]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { listEngines } from "../../src/engines/registry.ts";
import { add, arena, b, blockProject, call, get, local, math, read, runEngines, set, setLocal, wait, when } from "./block-kit.ts";

const ROOT = join(import.meta.dirname, "../..");
const vars = ["ticks", "start", "hit", "hit_fast", "hit_loop", "hit_late", "stopped", "replaced", "second", "dead", "playing", "playing_other", "playing_any", "over", "after_stop", "held", "none", "seen_local", "order"];
const p = blockProject("animq", vars);
mkdirSync(join(p.dir, "models"), { recursive: true });
const rotation = (name: string, ...keys: [number, number][]) => ({ name, type: "bone", keyframes: keys.map(([time, x]) => ({ channel: "rotation", data_points: [{ x: String(x), y: "0", z: "0" }], time, interpolation: "linear" })) });
const cube = (uuid: string, x: number, y: number) => ({ name: uuid, type: "cube", box_uv: true, from: [x, y, -2], to: [x + 4, y + 8, 2], origin: [x, y, 0], uv_offset: [0, 0], uuid });
writeFileSync(join(p.dir, "models/boss.bbmodel"), JSON.stringify({
  meta: { format_version: "4.10", model_format: "modded_entity", box_uv: true }, name: "boss", resolution: { width: 64, height: 64 },
  elements: [cube("c1", -4, 12), cube("c2", 4, 12), cube("c3", 0, 0)],
  outliner: [{ name: "body", origin: [0, 0, 0], uuid: "g1", children: ["c1"] }, { name: "arm", origin: [6, 20, 0], uuid: "g2", children: ["c2"] }, { name: "leg", origin: [2, 8, 0], uuid: "g3", children: ["c3"] }],
  animations: [
    { uuid: "a1", name: "animation.boss.walk", loop: "loop", length: 1, animators: { g2: rotation("arm", [0, -40], [1, -40]), g3: rotation("leg", [0, 30], [1, 30]) } },
    { uuid: "a2", name: "animation.boss.attack", loop: "once", length: 1, animators: { g2: rotation("arm", [0, 90], [1, 90]) } },
    { uuid: "a3", name: "animation.boss.spin", loop: "loop", length: 0.5, animators: { g1: rotation("body", [0, 20], [0.5, 20]) } },
    { uuid: "a4", name: "animation.boss.kneel", loop: "hold", length: 0.25, animators: { g3: rotation("leg", [0, 0], [0.25, 60]) } },
  ],
}));
const mob = { mobModelTexture: "textures/mob.png", mobBehaviourType: "Creature", spawnThisMob: false, doesDespawnWhenIdle: false, aixml: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }] }] } };
const data = [{ name: "angry", type: "logic", defaultValue: "false" }];
p.write("living_entity", "boss", { ...mob, mobName: "Boss", mobModelName: "boss", entityDataEntries: data, animations: [{ animation: "walk", walking: true, speed: 1, amplitude: 1 }, { animation: "spin", syncedDataCondition: "angry", speed: 1 }] });
p.write("living_entity", "calm", { ...mob, mobName: "Calm", mobModelName: "boss", entityDataEntries: data, animations: [{ animation: "walk", walking: true, speed: 1, amplitude: 1, blendTime: 0.5 }, { animation: "attack", syncedDataCondition: "angry", speed: 1, blendTime: 0.25, takesOver: true }] });
p.write("living_entity", "pig", { ...mob, mobName: "Pig", mobModelName: "Pig" });

const boss = local("boss");
const play = (animation: string, speed: unknown = 1, mode = "over", entity: unknown = boss) => b("entity_animation_play", { entity, animation, speed, blend_in: 0.15, blend_out: 0.2 }, { mode });
const at = (second: unknown, ...blocks: unknown[]) => b("entity_animation_at", { entity: boss, second, do: blocks });
const stop = b("entity_animation_stop", { entity: boss });
const flag = (name: string, animation: string) => when(b("entity_animation_playing", { entity: boss, animation }), [set(name, 1)]);
const since = math("MINUS", get("ticks"), get("start"));
const after = (ticks: number, ...blocks: unknown[]) => b("wait", { ticks, do: blocks });
const begin = (type = "animq:boss") => [setLocal("boss", b("world_spawn_entity_get", { x: 4.5, y: 100, z: 4.5, yaw: 0 }, { type })), set("start", get("ticks"))];
const remove = b("entity_discard", { entity: boss });
p.procedure("clock", [add("ticks")], { globalTrigger: "server_ticks" });
p.procedure("normal", [...begin(), play("attack"), at(0.5, set("hit", since)), at(0.25, set("order", get("hit"))), flag("playing", "attack"), flag("playing_other", "walk"), flag("playing_any", ""), after(30, flag("over", ""), remove)]);
p.procedure("fast", [...begin(), play("Attack", 2), at(0.5, set("hit_fast", since)), after(20, at(0.1, set("hit_late", 1)), remove)]);
p.procedure("looped", [...begin(), play("spin", 0.5), at(0.75, set("hit_loop", since)), after(40, stop, flag("after_stop", ""), remove)]);
p.procedure("ended_early", [...begin(), play("attack"), at(0.5, set("stopped", 1)), after(3, stop, play("attack"), at(0.5, set("second", since)), after(3, play("kneel"), at(0.9, set("replaced", 1)))), at(0.6, set("replaced", 1)), after(40, flag("held", "kneel"), remove)]);
p.procedure("killed", [...begin(), play("attack"), at(0.5, set("dead", 1)), after(4, b("entity_kill", { entity: boss }))]);
p.procedure("others", [...begin("animq:pig"), play("attack"), at(0, set("none", 1)), flag("none", ""), play("attack", 1, "add", b("dep_entity", {}, { dep: "entity" })), after(5, remove)]);
p.procedure("typo", [...begin(), play("atack"), remove]);

const files: Record<string, string> = {};
for (const e of listEngines()) {
  const { text } = p.generate(e.id);
  assert.match(text, /procedure\/typo: no living entity with a project model .* has an animation "atack"/, `${e.id}: a misspelt name is reported\n${text}`);
  assert.equal(text.match(/not generated|unknown/g)?.length, 1, `${e.id}: once, and nothing else\n${text}`);
  const java = (path: string) => {
    for (const set of ["main", "client"]) {
      const file = join(p.dir, "out", e.id, `src/${set}/java/dev/mcedge/animq/${path}.java`);
      if (existsSync(file)) return readFileSync(file, "utf8");
    }
    throw new Error(`${e.id}: ${path} not generated`);
  };
  const entity = java("entity/BossLivingEntity");
  assert.ok(entity.includes('new String[] {"animation.boss.walk", "animation.boss.attack", "animation.boss.spin", "animation.boss.kneel"}'), `${e.id}: the entity knows its animations`);
  assert.match(entity, /super\.tick\(\);\s+this\.mcedgeAnimations\.tick\(\);/, `${e.id}: ticked`);
  assert.ok(!java("entity/PigLivingEntity").includes("EntityAnimations"), `${e.id}: a built-in model has none`);
  assert.ok(!entity.includes("mcedgeBlendRow"), `${e.id}: rows without a blend stay as they were`);
  const renderer = java("client/BossLivingEntityRenderer");
  assert.match(renderer, /\.apply\(this\.bones, .*ANIMATIONS\[2\], \(\S+ - entity\.mcedgeAnimationStart\[1\]\) \/ 20\.0F \* 1F, 1\.0F\);/, `${e.id}: the plain row`);
  assert.ok(renderer.lastIndexOf(".apply(this.bones") < renderer.indexOf(".layers()"), `${e.id}: played over the rows`);
  const calm = java("client/CalmLivingEntityRenderer");
  assert.match(calm, /\.layer\(this\.bones, this\.rest, .*ANIMATIONS\[1\], .*, true, null, 0\.0F\);/, `${e.id}: the row takes over`);
  assert.match(java("entity/CalmLivingEntity"), /this\.mcedgeBlendRow\(1, on && .*, 0\.2F\);/, `${e.id}: in over 5 ticks`);
  if (e.id === "neoforge-1.21.1") {
    files.animations = java("procedures/AnimqModEntityAnimations");
    files.animator = java("client/model/AnimqModAnimator");
    files.draw = renderer.match(/if \(entity != null\) \{\r?\n[\s\S]*?\n            \}\r?\n/)![0];
    files.calm = java("entity/CalmLivingEntity").match(/    private void mcedgeBlendRow[\s\S]*?\n    }/)![0];
  }
  console.log(`${e.id}: generated code OK`);
}

// Without the blocks nothing of it is generated.
{
  const plain = blockProject("plainq", []);
  mkdirSync(join(plain.dir, "models"), { recursive: true });
  writeFileSync(join(plain.dir, "models/boss.bbmodel"), readFileSync(join(p.dir, "models/boss.bbmodel")));
  plain.write("living_entity", "boss", { ...mob, mobName: "Boss", mobModelName: "boss", animations: [{ animation: "spin", speed: 1 }] });
  plain.procedure("nothing", [b("entity_heal", { entity: b("dep_entity", {}, { dep: "entity" }), amount: 1 })]);
  const { java } = plain.generate("neoforge-1.21.1");
  assert.ok(!java("entity/BossLivingEntity").includes("EntityAnimations"));
  assert.ok(!existsSync(join(plain.dir, "out/neoforge-1.21.1/src/main/java/dev/mcedge/plainq/procedures/PlainqEntityAnimations.java")));
  console.log("without the blocks: nothing generated OK");
}

// The generated classes in plain Java: the entity, its synced data and the model part are stand-ins.
const jdk = join(process.env.MCEDGE_TOOLCHAINS ?? join(ROOT, ".toolchains"), "jdk-21.0.12.1+1/bin");
if (!existsSync(join(jdk, "javac.exe"))) console.log(`blend maths skipped: no ${jdk}`);
else {
  const src = join(p.dir, "plain");
  const put = (path: string, code: string) => { mkdirSync(dirname(join(src, path)), { recursive: true }); writeFileSync(join(src, path), code); return join(src, path); };
  const pkgOf = (code: string) => code.match(/^package (.*);/m)![1];
  const animator = `${pkgOf(files.animator)}.AnimqModAnimator`;
  const list = [
    put("net/minecraft/client/model/geom/ModelPart.java", "package net.minecraft.client.model.geom; public class ModelPart { public float x, y, z, xRot, yRot, zRot, xScale = 1, yScale = 1, zScale = 1; }"),
    put("net/minecraft/network/syncher/EntityDataAccessor.java", "package net.minecraft.network.syncher; public class EntityDataAccessor<T> {}"),
    put("net/minecraft/network/syncher/SynchedEntityData.java", "package net.minecraft.network.syncher; public class SynchedEntityData { public Object v = \"\"; @SuppressWarnings(\"unchecked\") public <T> T get(EntityDataAccessor<T> a) { return (T) v; } public <T> void set(EntityDataAccessor<T> a, T t) { v = t; } }"),
    put("net/minecraft/world/level/Level.java", "package net.minecraft.world.level; public class Level { public boolean client; public long time; public boolean isClientSide() { return client; } public long getGameTime() { return time; } }"),
    put("net/minecraft/world/entity/Entity.java", "package net.minecraft.world.entity; public class Entity { public int tickCount; public boolean alive = true; public net.minecraft.world.level.Level level = new net.minecraft.world.level.Level(); public net.minecraft.network.syncher.SynchedEntityData data = new net.minecraft.network.syncher.SynchedEntityData(); public net.minecraft.world.level.Level level() { return level; } public boolean isAlive() { return alive; } public net.minecraft.network.syncher.SynchedEntityData getEntityData() { return data; } }"),
    put("AnimqModEntityAnimations.java", files.animations), // (without its texture part, which needs the game's polygons)
    put("AnimqModAnimator.java", files.animator.replace(/    (?:\/\*\*(?:(?!\*\/)[\s\S])*\*\/\s*)?public static void \w+\((?:(?!\n    }\r?\n)[\s\S])*PoseStack[\s\S]*?\n    }\r?\n/, "")),
    put("Check.java", `import dev.mcedge.animq.procedures.AnimqModEntityAnimations;
import net.minecraft.client.model.geom.ModelPart;
import ${animator};
public class Check {
    static AnimqModAnimator.Animation animation(float length, boolean loop, boolean hold, int bone, float... degrees) {
        float[] times = new float[degrees.length], values = new float[degrees.length * 3];
        for (int i = 0; i < degrees.length; i++) { times[i] = degrees.length == 1 ? 0 : length * i / (degrees.length - 1); values[i * 3] = (float) Math.toRadians(degrees[i]); }
        return new AnimqModAnimator.Animation(length, loop, hold, new AnimqModAnimator.Channel[] {new AnimqModAnimator.Channel(bone, 0, times, values, new int[degrees.length])});
    }
    static class Boss extends net.minecraft.world.entity.Entity implements AnimqModEntityAnimations.Animated {
        final AnimqModEntityAnimations.State state = new AnimqModEntityAnimations.State(this, new net.minecraft.network.syncher.EntityDataAccessor<>(), new String[] {"a.walk", "a.attack", "a.spin", "a.kneel"}, new float[] {1, 1, 0.5F, 0.25F}, new boolean[] {true, false, true, false}, new boolean[] {false, false, false, true});
        public AnimqModEntityAnimations.State mcedgeAnimations() { return state; }
        void tick() { tickCount++; level.time++; state.tick(); }
    }
    static class BossModel { static final AnimqModAnimator.Animation[] ANIMATIONS = {null, animation(1, false, false, 1, 90), animation(0.5F, true, false, 1, 20), animation(0.25F, false, true, 0, 0, 60)}; }
    static class Drawn {
        final ModelPart[] bones = {new ModelPart(), new ModelPart()};
        final float[][] rest;
        Drawn() { bones[1].xRot = 0.5F; rest = AnimqModAnimator.capture(bones); }
        /** The bones' turn in degrees (from their modelled pose), over a walk of -40 on the arm and 30 on the leg. */
        String at(Boss entity, float part) {
            AnimqModAnimator.restore(bones, rest);
            bones[0].xRot += (float) Math.toRadians(30); bones[1].xRot += (float) Math.toRadians(-40);
            float age = entity.tickCount + part;
            ${files.draw.replace(/\bdev\.mcedge\.animq\.client\.model\.\w+\.ANIMATIONS/g, "BossModel.ANIMATIONS").replaceAll("ageInTicks", "age").replaceAll("state.age", "age")}
            return Math.round(Math.toDegrees(bones[0].xRot)) + "," + Math.round(Math.toDegrees(bones[1].xRot - 0.5F));
        }
    }
    float[] mcedgeAnimationWeight = new float[1], mcedgeAnimationWeightO = new float[1];
    int tickCount;
${files.calm}
    static void show(String name, Object value) { System.out.println(name + "=" + value); }
    public static void main(String[] args) {
        Boss server = new Boss(), near = new Boss();
        near.level.client = true;
        Drawn drawn = new Drawn();
        for (int i = 0; i < 10; i++) { server.tick(); near.data.v = server.data.v; near.tick(); }
        show("idle", drawn.at(near, 0.5F));
        // Taking over in 4 ticks, 20 at the end: attack on the arm only.
        AnimqModEntityAnimations.play(server, "Attack", 1, 0.2, 0.2, true);
        StringBuilder in = new StringBuilder();
        double last = -40, jump = 0;
        for (int i = 0; i < 28; i++) {
            server.tick(); near.data.v = server.data.v; near.tick();
            for (float part = 0; part < 1; part += 0.25F) { double now = Double.parseDouble(drawn.at(near, part).split(",")[1]); jump = Math.max(jump, Math.abs(now - last)); last = now; }
            in.append(drawn.at(near, 0)).append(' ');
            if (i == 5) show("playing", AnimqModEntityAnimations.playing(near, "attack") + " " + AnimqModEntityAnimations.playing(near, "") + " " + AnimqModEntityAnimations.playing(near, "walk") + " " + AnimqModEntityAnimations.playing(server, "a.attack"));
        }
        show("attack", in.toString().trim());
        show("largest step in a quarter tick", jump < 15);
        show("ended", AnimqModEntityAnimations.playing(near, "") + " " + AnimqModEntityAnimations.playing(server, "") + " " + near.state.layers().size());
        // Added, at once: on top of the walk. Then replaced: the newer one crossfades from there without a dip.
        AnimqModEntityAnimations.play(server, "spin", 1, 0, 0, false);
        for (int i = 0; i < 3; i++) { server.tick(); near.data.v = server.data.v; near.tick(); }
        show("added", drawn.at(near, 0));
        AnimqModEntityAnimations.play(server, "attack", 1, 0.2, 0.2, true);
        in = new StringBuilder();
        for (int i = 0; i < 6; i++) { server.tick(); near.data.v = server.data.v; near.tick(); in.append(drawn.at(near, 0)).append(' '); }
        show("replaced", in.toString().trim() + " " + near.state.layers().size());
        // Stopped: out over 4 ticks from where it was.
        AnimqModEntityAnimations.stop(server);
        in = new StringBuilder();
        for (int i = 0; i < 6; i++) { server.tick(); near.data.v = server.data.v; near.tick(); in.append(drawn.at(near, 0)).append(' '); }
        show("stopped", in.toString().trim() + " " + near.state.layers().size());
        // Held: its last pose stays; a watcher who comes 50 ticks later sees that pose at once.
        AnimqModEntityAnimations.play(server, "kneel", 1, 0.2, 0.2, true);
        for (int i = 0; i < 50; i++) { server.tick(); near.data.v = server.data.v; near.tick(); }
        Boss late = new Boss();
        late.level.client = true; late.level.time = server.level.time - 1; late.data.v = server.data.v;
        late.tick();
        show("held", drawn.at(near, 0) + " " + drawn.at(late, 0) + " " + AnimqModEntityAnimations.playing(late, "kneel"));
        AnimqModEntityAnimations.play(server, "attack", 0.5, 0.2, 0.2, true);
        for (int i = 0; i < 10; i++) { server.tick(); near.data.v = server.data.v; near.tick(); }
        late = new Boss();
        late.level.client = true; late.level.time = server.level.time - 1; late.data.v = server.data.v;
        late.tick();
        show("late seconds", Math.abs(late.state.layers().get(0).seconds(late.tickCount) - near.state.layers().get(0).seconds(near.tickCount)) < 0.06F);
        AnimqModEntityAnimations.stop(server);
        late = new Boss(); late.level.client = true; late.data.v = server.data.v; late.tick();
        show("late after a stop", drawn.at(late, 0));
        // A row coming in over 5 ticks, seen from its first tick on, and one of an entity that just appeared.
        Check row = new Check();
        in = new StringBuilder();
        for (row.tickCount = 1; row.tickCount < 12; row.tickCount++) { row.mcedgeBlendRow(0, row.tickCount > 3 && row.tickCount < 9, 0.2F); in.append(Math.round(row.mcedgeAnimationWeight[0] * 10)).append(' '); }
        show("row", in.toString().trim());
        row = new Check(); row.tickCount = 1; row.mcedgeBlendRow(0, true, 0.2F);
        show("row at once", row.mcedgeAnimationWeightO[0] + " " + AnimqModAnimator.blend(0, 1, 0.5F));
    }
}
`)];
  const compiled = spawnSync(join(jdk, "javac.exe"), ["-encoding", "UTF-8", "-d", join(src, "out"), ...list], { encoding: "utf8", windowsHide: true });
  assert.equal(compiled.status, 0, compiled.stderr);
  const out = spawnSync(join(jdk, "java.exe"), ["-cp", join(src, "out"), "Check"], { encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, out.stderr);
  const got = Object.fromEntries(out.stdout.trim().split(/\r?\n/).map((l) => l.split("=")));
  if (process.env.SHOW) console.log(got);
  assert.equal(got.idle, "30,-40", "walking");
  assert.equal(got.playing, "true true false true");
  const attack = got.attack.split(" ");
  assert.ok(attack.every((a: string) => a.startsWith("30,")), `the leg walks on: ${got.attack}`);
  assert.deepEqual(attack.slice(0, 5), ["30,-40", "30,-20", "30,25", "30,70", "30,90"], "the arm goes over smoothly");
  assert.deepEqual(attack.slice(19, 25), ["30,90", "30,70", "30,25", "30,-20", "30,-40", "30,-40"], "and back to the walk");
  assert.equal(got["largest step in a quarter tick"], "true");
  assert.equal(got.ended, "false false 0");
  assert.equal(got.added, "30,-20", "added to the walk");
  assert.equal(got.replaced, "30,-20 30,-3 30,35 30,73 30,90 30,90 1", "a crossfade from -20 to 90");
  assert.equal(got.stopped, "30,90 30,70 30,25 30,-20 30,-40 30,-40 0");
  assert.equal(got.held, "60,-40 60,-40 true");
  assert.equal(got["late seconds"], "true");
  assert.equal(got["late after a stop"], "30,-40");
  assert.equal(got.row, "0 0 0 2 4 6 8 10 8 6 4");
  assert.equal(got["row at once"], "1.0 0.5");
  console.log("blend maths and the client's side OK");
}

const about = (n: number) => ({ min: n - 1, max: n + 1 });
await p.run(runEngines(), "Q517 entity animations", () => [
  ...arena(), wait(5),
  call("normal"), wait(40), read("the hit at second 0.5", "hit", about(10)), read("the earlier moment came first", "order", 0),
  read("playing", "playing", 1), read("not another one", "playing_other", 0), read("any", "playing_any", 1), read("over after its length", "over", 0),
  call("fast"), wait(30), read("twice as fast: half the ticks", "hit_fast", about(5)), read("nothing after its end", "hit_late", 0),
  call("looped"), wait(50), read("a loop at half speed, in its second round", "hit_loop", about(30)), read("not playing after a stop", "after_stop", 0),
  call("ended_early"), wait(50), read("a stopped one does not hit", "stopped", 0), read("nor a replaced one", "replaced", 0), read("nor its follower's", "second", 0), read("a held pose plays on", "held", 1),
  call("killed"), wait(30), read("a dead one does not hit", "dead", 0),
  call("others"), wait(10), read("an entity without it", "none", 0),
]);
console.log(`q517-entity-animation-check OK (${p.dir})`);
