import type { Element } from "../../elements/model.ts";
import { idClass, idExpr, list, qualify, str } from "../java.ts";
import { buildWarning, procedureBuild } from "../procedures.ts";
import type { ElementContext, GenEnv, JavaSourceFile, TypeModule } from "../typeModule.ts";
import { registryGet } from "../../procedures/nbt.ts";

/**
 * Machine recipes (Q438): one datapack recipe type "<modid>:machine" and its serializer on every engine, one JSON file
 * per element (data/<modid>/recipe(s)/<id>.json):
 *   { "type": "<modid>:machine", "machine": "grinder", "time": 100, "energy": 2000,
 *     "inputs":  [{ "item": "minecraft:iron_ore" | "#c:ores/iron", "count": 1 }],
 *     "outputs": [{ "item": "mod:iron_dust", "count": 2, "chance": 1.0 }] }
 * The recipe is a special one (no recipe book entry, no crafting grid). <pkg>.procedures.MachineRecipes holds the recipe
 * class, the serializer, its registration and the lookup the recipe_find procedure blocks call: the recipes of a machine
 * are read from the game's recipe manager, so a datapack can add or replace them and /reload picks them up. The class is
 * written whenever a machine recipe exists and when a procedure uses one of the recipe_find blocks (see generate.ts).
 */

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};

