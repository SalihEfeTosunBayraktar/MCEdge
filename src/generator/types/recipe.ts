import type { Element } from "../../elements/model.ts";
import { ingredientExpr, ingredientJson, itemExpr, itemPkg, list, qualify, resultJson, str } from "../java.ts";
import { parseItemRef } from "../../elements/itemData.ts";
import { itemRows } from "../itemTraits.ts";
import { buildWarning } from "../procedures.ts";
import { modClassName } from "../registries.ts";
import type { Context } from "../render.ts";
import type { ElementContext, GenEnv, JavaSourceFile, TypeModule } from "../typeModule.ts";

/** Cooking recipe types: JSON type and the element's input/result fields. */
const COOKING: Record<string, [string, string]> = {
  Smelting: ["smelting", "smelting"], Blasting: ["blasting", "blasting"], Smoking: ["smoking", "smoking"], "Campfire cooking": ["campfire_cooking", "campfireCooking"],
};

function element(recipe: Element, env: GenEnv): ElementContext {
  const legacy = env.mc === "1.16.5";
  const type = str(recipe.recipeType);
  const ns = recipe.namespace === "minecraft" ? "minecraft" : env.modId;
  const name = str(recipe.name) || recipe.id;
  const fullId = `${ns}:${name}`;
  const ing = (ref: unknown) => ingredientJson(env, str(ref));
  const group = str(recipe.group) ? { group: str(recipe.group) } : {};
  let json: Record<string, unknown> | undefined;

  if (type === "Crafting") {
    const slots = list<string>(recipe.recipeSlots);
    const result = resultJson(env, str(recipe.recipeReturnStack), Number(recipe.recipeRetstackSize));
    const category = legacy ? {} : { category: str(recipe.craftingBookCategory).toLowerCase() };
    if (recipe.recipeShapeless === true) {
      json = { type: "minecraft:crafting_shapeless", ...group, ...category, ingredients: slots.filter(Boolean).map(ing), result };
    } else {
      const grid = trimGrid(slots);
      const symbols = [...new Set(grid.flat().filter((slot) => slot !== ""))];
      const symbol = (slot: string) => (slot === "" ? " " : String.fromCharCode(65 + symbols.indexOf(slot)));
      json = {
        type: "minecraft:crafting_shaped", ...group, ...category,
        pattern: grid.map((row) => row.map(symbol).join("")),
        key: Object.fromEntries(symbols.map((slot) => [symbol(slot), ing(slot)])),
        result,
      };
    }
  } else if (COOKING[type]) {
    const [jsonType, field] = COOKING[type];
    const result = str(recipe[`${field}ReturnStack`]);
    json = {
      type: `minecraft:${jsonType}`, ...group,
      ...(legacy ? {} : { category: str(recipe.cookingBookCategory).toLowerCase() }),
      ingredient: ing(recipe[`${field}InputStack`]),
      result: legacy ? qualify(env, result) : resultJson(env, result),
      experience: Number(recipe.xpReward),
      cookingtime: Number(recipe.cookingTime),
    };
  } else if (type === "Stone cutting") {
    const result = str(recipe.stoneCuttingReturnStack);
    const count = Number(recipe.recipeRetstackSize);
    json = legacy
      ? { type: "minecraft:stonecutting", ingredient: ing(recipe.stoneCuttingInputStack), result: qualify(env, result), count }
      : { type: "minecraft:stonecutting", ingredient: ing(recipe.stoneCuttingInputStack), result: resultJson(env, result, count) };
  } else if (type === "Smithing") {
    // Template and addition are optional in smithing_transform; an empty list is not an ingredient the game decodes (on 1.21.1 it is, and both are required).
    const none = (key: string) => (env.mc === "1.21.1" ? { [key]: [] } : {});
    const template = str(recipe.smithingInputTemplateStack);
    const addition = str(recipe.smithingInputAdditionStack);
    json = legacy
      ? { type: "minecraft:smithing", base: ing(recipe.smithingInputStack), addition: ing(recipe.smithingInputAdditionStack), result: resultJson(env, str(recipe.smithingReturnStack)) }
      : {
        type: "minecraft:smithing_transform", ...(template ? { template: ing(template) } : none("template")),
        base: ing(recipe.smithingInputStack), ...(addition ? { addition: ing(addition) } : none("addition")), result: resultJson(env, str(recipe.smithingReturnStack)),
      };
  } else if (type === "Brewing" && env.mc === "26.3") {
    // 26.x brewing is data driven; earlier versions register it in code (global() below).
    json = {
      type: "minecraft:brewing",
      input: brewingInput(env, str(recipe.brewingInputStack)),
      reagent: { item: qualify(env, str(recipe.brewingIngredientStack)) },
      output: { id: qualify(env, str(recipe.brewingReturnStack)) },
    };
  }

  const mixins = type === "Brewing" && env.loader === "fabric" && env.mc.startsWith("1.21") ? fabricBrewingMixins(env) : [];
  const unlocking = itemRows(recipe.unlockingItems);
  const folder = legacy ? "recipes" : "recipe";
  return {
    datapack: json !== undefined,
    dataPath: `${ns}/${folder}/${name}`,
    json: JSON.stringify(json ?? {}, null, 2),
    hasUnlock: json !== undefined && unlocking.length > 0,
    advancementPath: `${ns}/${legacy ? "advancements" : "advancement"}/recipes/${name}`,
    advancementJson: JSON.stringify(unlockAdvancement(env, fullId, unlocking), null, 2),
    mixins,
  };
}

