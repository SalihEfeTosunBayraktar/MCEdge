import type { JavaSource } from "../../procedures/runtime.ts";
import type { Element } from "../../elements/model.ts";
import { jfloat, jstr } from "../java.ts";
import { procedureBuild } from "../procedures.ts";
import type { GenEnv } from "../typeModule.ts";
import { findAnimation, loadModel, type EntityModel } from "./models.ts";
import { mobModel } from "./renderer.ts";

/**
 * Animations procedures play on living entities with a project model (Q517), for fights and anything else that is not a
 * steady condition. The server knows what plays and runs the blocks waiting for a moment of it; one synced text on the
 * entity carries it to the clients (once per play or stop, and with the entity for a player who comes near), and each
 * client blends it over the entity's condition rows (renderer.ts, <Mod>Animator.layer).
 */
export const entityAnimationsClass = (env: { pkg: string; modClass: string }) => `${env.pkg}.procedures.${env.modClass}EntityAnimations`;
export const usesEntityAnimations = (env: { modClass: string }, sources: string[]) => sources.some((s) => s.includes(`${env.modClass}EntityAnimations.`));

/** The entity's project model when it has animations. */
function animatedModel(env: GenEnv, e: Element): EntityModel | undefined {
  const model = mobModel(env, e, () => {});
  const loaded = model.kind === "project" ? loadModel(env, model.name) : undefined;
  return loaded?.animations.length ? loaded : undefined;
}

/** What an entity class needs to play them; undefined when no procedure does or its model has no animations. */
export function playedAnimations(env: GenEnv, e: Element, cls: string): { interfaces: string[]; fields: string[]; members: string[]; defines: string[]; tick: string } | undefined {
  const build = procedureBuild(env);
  const model = build.entityAnimations ? animatedModel(env, e) : undefined;
  if (!model) return undefined;
  const A = entityAnimationsClass(build.env);
  const legacy = env.mc === "1.16.5";
  const all = (code: (a: EntityModel["animations"][number]) => string) => model.animations.map(code).join(", ");
  const accessor = legacy
    ? `net.minecraft.network.datasync.DataParameter<String> DATA_MCEDGE_ANIMATION = net.minecraft.network.datasync.EntityDataManager.defineId(${cls}.class, net.minecraft.network.datasync.DataSerializers.STRING);`
    : `net.minecraft.network.syncher.EntityDataAccessor<String> DATA_MCEDGE_ANIMATION = net.minecraft.network.syncher.SynchedEntityData.defineId(${cls}.class, net.minecraft.network.syncher.EntityDataSerializers.STRING);`;
  return {
    interfaces: [`${A}.Animated`],
    fields: [`    /** The animation a procedure plays (Q517). */\n    private static final ${accessor}`,
      `    private final ${A}.State mcedgeAnimations = new ${A}.State(this, DATA_MCEDGE_ANIMATION,
            new String[] {${all((a) => jstr(a.name))}}, new float[] {${all((a) => jfloat(a.length))}}, new boolean[] {${all((a) => String(a.mode === "loop"))}}, new boolean[] {${all((a) => String(a.mode === "hold"))}});`],
    members: [`    @Override\n    public ${A}.State mcedgeAnimations() {\n        return this.mcedgeAnimations;\n    }`],
    defines: [legacy ? `this.entityData.define(DATA_MCEDGE_ANIMATION, "");` : `builder.define(DATA_MCEDGE_ANIMATION, "");`],
    tick: "this.mcedgeAnimations.tick();",
  };
}

/** Animation names written in play blocks that no living entity's project model has. */
export function unknownAnimations(env: GenEnv, procedures: Element[]): string[] {
  const models = (env.generated.living_entity ?? []).flatMap((e) => animatedModel(env, e) ?? []);
  const out: string[] = [];
  const visit = (procedure: string, node: unknown): void => {
    if (Array.isArray(node)) return node.forEach((n) => visit(procedure, n));
    if (!node || typeof node !== "object") return;
    const n = node as { block?: string; disabled?: boolean; inputs?: Record<string, unknown> };
    if (n.disabled) return;
    const name = n.block === "entity_animation_play" ? n.inputs?.animation : undefined;
    if (typeof name === "string" && !models.some((m) => findAnimation(m, name) >= 0)) {
      const text = `procedure/${procedure}: no living entity with a project model (models/<name>.java or .bbmodel) has an animation "${name}"; it does not play`;
      if (!out.includes(text)) out.push(text);
    }
    Object.values(node).forEach((v) => visit(procedure, v));
  };
  for (const p of procedures) visit(p.id, p.program);
  return out;
}