function element(recipe: Element, env: GenEnv): ElementContext {
  const machine = str(recipe.machine).trim();
  const inputs = list<Record<string, unknown>>(recipe.inputs).filter((r) => str(r.item))
    .map((r) => ({ item: qualify(env, str(r.item)), count: clamp(r.count, 1, 64, 1) }));
  const outputs = list<Record<string, unknown>>(recipe.outputs).filter((r) => str(r.item))
    .map((r) => ({ item: qualify(env, str(r.item).replace(/^#/, "")), count: clamp(r.count, 1, 64, 1), chance: clamp(r.chance, 1, 100, 100) / 100 }));
  const problem = !machine ? "has no machine" : !inputs.length ? "has no inputs" : !outputs.length ? "has no outputs" : "";
  if (problem) buildWarning(env, `machine_recipe/${recipe.id}: ${problem}; it is left out`);
  const json = {
    type: `${env.modId}:machine`, machine, inputs, outputs,
    time: clamp(recipe.time, 0, 1_000_000, 0), energy: recipe.usesEnergy === true ? clamp(recipe.energy, 0, 2_000_000_000, 0) : 0,
  };
  return { files: problem ? [] : [{ path: `data/${env.modId}/${env.mc === "1.16.5" ? "recipes" : "recipe"}/${recipe.id}.json`, json: JSON.stringify(json, null, 2) }] };
}

/** The generated class every machine recipe procedure block goes through. */
export const machineRecipesPath = (env: GenEnv) => `${env.project.mod.package.replaceAll(".", "/")}/procedures/MachineRecipes.java`;

/** What the lookup methods (find, output, number) do on every version; `all(level)` is the recipes of the type. */
const LOOKUP = (L: string, S: string, random: string) => `
    /** What a machine's recipe did with the stacks it was given: the recipe and, per given stack, the count of the input it fills. */
    public static final class Found {
        public final MachineRecipe recipe;
        public final int[] uses;

        Found(MachineRecipe recipe, int[] uses) {
            this.recipe = recipe;
            this.uses = uses;
        }
    }

    /** The recipe the machine runs for these stacks (empty ones are left out; every given stack must fill one input), or null. */
    public static Found find(${L} level, String machine, ${S}... stacks) {
        java.util.List<${S}> given = new java.util.ArrayList<>();
        for (${S} stack : stacks) if (stack != null && !stack.isEmpty()) given.add(stack);
        if (level == null || machine == null || given.isEmpty()) return null;
        for (MachineRecipe recipe : all(level)) {
            if (!recipe.machine.equals(machine)) continue;
            int[] assigned = recipe.assign(given);
            if (assigned == null) continue;
            int[] uses = new int[assigned.length];
            for (int i = 0; i < uses.length; i++) uses[i] = recipe.inputs.get(assigned[i]).count;
            return new Found(recipe, uses);
        }
        return null;
    }

    /** An output of the machine's recipe (a copy); with \`roll\` it is only given when its chance comes up. Empty without a recipe or output. */
    public static ${S} output(${L} level, String machine, ${S} a, ${S} b, int index, boolean roll) {
        Found found = find(level, machine, a, b);
        if (found == null || index < 0 || index >= found.recipe.outputs.size()) return ${S}.EMPTY;
        Output out = found.recipe.outputs.get(index);
        if (roll && ${random} >= out.chance) return ${S}.EMPTY;
        return out.stack();
    }

    /** A number of the machine's recipe: time, energy, outputs (how many), uses_first / uses_second (the count the first / second given stack uses). 0 without a recipe. */
    public static double number(${L} level, String machine, ${S} a, ${S} b, String what) {
        Found found = find(level, machine, a, b);
        if (found == null) return 0;
        switch (what) {
            case "time": return found.recipe.time;
            case "energy": return found.recipe.energy;
            case "outputs": return found.recipe.outputs.size();
            case "uses_first": return found.uses.length > 0 ? found.uses[0] : 0;
            case "uses_second": return found.uses.length > 1 ? found.uses[1] : 0;
            default: return 0;
        }
    }`;

/** The matching shared by the recipe classes: every given stack fills a distinct input, and every input is filled. */
const ASSIGN = (S: string) => `
        /** For each given stack the index of the input it fills, or null when the stacks are not exactly this recipe's inputs. */
        public int[] assign(java.util.List<${S}> given) {
            if (given.size() != inputs.size()) return null;
            int[] result = new int[given.size()];
            return fill(given, 0, new boolean[inputs.size()], result) ? result : null;
        }

        private boolean fill(java.util.List<${S}> given, int at, boolean[] used, int[] result) {
            if (at == given.size()) return true;
            for (int i = 0; i < inputs.size(); i++) {
                if (used[i] || !inputs.get(i).matches(given.get(at))) continue;
                used[i] = true;
                result[at] = i;
                if (fill(given, at + 1, used, result)) return true;
                used[i] = false;
            }
            return false;
        }`;

/** 1.16.5 (Java 8): classes, IRecipe / IRecipeSerializer with Gson and PacketBuffer, the type through IRecipeType.register. */
function legacySource(env: GenEnv, pkg: string): string {
  const S = "net.minecraft.item.ItemStack";
  const RL = "net.minecraft.util.ResourceLocation";
  const type = `${env.modId}:machine`;
  return `package ${pkg}.procedures;

/** Generated by MCEdge (Q438). Machine recipes: the "${type}" recipe type, its serializer and the lookup of the recipe_find blocks. */
public final class MachineRecipes {
    private MachineRecipes() {}

    public static final class Input {
        public final String item;
        public final int count;

        public Input(String item, int count) {
            this.item = item;
            this.count = count;
        }

        /** An item id or "#tag" with at least this many in the stack. */
        public boolean matches(${S} stack) {
            if (stack.isEmpty() || stack.getCount() < count) return false;
            if (item.startsWith("#")) return net.minecraft.tags.ItemTags.getAllTags().getTagOrEmpty(new ${RL}(item.substring(1))).contains(stack.getItem());
            return String.valueOf(stack.getItem().getRegistryName()).equals(item.indexOf(':') < 0 ? "minecraft:" + item : item);
        }
    }

    public static final class Output {
        public final String item;
        public final int count;
        public final float chance;

        public Output(String item, int count, float chance) {
            this.item = item;
            this.count = count;
            this.chance = chance;
        }

        public ${S} stack() {
            return new ${S}(net.minecraftforge.registries.ForgeRegistries.ITEMS.getValue(new ${RL}(item)), Math.max(1, count));
        }
    }

    public static final class MachineRecipe implements net.minecraft.item.crafting.IRecipe<net.minecraft.inventory.IInventory> {
        public final ${RL} id;
        public final String machine;
        public final java.util.List<Input> inputs;
        public final java.util.List<Output> outputs;
        public final int time;
        public final int energy;

        public MachineRecipe(${RL} id, String machine, java.util.List<Input> inputs, java.util.List<Output> outputs, int time, int energy) {
            this.id = id;
            this.machine = machine;
            this.inputs = inputs;
            this.outputs = outputs;
            this.time = time;
            this.energy = energy;
        }
${ASSIGN(S)}

        public boolean matches(net.minecraft.inventory.IInventory inventory, net.minecraft.world.World world) {
            java.util.List<${S}> given = new java.util.ArrayList<>();
            for (int i = 0; i < inventory.getContainerSize(); i++) if (!inventory.getItem(i).isEmpty()) given.add(inventory.getItem(i));
            return assign(given) != null;
        }

        public ${S} assemble(net.minecraft.inventory.IInventory inventory) {
            return getResultItem();
        }

        public boolean canCraftInDimensions(int width, int height) {
            return false;
        }

        public ${S} getResultItem() {
            return outputs.isEmpty() ? ${S}.EMPTY : outputs.get(0).stack();
        }

        public ${RL} getId() {
            return id;
        }

        public net.minecraft.item.crafting.IRecipeSerializer<?> getSerializer() {
            return SERIALIZER;
        }

        public net.minecraft.item.crafting.IRecipeType<?> getType() {
            return TYPE;
        }

        /** Not a crafting recipe: no recipe book entry. */
        public boolean isSpecial() {
            return true;
        }
    }

    public static final class Serializer extends net.minecraftforge.registries.ForgeRegistryEntry<net.minecraft.item.crafting.IRecipeSerializer<?>> implements net.minecraft.item.crafting.IRecipeSerializer<MachineRecipe> {
        public MachineRecipe fromJson(${RL} id, com.google.gson.JsonObject json) {
            java.util.List<Input> inputs = new java.util.ArrayList<>();
            for (com.google.gson.JsonElement element : json.getAsJsonArray("inputs")) {
                com.google.gson.JsonObject row = element.getAsJsonObject();
                inputs.add(new Input(row.get("item").getAsString(), row.has("count") ? row.get("count").getAsInt() : 1));
            }
            java.util.List<Output> outputs = new java.util.ArrayList<>();
            for (com.google.gson.JsonElement element : json.getAsJsonArray("outputs")) {
                com.google.gson.JsonObject row = element.getAsJsonObject();
                outputs.add(new Output(row.get("item").getAsString(), row.has("count") ? row.get("count").getAsInt() : 1, row.has("chance") ? row.get("chance").getAsFloat() : 1.0F));
            }
            return new MachineRecipe(id, json.get("machine").getAsString(), inputs, outputs, json.has("time") ? json.get("time").getAsInt() : 0, json.has("energy") ? json.get("energy").getAsInt() : 0);
        }

        public MachineRecipe fromNetwork(${RL} id, net.minecraft.network.PacketBuffer buf) {
            String machine = buf.readUtf();
            java.util.List<Input> inputs = new java.util.ArrayList<>();
            for (int i = buf.readVarInt(); i > 0; i--) inputs.add(new Input(buf.readUtf(), buf.readVarInt()));
            java.util.List<Output> outputs = new java.util.ArrayList<>();
            for (int i = buf.readVarInt(); i > 0; i--) outputs.add(new Output(buf.readUtf(), buf.readVarInt(), buf.readFloat()));
            return new MachineRecipe(id, machine, inputs, outputs, buf.readVarInt(), buf.readVarInt());
        }

        public void toNetwork(net.minecraft.network.PacketBuffer buf, MachineRecipe recipe) {
            buf.writeUtf(recipe.machine);
            buf.writeVarInt(recipe.inputs.size());
            for (Input in : recipe.inputs) {
                buf.writeUtf(in.item);
                buf.writeVarInt(in.count);
            }
            buf.writeVarInt(recipe.outputs.size());
            for (Output out : recipe.outputs) {
                buf.writeUtf(out.item);
                buf.writeVarInt(out.count);
                buf.writeFloat(out.chance);
            }
            buf.writeVarInt(recipe.time);
            buf.writeVarInt(recipe.energy);
        }
    }

    public static final net.minecraft.item.crafting.IRecipeType<MachineRecipe> TYPE = net.minecraft.item.crafting.IRecipeType.register(${JSON.stringify(type)});
    public static final Serializer SERIALIZER = new Serializer();
    private static final net.minecraftforge.registries.DeferredRegister<net.minecraft.item.crafting.IRecipeSerializer<?>> SERIALIZERS = net.minecraftforge.registries.DeferredRegister.create(net.minecraftforge.registries.ForgeRegistries.RECIPE_SERIALIZERS, ${JSON.stringify(env.modId)});

    static {
        SERIALIZERS.register("machine", () -> SERIALIZER);
    }

    /** Registers the serializer on the mod event bus. */
    public static void init(net.minecraftforge.eventbus.api.IEventBus modBus) {
        SERIALIZERS.register(modBus);
    }

    private static java.util.List<MachineRecipe> all(net.minecraft.world.World level) {
        return level.getRecipeManager().getAllRecipesFor(TYPE);
    }
${LOOKUP("net.minecraft.world.World", S, "level.getRandom().nextFloat()")}
}
`;
}

/** 1.21.5 and 26.3: records, MapCodec / StreamCodec, the recipe manager's recipe map; the versions differ in a few signatures. */
function modernSource(env: GenEnv, pkg: string): string {
  const v26 = env.mc === "26.3";
  const S = "net.minecraft.world.item.ItemStack";
  const ID = idClass(env);
  const id = idExpr(env, `${env.modId}:machine`);
  const I = "net.minecraft.world.item.crafting";
  const codec = "com.mojang.serialization.Codec";
  const rcb = "com.mojang.serialization.codecs.RecordCodecBuilder";
  const buf = "net.minecraft.network.RegistryFriendlyByteBuf";
  const items = "net.minecraft.core.registries.BuiltInRegistries.ITEM";
  const neo = env.loader === "neoforge";
  const serializer = v26
    ? `new ${I}.RecipeSerializer<>(CODEC, STREAM_CODEC)`
    : `new ${I}.RecipeSerializer<MachineRecipe>() {
        public com.mojang.serialization.MapCodec<MachineRecipe> codec() {
            return CODEC;
        }

        public net.minecraft.network.codec.StreamCodec<${buf}, MachineRecipe> streamCodec() {
            return STREAM_CODEC;
        }
    }`;
  const registration = neo
    ? `    private static final net.neoforged.neoforge.registries.DeferredRegister<${I}.RecipeType<?>> TYPES = net.neoforged.neoforge.registries.DeferredRegister.create(net.minecraft.core.registries.Registries.RECIPE_TYPE, ${JSON.stringify(env.modId)});
    private static final net.neoforged.neoforge.registries.DeferredRegister<${I}.RecipeSerializer<?>> SERIALIZERS = net.neoforged.neoforge.registries.DeferredRegister.create(net.minecraft.core.registries.Registries.RECIPE_SERIALIZER, ${JSON.stringify(env.modId)});

    static {
        TYPES.register("machine", () -> TYPE);
        SERIALIZERS.register("machine", () -> SERIALIZER);
    }

    /** Registers the recipe type and serializer on the mod event bus. */
    public static void init(net.neoforged.bus.api.IEventBus modBus) {
        TYPES.register(modBus);
        SERIALIZERS.register(modBus);
    }`
    : `    /** Registers the recipe type and serializer; the class loads when the mod initializes. */
    public static void init() {
        net.minecraft.core.Registry.register(net.minecraft.core.registries.BuiltInRegistries.RECIPE_TYPE, ID, TYPE);
        net.minecraft.core.Registry.register(net.minecraft.core.registries.BuiltInRegistries.RECIPE_SERIALIZER, ID, SERIALIZER);
    }`;
  return `package ${pkg}.procedures;

/** Generated by MCEdge (Q438). Machine recipes: the "${env.modId}:machine" recipe type, its serializer and the lookup of the recipe_find blocks. */
public final class MachineRecipes {
    private MachineRecipes() {}

    static final ${ID} ID = ${id};

    /** One input: an item id or "#tag", and how many of it a run uses. */
    public static final class Input {
        public final String item;
        public final int count;

        public Input(String item, int count) {
            this.item = item;
            this.count = count;
        }

        static final ${codec}<Input> CODEC = ${rcb}.create(i -> i.group(
            ${codec}.STRING.fieldOf("item").forGetter(in -> in.item),
            ${codec}.INT.optionalFieldOf("count", 1).forGetter(in -> in.count)).apply(i, Input::new));

        /** An item id or "#tag" with at least this many in the stack. */
        public boolean matches(${S} stack) {
            if (stack.isEmpty() || stack.getCount() < count) return false;
            if (item.startsWith("#")) return stack.is(net.minecraft.tags.TagKey.create(net.minecraft.core.registries.Registries.ITEM, ${ID}.parse(item.substring(1))));
            return ${items}.getKey(stack.getItem()).toString().equals(item.indexOf(':') < 0 ? "minecraft:" + item : item);
        }
    }

    /** One output: an item id, a count and the chance (0 to 1) a procedure rolls for it. */
    public static final class Output {
        public final String item;
        public final int count;
        public final float chance;

        public Output(String item, int count, float chance) {
            this.item = item;
            this.count = count;
            this.chance = chance;
        }

        static final ${codec}<Output> CODEC = ${rcb}.create(i -> i.group(
            ${codec}.STRING.fieldOf("item").forGetter(out -> out.item),
            ${codec}.INT.optionalFieldOf("count", 1).forGetter(out -> out.count),
            ${codec}.FLOAT.optionalFieldOf("chance", 1.0F).forGetter(out -> out.chance)).apply(i, Output::new));

        public ${S} stack() {
            return new ${S}(${items}.${registryGet(env.mc)}(${ID}.parse(item)), Math.max(1, count));
        }
    }

    /** The recipe's input as the recipe manager sees it: the stacks a machine holds. */
    public static final class Stacks implements ${I}.RecipeInput {
        private final java.util.List<${S}> items;

        public Stacks(java.util.List<${S}> items) {
            this.items = items;
        }

        public ${S} getItem(int index) {
            return items.get(index);
        }

        public int size() {
            return items.size();
        }
    }

    public static final class MachineRecipe implements ${I}.Recipe<Stacks> {
        public final String machine;
        public final java.util.List<Input> inputs;
        public final java.util.List<Output> outputs;
        public final int time;
        public final int energy;

        public MachineRecipe(String machine, java.util.List<Input> inputs, java.util.List<Output> outputs, int time, int energy) {
            this.machine = machine;
            this.inputs = inputs;
            this.outputs = outputs;
            this.time = time;
            this.energy = energy;
        }
${ASSIGN(S)}

        public boolean matches(Stacks input, net.minecraft.world.level.Level level) {
            java.util.List<${S}> given = new java.util.ArrayList<>();
            for (${S} stack : input.items) if (!stack.isEmpty()) given.add(stack);
            return assign(given) != null;
        }

        public ${S} assemble(Stacks input${v26 ? "" : ", net.minecraft.core.HolderLookup.Provider registries"}) {
            return outputs.isEmpty() ? ${S}.EMPTY : outputs.get(0).stack();
        }

        /** Not a crafting recipe: no recipe book entry. */
        public boolean isSpecial() {
            return true;
        }

        public boolean showNotification() {
            return false;
        }

        public String group() {
            return "";
        }

        public ${I}.RecipeSerializer<? extends ${I}.Recipe<Stacks>> getSerializer() {
            return SERIALIZER;
        }

        public ${I}.RecipeType<? extends ${I}.Recipe<Stacks>> getType() {
            return TYPE;
        }

${env.mc === "1.21.1" ? `        public boolean canCraftInDimensions(int width, int height) {
            return false;
        }

        public ${S} getResultItem(net.minecraft.core.HolderLookup.Provider registries) {
            return outputs.isEmpty() ? ${S}.EMPTY : outputs.get(0).stack();
        }` : `        public ${I}.PlacementInfo placementInfo() {
            return ${I}.PlacementInfo.NOT_PLACEABLE;
        }

        public ${I}.RecipeBookCategory recipeBookCategory() {
            return ${I}.RecipeBookCategories.CRAFTING_MISC;
        }`}
    }

    static final com.mojang.serialization.MapCodec<MachineRecipe> CODEC = ${rcb}.mapCodec(i -> i.group(
        ${codec}.STRING.fieldOf("machine").forGetter(r -> r.machine),
        Input.CODEC.listOf().fieldOf("inputs").forGetter(r -> r.inputs),
        Output.CODEC.listOf().fieldOf("outputs").forGetter(r -> r.outputs),
        ${codec}.INT.optionalFieldOf("time", 0).forGetter(r -> r.time),
        ${codec}.INT.optionalFieldOf("energy", 0).forGetter(r -> r.energy)).apply(i, MachineRecipe::new));

    static final net.minecraft.network.codec.StreamCodec<${buf}, MachineRecipe> STREAM_CODEC = net.minecraft.network.codec.StreamCodec.of(MachineRecipes::write, MachineRecipes::read);

    private static void write(${buf} buf, MachineRecipe recipe) {
        buf.writeUtf(recipe.machine);
        buf.writeVarInt(recipe.inputs.size());
        for (Input in : recipe.inputs) {
            buf.writeUtf(in.item);
            buf.writeVarInt(in.count);
        }
        buf.writeVarInt(recipe.outputs.size());
        for (Output out : recipe.outputs) {
            buf.writeUtf(out.item);
            buf.writeVarInt(out.count);
            buf.writeFloat(out.chance);
        }
        buf.writeVarInt(recipe.time);
        buf.writeVarInt(recipe.energy);
    }

    private static MachineRecipe read(${buf} buf) {
        String machine = buf.readUtf();
        java.util.List<Input> inputs = new java.util.ArrayList<>();
        for (int i = buf.readVarInt(); i > 0; i--) inputs.add(new Input(buf.readUtf(), buf.readVarInt()));
        java.util.List<Output> outputs = new java.util.ArrayList<>();
        for (int i = buf.readVarInt(); i > 0; i--) outputs.add(new Output(buf.readUtf(), buf.readVarInt(), buf.readFloat()));
        return new MachineRecipe(machine, inputs, outputs, buf.readVarInt(), buf.readVarInt());
    }

    public static final ${I}.RecipeType<MachineRecipe> TYPE = new ${I}.RecipeType<MachineRecipe>() {
        public String toString() {
            return ID.toString();
        }
    };
    public static final ${I}.RecipeSerializer<MachineRecipe> SERIALIZER = ${serializer};

${registration}

    /** Every machine recipe the server has loaded (none on a client: recipes are not sent to clients). */
    private static java.util.List<MachineRecipe> all(net.minecraft.world.level.Level level) {
        java.util.List<MachineRecipe> recipes = new java.util.ArrayList<>();
        if (!(level instanceof net.minecraft.server.level.ServerLevel server)) return recipes;
        for (${I}.RecipeHolder<?> holder : server.${env.mc === "1.21.1" ? "getRecipeManager" : "recipeAccess"}().getRecipes()) if (holder.value() instanceof MachineRecipe recipe) recipes.add(recipe);
        return recipes;
    }
${LOOKUP("net.minecraft.world.level.Level", S, "level.getRandom().nextFloat()")}
}
`;
}

/** The Java source of the recipe class of this engine. */
export function machineRecipesSource(env: GenEnv): JavaSourceFile {
  const pkg = env.project.mod.package;
  return { path: machineRecipesPath(env), code: env.mc === "1.16.5" ? legacySource(env, pkg) : modernSource(env, pkg) };
}

/** The statement registering the type and serializer (Forge and NeoForge have the mod event bus in scope). */
export const machineRecipesInit = (env: GenEnv) => `${env.project.mod.package}.procedures.MachineRecipes.init(${env.loader === "fabric" ? "" : "modBus"});`;

export default {
  element,
  runtime: (_recipes: ElementContext[], env: GenEnv) => ({ sources: [machineRecipesSource(env)], init: [machineRecipesInit(env)] }),
} satisfies TypeModule;

/** Whether a procedure uses a block that looks machine recipes up (their helpers call MachineRecipes). */
export const usesMachineRecipes = (env: GenEnv) => [...procedureBuild(env).compiled.values()].some((c) => c.helpers.has("recipeOutput") || c.helpers.has("recipeNumber"));