/** 26.x brewing input: an item predicate, which can require the bottle's potion type. */
function brewingInput(env: GenEnv, ref: string): unknown {
  const { item, potion } = parseItemRef(ref);
  return potion === undefined ? { item: qualify(env, item) } : { item: qualify(env, item), potion_contents: { potions: qualify(env, potion) } };
}

/** The recipe book unlocks the recipe once the player holds any of the items. */
function unlockAdvancement(env: GenEnv, recipeId: string, items: string[]): unknown {
  const legacy = env.mc === "1.16.5";
  // 26.x renamed the recipe_unlocked condition to "recipes".
  const criteria: Record<string, unknown> = { has_the_recipe: { trigger: "minecraft:recipe_unlocked", conditions: { [env.mc === "26.3" ? "recipes" : "recipe"]: recipeId } } };
  items.forEach((ref, i) => {
    const id = qualify(env, ref);
    const predicate = legacy ? (id.startsWith("#") ? { tag: id.slice(1) } : { item: id }) : { items: id };
    criteria[`has_item_${i}`] = { trigger: "minecraft:inventory_changed", conditions: { items: [predicate] } };
  });
  return { parent: "minecraft:recipes/root", criteria, requirements: [Object.keys(criteria)], rewards: { recipes: [recipeId] } };
}

/** Drops empty outer rows and columns so the recipe works anywhere in the crafting grid. */
export function trimGrid(pattern: string[]): string[][] {
  const rows = [0, 1, 2].map((r) => pattern.slice(r * 3, r * 3 + 3));
  const used = (cells: string[]) => cells.some((slot) => slot !== "");
  const usedRows = [0, 1, 2].filter((r) => used(rows[r]));
  const usedCols = [0, 1, 2].filter((c) => used(rows.map((row) => row[c])));
  if (!usedRows.length) return [];
  return rows
    .slice(usedRows[0], usedRows[usedRows.length - 1] + 1)
    .map((row) => row.slice(usedCols[0], usedCols[usedCols.length - 1] + 1));
}

/** Input, reagent and output Java expressions of the code-registered brewing recipes (before 26.x). */
function brewingArgs(recipes: ElementContext[], env: GenEnv): string[] {
  return recipes.filter((r) => r.recipeType === "Brewing").map((r) => {
    const input = parseItemRef(str(r.brewingInputStack));
    if (input.potion !== undefined) buildWarning(env, `recipe/${r.id}: brewing on ${env.engine.id} cannot require the bottle's potion type (${input.potion}); any ${input.item} is accepted`);
    const out = `new ${itemPkg(env)}.ItemStack(${itemExpr(env, str(r.brewingReturnStack))})`;
    return `${ingredientExpr(env, input.item)}, ${ingredientExpr(env, str(r.brewingIngredientStack))}, ${out}`;
  });
}

/** Brewing before 26.x is registered from code: Forge's registry on 1.16.5, NeoForge's event on 1.21.5. */
function brewingCode(recipes: ElementContext[], env: GenEnv): string {
  if (env.mc === "26.3" || env.loader === "fabric") return "";
  const lines = brewingArgs(recipes, env).map((args) => env.mc === "1.16.5"
    ? `            net.minecraftforge.common.brewing.BrewingRecipeRegistry.addRecipe(${args});`
    : `            event.getBuilder().addRecipe(${args});`);
  if (!lines.length) return "";
  return env.mc === "1.16.5"
    ? `        modBus.addListener((net.minecraftforge.fml.event.lifecycle.FMLCommonSetupEvent event) -> event.enqueueWork(() -> {\n${lines.join("\n")}\n        }));\n`
    : `        net.neoforged.neoforge.common.NeoForge.EVENT_BUS.addListener((net.neoforged.neoforge.event.brewing.RegisterBrewingRecipesEvent event) -> {\n${lines.join("\n")}\n        });\n`;
}

/**
 * Fabric 1.21.5 (Q308): vanilla brewing knows potion mixes only and Fabric API's builder takes potion items only, so the
 * mod's recipes (any item in, any item out, like NeoForge's) live in <Mod>Brewing and mixins ask it first: the stand's
 * reagent and bottle slots (players and hoppers), whether it can brew, and what it brews.
 */