/** The condition rows that are blended: with a blend time, or taking over from the rows above. */
export const blendsRow = (row: Record<string, unknown>) => row.takesOver === true || (Number(row.blendTime) || 0) > 0;
/** Share of the way a blended row goes in one tick. */
const step = (row: Record<string, unknown>) => jfloat(1 / Math.max(1, (Number(row.blendTime) || 0) * 20));

/**
 * Client tick of a blended row: \`cond\` holds or not, the row's weight follows it; one that plays once leaves when it
 * has played. An entity that just came into view shows its rows at once.
 */
export function blendedRowTick(row: Record<string, unknown>, slot: number, cond: string, animation: EntityModel["animations"][number]): string {
  const start = `this.mcedgeAnimationStart[${slot}]`;
  const ends = row.walking !== true && animation.mode === "once";
  const speed = Number(row.speed) || 1;
  const shown = ends ? `on && this.tickCount - ${start} < ${jfloat((animation.length * 20) / speed)}` : "on";
  return `{
                boolean on = ${cond};
                if (on && ${start} < 0) ${start} = this.tickCount;
                this.mcedgeBlendRow(${slot}, ${shown}, ${step(row)});
                if (!on && this.mcedgeAnimationWeight[${slot}] <= 0.0F) ${start} = -1;
            }`;
}

export const blendedRowMembers = (count: number) => ({
  fields: [`    /** Client: how far each blended animation row is in, 0 to 1, at this tick and the one before (Q517). */
    public final float[] mcedgeAnimationWeight = new float[${count}], mcedgeAnimationWeightO = new float[${count}];`],
  members: [`    private void mcedgeBlendRow(int row, boolean shown, float step) {
        float weight = this.mcedgeAnimationWeight[row];
        float next = shown ? Math.min(1.0F, weight + step) : Math.max(0.0F, weight - step);
        if (this.tickCount <= 2) weight = next = shown ? 1.0F : 0.0F;
        this.mcedgeAnimationWeightO[row] = weight;
        this.mcedgeAnimationWeight[row] = next;
    }`],
});

export function entityAnimationsSource(env: { pkg: string; modClass: string; gen: string }): JavaSource {
  const legacy = env.gen === "1.16.5";
  const name = `${env.modClass}EntityAnimations`;
  const Entity = legacy ? "net.minecraft.entity.Entity" : "net.minecraft.world.entity.Entity";
  const Data = legacy ? "net.minecraft.network.datasync.DataParameter<String>" : "net.minecraft.network.syncher.EntityDataAccessor<String>";
  const level = legacy ? "this.entity.level" : "this.entity.level()";
  return {
    path: `${env.pkg.replaceAll(".", "/")}/procedures/${name}.java`,
    code: `package ${env.pkg}.procedures;

/** Generated by MCEdge: animations procedures play on entities with their own model (Q517). */
public final class ${name} {
    private ${name}() {}

    /** A living entity with a project model that has animations. */
    public interface Animated {
        State mcedgeAnimations();
    }

    private static State of(${Entity} entity) {
        return entity instanceof Animated ? ((Animated) entity).mcedgeAnimations() : null;
    }

    /** Plays an animation from its start in place of the one a procedure played before; times in seconds. */
    public static void play(${Entity} entity, String animation, double speed, double blendIn, double blendOut, boolean over) {
        State state = of(entity);
        if (state != null) state.play(animation, speed, blendIn, blendOut, over);
    }

    public static void stop(${Entity} entity) {
        State state = of(entity);
        if (state != null) state.stop();
    }

    /** Whether the animation plays (any one, for an empty name). */
    public static boolean playing(${Entity} entity, String animation) {
        State state = of(entity);
        return state != null && state.playing(animation);
    }

    /** Runs work on the server when the animation now playing reaches that second of itself. */
    public static void at(${Entity} entity, double second, Runnable work) {
        State state = of(entity);
        if (state != null) state.at(second, work);
    }

    /** An entity was made anew in another dimension (Q520): what it played goes on there. */
    public static void moved(${Entity} from, ${Entity} to) {
        State before = of(from), now = of(to);
        if (before != null && now != null && from != to) now.follow(before);
    }

    /** One entity's played animation: what the server plays, and on a client the layers its model draws. */
    public static final class State {
        private final ${Entity} entity;
        private final ${Data} data;
        private final String[] names;
        private final float[] lengths;
        private final boolean[] loops;
        private final boolean[] holds;

        // Server: the animation (-1 none), its speed, the entity's tick it started at and the work waiting for a moment.
        private int index = -1;
        private float speed;
        private int startedAt;
        private boolean startedAlive;
        private java.util.List<Moment> moments = new java.util.ArrayList<>();

        // Client: the synced text last read, and the layers, the newest last.
        private String seen;
        private final java.util.List<Layer> layers = new java.util.ArrayList<>();

        public State(${Entity} entity, ${Data} data, String[] names, float[] lengths, boolean[] loops, boolean[] holds) {
            this.entity = entity;
            this.data = data;
            this.names = names;
            this.lengths = lengths;
            this.loops = loops;
            this.holds = holds;
        }

        /** The animation's full name, or its last part in any case. */
        private int find(String name) {
            for (int i = 0; i < this.names.length; i++) if (this.names[i].equals(name)) return i;
            for (int i = 0; i < this.names.length; i++) if (last(this.names[i]).equals(last(name))) return i;
            return -1;
        }

        private static String last(String name) {
            return name.substring(name.lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT);
        }

        private boolean client() {
            return ${level}.isClientSide();
        }

        void play(String animation, double speed, double blendIn, double blendOut, boolean over) {
            int found = this.find(animation);
            if (found < 0 || this.client()) return;
            this.index = found;
            this.speed = (float) Math.max(0.01D, Math.min(100.0D, speed));
            this.startedAt = this.entity.tickCount;
            this.startedAlive = this.entity.isAlive();
            this.moments = new java.util.ArrayList<>();
            this.entity.getEntityData().set(this.data, found + ";" + ${level}.getGameTime() + ";" + this.speed + ";" + ticks(blendIn) + ";" + ticks(blendOut) + ";" + over);
        }

        void follow(State before) {
            this.index = before.index;
            this.speed = before.speed;
            this.startedAt = this.entity.tickCount - (before.entity.tickCount - before.startedAt);
            this.startedAlive = before.startedAlive;
            this.moments = before.moments;
            this.entity.getEntityData().set(this.data, before.entity.getEntityData().get(before.data));
        }

        private static float ticks(double seconds) {
            return (float) Math.max(0.0D, Math.min(1200.0D, seconds * 20.0D));
        }

        void stop() {
            if (this.index < 0 || this.client()) return;
            this.end();
            this.entity.getEntityData().set(this.data, this.entity.getEntityData().get(this.data) + ";stop");
        }

        private void end() {
            this.index = -1;
            this.moments = new java.util.ArrayList<>();
        }

        boolean playing(String animation) {
            int now = this.index;
            if (this.client()) {
                Layer top = this.layers.isEmpty() ? null : this.layers.get(this.layers.size() - 1);
                now = top == null || this.entity.tickCount >= top.end() ? -1 : top.index;
            }
            return now >= 0 && (animation.isEmpty() || now == this.find(animation));
        }

        void at(double second, Runnable work) {
            if (this.index >= 0 && !this.client() && second >= this.second() - 1.0E-4D) this.moments.add(new Moment(second, work));
        }

        /** Seconds into the animation, by its own time. */
        private double second() {
            return (this.entity.tickCount - this.startedAt) / 20.0D * this.speed;
        }

        /** Every tick of the entity, on both sides. */
        public void tick() {
            if (this.client()) this.clientTick();
            else if (this.index >= 0) this.serverTick();
        }

        private void serverTick() {
            // An entity killed during the animation does not land what waits for a later moment.
            if (this.startedAlive && !this.entity.isAlive()) this.moments.clear();
            double second = this.second() + 1.0E-4D;
            java.util.List<Moment> due = new java.util.ArrayList<>();
            for (Moment moment : this.moments) if (moment.second <= second && this.reaches(moment.second)) due.add(moment);
            this.moments.removeAll(due);
            if (!this.loops[this.index] && !this.holds[this.index] && second >= this.lengths[this.index]) this.end();
            due.sort(java.util.Comparator.comparingDouble(moment -> moment.second));
            for (Moment moment : due) moment.work.run();
        }

        /** An animation that does not repeat has no moment after its end. */
        private boolean reaches(double second) {
            return this.loops[this.index] || second <= this.lengths[this.index] + 1.0E-4D;
        }

        private void clientTick() {
            int now = this.entity.tickCount;
            String text = this.entity.getEntityData().get(this.data);
            if (!text.equals(this.seen)) {
                // An entity that just came into view is somewhere in its animation; one watched all along starts it now
                // (a tick in: the text is sent the tick after).
                boolean arrived = this.seen == null || now <= 2;
                this.read(text, now, arrived);
                this.seen = text;
            }
            // The newest one fully in covers the ones before it.
            int top = this.layers.size() - 1;
            if (top > 0 && this.layers.get(top).in(now) >= 1.0F) this.layers.subList(0, top).clear();
            this.layers.removeIf(layer -> now >= layer.end() + layer.blendOut);
        }

        private void read(String text, int now, boolean arrived) {
            if (text.isEmpty()) return;
            String[] part = text.split(";");
            if (part.length > 6) {
                if (this.seen != null && text.startsWith(this.seen) && !this.layers.isEmpty()) {
                    this.layers.get(this.layers.size() - 1).stoppedAt = now;
                    return;
                }
                // Played and stopped between two looks: nothing to see, and what played before is over.
                for (Layer layer : this.layers) layer.stoppedAt = Math.min(layer.stoppedAt, now);
                return;
            }
            int animation = Integer.parseInt(part[0]);
            if (animation < 0 || animation >= this.names.length) return;
            float speed = Float.parseFloat(part[2]);
            long since = arrived ? Math.max(1L, ${level}.getGameTime() - Long.parseLong(part[1])) : 1L;
            float length = this.loops[animation] || this.holds[animation] ? Float.POSITIVE_INFINITY : this.lengths[animation] * 20.0F / speed;
            this.layers.add(new Layer(animation, speed, now - (int) Math.min(since, 72000000L), arrived ? now - (int) Math.min(since, 72000000L) : now, length, Float.parseFloat(part[3]), Float.parseFloat(part[4]), Boolean.parseBoolean(part[5])));
        }

        /** The layers to draw, each over the one before. */
        public java.util.List<Layer> layers() {
            return this.layers;
        }
    }

    private static final class Moment {
        final double second;
        final Runnable work;

        Moment(double second, Runnable work) {
            this.second = second;
            this.work = work;
        }
    }

    /** An animation a client draws; ages are the entity's ticks, with the part of the tick when drawing. */
    public static final class Layer {
        public final int index;
        /** Takes over the bones it moves instead of adding to them. */
        public final boolean over;
        private final float speed;
        private final int start;
        /** When it began to come in here: for a watcher now, though the animation is a tick in, so nothing jumps. */
        private final int shown;
        private final float length;
        private final float blendIn;
        private final float blendOut;
        private int stoppedAt = Integer.MAX_VALUE;

        Layer(int index, float speed, int start, int shown, float length, float blendIn, float blendOut, boolean over) {
            this.index = index;
            this.speed = speed;
            this.start = start;
            this.shown = shown;
            this.length = length;
            this.blendIn = blendIn;
            this.blendOut = blendOut;
            this.over = over;
        }

        float end() {
            return Math.min(this.start + this.length, (float) this.stoppedAt);
        }

        public float seconds(float age) {
            return Math.max(0.0F, age - this.start) / 20.0F * this.speed;
        }

        /** How far it has come in, 0 to 1. */
        public float in(float age) {
            return this.blendIn <= 0.0F ? 1.0F : smooth((age - this.shown) / this.blendIn);
        }

        /** Its share now: coming in after its start, going out after its end. */
        public float weight(float age) {
            float past = age - this.end();
            float out = past <= 0.0F ? 1.0F : this.blendOut <= 0.0F ? 0.0F : 1.0F - smooth(past / this.blendOut);
            return this.in(age) * out;
        }

        private static float smooth(float x) {
            float t = Math.max(0.0F, Math.min(1.0F, x));
            return t * t * (3.0F - 2.0F * t);
        }
    }
}
`,
  };
}