const brewingClass = (env: GenEnv) => `${env.project.mod.package}.init.${modClassName(env)}Brewing`;

function fabricBrewingSource(recipes: ElementContext[], env: GenEnv): JavaSourceFile {
  const cls = `${modClassName(env)}Brewing`;
  const S = "net.minecraft.world.item.ItemStack";
  const I = "net.minecraft.world.item.crafting.Ingredient";
  const pkg = `${env.project.mod.package}.init`;
  const code = `package ${pkg};

/** Generated by MCEdge: the mod's brewing recipes, asked by the brewing mixins before vanilla's potion mixes. */
public final class ${cls} {
    private record Mix(${I} input, ${I} reagent, ${S} output) {}

    /** Built on first use, after the items are registered. */
    private static final class Mixes {
        static final java.util.List<Mix> ALL = java.util.List.of(
${brewingArgs(recipes, env).map((args) => `                new Mix(${args})`).join(",\n")});
    }

    private ${cls}() {}

    public static boolean isInput(${S} stack) {
        for (Mix mix : Mixes.ALL) if (mix.input().test(stack)) return true;
        return false;
    }

    public static boolean isReagent(${S} stack) {
        for (Mix mix : Mixes.ALL) if (mix.reagent().test(stack)) return true;
        return false;
    }

    /** What brewing the input with the reagent makes, or null when no recipe of the mod matches. */
    public static ${S} mix(${S} reagent, ${S} input) {
        for (Mix mix : Mixes.ALL) if (mix.input().test(input) && mix.reagent().test(reagent)) return mix.output().copy();
        return null;
    }
}
`;
  return { path: `${pkg.replaceAll(".", "/")}/${cls}.java`, code };
}

function fabricBrewingMixins(env: GenEnv): { id: string; code: string }[] {
  const m = "org.spongepowered.asm.mixin";
  const S = "net.minecraft.world.item.ItemStack";
  const D = "Lnet/minecraft/world/item/ItemStack;";
  const R = (type: string) => `${m}.injection.callback.CallbackInfoReturnable<${type}>`;
  const brewing = brewingClass(env);
  const at = `at = @${m}.injection.At("HEAD"), cancellable = true`;
  const mixin = (target: string, id: string, body: string) => ({ id, code: `package ${env.project.mod.package}.mixin;

/** Generated by MCEdge. The mod's brewing recipes (${brewing}). */
@${m}.Mixin(${target})
public abstract class ${id} {
${body}}
` });
  return [
    mixin("net.minecraft.world.item.alchemy.PotionBrewing.class", "BrewingMixesMixin", `    @${m}.injection.Inject(method = "isIngredient(${D})Z", ${at})
    private void ${env.modId}$isIngredient(${S} stack, ${R("Boolean")} result) {
        if (${brewing}.isReagent(stack)) result.setReturnValue(true);
    }

    @${m}.injection.Inject(method = "hasMix(${D}${D})Z", ${at})
    private void ${env.modId}$hasMix(${S} input, ${S} reagent, ${R("Boolean")} result) {
        if (${brewing}.mix(reagent, input) != null) result.setReturnValue(true);
    }

    @${m}.injection.Inject(method = "mix(${D}${D})${D}", ${at})
    private void ${env.modId}$mix(${S} reagent, ${S} input, ${R(S)} result) {
        ${S} output = ${brewing}.mix(reagent, input);
        if (output != null) result.setReturnValue(output);
    }
`),
    mixin(`targets = "net.minecraft.world.inventory.BrewingStandMenu$PotionSlot"`, "BrewingBottleSlotMixin", `    @${m}.injection.Inject(method = "mayPlaceItem(${D})Z", ${at})
    private static void ${env.modId}$mayPlaceItem(${S} stack, ${R("Boolean")} result) {
        if (${brewing}.isInput(stack)) result.setReturnValue(true);
    }
`),
    mixin("net.minecraft.world.level.block.entity.BrewingStandBlockEntity.class", "BrewingStandInputMixin", `    @${m}.injection.Inject(method = "canPlaceItem(I${D})Z", ${at})
    private void ${env.modId}$canPlaceItem(int slot, ${S} stack, ${R("Boolean")} result) {
        if (slot < 3 && ${brewing}.isInput(stack)) result.setReturnValue(((net.minecraft.world.level.block.entity.BrewingStandBlockEntity) (Object) this).getItem(slot).isEmpty());
    }
`),
  ];
}

export default {
  element,
  global: (recipes: ElementContext[], env: GenEnv): Context => ({ brewingCode: brewingCode(recipes, env) }),
  runtime: (recipes: ElementContext[], env: GenEnv) =>
    env.loader === "fabric" && env.mc.startsWith("1.21") && recipes.some((r) => r.recipeType === "Brewing") ? { sources: [fabricBrewingSource(recipes, env)] } : {},
} satisfies TypeModule;
