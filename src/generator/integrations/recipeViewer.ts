import { join } from "node:path";
import { layoutOf, preview, type Pixels } from "../../elements/guiDesign.ts";
import type { Element } from "../../elements/model.ts";
import { idExpr, itemExpr, jstr, list, pascal, str } from "../java.ts";
import { readPngFile, writePng } from "../png.ts";
import { buildWarning } from "../procedures.ts";
import { modClassName } from "../registries.ts";
import { imageStates, stateDraw, stateTextures, type GuiWidget } from "../types/gui.ts";
import type { GenEnv, JavaSourceFile } from "../typeModule.ts";

/**
 * Recipe viewer integration (KUYRUK 101, config/integrations/recipe_viewer.json): every block with `rvCategory` is a
 * machine with its own recipe category in JEI (Forge 1.16.5: JEI 7; NeoForge 1.21.1 / 1.21.5 / 26.3: JEI 19 / 21 / 31) or REI
 * (Fabric 1.21.5 / 26.3), the block and `rvCatalysts` as its crafting stations, `rvRecipes` as its recipes: inputs, an
 * arrow, outputs, and the time and energy under them. The plugin is found by JEI's @JeiPlugin annotation or REI's
 * rei_client entrypoint, so the mod runs without the other mod installed.
 *
 * Q353: a machine whose block has a GUI (`guiBoundTo`) draws its page with that GUI instead (guiPage below): the GUI's
 * background cropped to the recipe slots and progress widgets, the stacks in the GUI's own slots and its progress
 * widgets animated over the recipe's time. Slots by role, in slot id order:
 *   - outputs: the GUI's slots marked `output`; without any, the block's `inventoryOutSlotIDs`;
 *   - inputs: of the other slots, the block's `inventoryInSlotIDs`; without any, all of them;
 *   - locked slots are never used. Recipe input i goes to input slot i, output j to output slot j.
 * A machine whose recipes need more inputs or outputs than these slots keeps the plain page.
 * Progress widgets are the GUI's percent state images (`stateValue` "percent"): in game a procedure gives the percent,
 * here it runs from the first state to the last over the recipe's time (200 ticks, the furnace's, when the time is 0),
 * on JEI's tick timer (IGuiHelper.createTickTimer) or, in REI, the game clock. They draw with the GUI screen's own code
 * and textures (stateDraw, stateTextures). The rest of the background is baked into one texture,
 * textures/gui/recipe_viewer/<block>.png, by the GUI picture the editor previews (guiDesign.preview): the panel, the
 * slot frames and the images (the first state or frame of animated or state images); labels and controls are left out.
 */
interface Stack {
  item: string;
  count: number;
}
type Recipe = { inputs: Stack[]; outputs: Stack[]; time: number; energy: number };
interface Machine {
  id: string;
  title: string;
  icon: string;
  catalysts: string[];
  recipes: Recipe[];
  inputs: number;
  outputs: number;
  gui?: GuiPage;
}
/** Q353: a machine's page drawn with its GUI; positions are relative to the crop's top left corner. */
interface GuiPage {
  /** Baked background under textures/ (no .png), its size and bytes. */
  texture: string;
  width: number;
  height: number;
  png: Buffer;
  /** Slot frames (18 x 18) of recipe inputs and outputs, in recipe order. */
  inputs: { x: number; y: number }[];
  outputs: { x: number; y: number }[];
  progress: { widget: GuiWidget; drawn: ReturnType<typeof stateTextures>["drawn"]; x: number; y: number; count: number }[];
}

const SLOT = 18;
const ARROW = 28;
/** Q353: GUI pixels kept around the recipe slots and progress widgets; a recipe time of 0 animates over this many ticks. */
const GUI_MARGIN = 4;
const DEFAULT_TIME = 200;

const num = (value: unknown, fallback = 0) => (Number.isFinite(Number(value)) && value !== "" && value !== undefined && value !== null ? Math.round(Number(value)) : fallback);
const isProgress = (w: GuiWidget) => w.kind === "state_image" && w.stateValue === "percent" && imageStates(w).some((s) => str(s.image));

/** Q353: the page of a machine drawn with its block's GUI, or undefined for the plain page (see the comment above). */
function guiPage(env: GenEnv, block: Element, recipes: Recipe[]): GuiPage | undefined {
  const gui = (env.generated.gui ?? []).find((g: Element) => g.id === str(block.guiBoundTo));
  if (!gui || block.hasInventory !== true) return undefined;
  const widgets = list<GuiWidget>(gui.components);
  const slots = widgets.filter((w) => w.kind === "slot" && w.locked !== true).sort((a, b) => num(a.id) - num(b.id));
  const ids = (key: string) => new Set(list<Record<string, unknown>>(block[key]).map((r) => num(r.slot, -1)));
  const marked = slots.filter((s) => s.output === true);
  const outIds = ids("inventoryOutSlotIDs"), inIds = ids("inventoryInSlotIDs");
  const outputs = marked.length ? marked : slots.filter((s) => outIds.has(num(s.id)));
  const others = slots.filter((s) => !outputs.includes(s));
  const inputs = inIds.size ? others.filter((s) => inIds.has(num(s.id))) : others;
  if (!inputs.length && !outputs.length) return undefined;
  if (recipes.some((r) => r.inputs.length > inputs.length || r.outputs.length > outputs.length)) return undefined;
  const progress = widgets.map((w, index) => ({ w, index })).filter(({ w }) => isProgress(w));
  const W = num(gui.width, 176), H = num(gui.height, 166);
  const boxes = [...inputs, ...outputs].map((s) => ({ x: num(s.x), y: num(s.y), w: SLOT, h: SLOT }))
    .concat(progress.map(({ w }) => ({ x: num(w.x), y: num(w.y), w: num(w.width, 16), h: num(w.height, 16) })));
  const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
  const x0 = clamp(Math.min(...boxes.map((b) => b.x)) - GUI_MARGIN, W), y0 = clamp(Math.min(...boxes.map((b) => b.y)) - GUI_MARGIN, H);
  const x1 = clamp(Math.max(...boxes.map((b) => b.x + b.w)) + GUI_MARGIN, W), y1 = clamp(Math.max(...boxes.map((b) => b.y + b.h)) + GUI_MARGIN, H);
  if (x1 <= x0 || y1 <= y0) return undefined;
  // The GUI as the editor previews it, without labels, controls, the player inventory and the animated progress widgets.
  const layout = layoutOf("gui", gui);
  const keep = (w: GuiWidget) => w.kind === "slot" || (w.kind === "image" && !!str(w.image)) || (w.kind === "state_image" && !isProgress(w) && imageStates(w).some((s) => str(s.image)));
  const load = (path: string): Pixels | undefined => {
    try {
      return readPngFile(join(env.projectDir, path));
    } catch {
      return undefined;
    }
  };
  const picture = preview({ ...layout, widgets: layout.widgets.filter((w) => keep(w as unknown as GuiWidget)), inventory: [] }, load, { scale: 1 });
  const margin = (picture.width - layout.width) / 2;
  const width = x1 - x0, height = y1 - y0;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) data.set(picture.data.subarray(((margin + y0 + y) * picture.width + margin + x0) * 4, ((margin + y0 + y) * picture.width + margin + x1) * 4), y * width * 4);
  const at = (s: GuiWidget) => ({ x: num(s.x) - x0, y: num(s.y) - y0 });
  return {
    texture: `gui/recipe_viewer/${block.id}`,
    width,
    height,
    png: writePng({ width, height, data }),
    inputs: inputs.map(at),
    outputs: outputs.map(at),
    progress: progress.map(({ w, index }) => ({ widget: { ...w, restartAnimation: false }, drawn: stateTextures(env.projectDir, w, String(gui.id), index).drawn, ...at(w), count: imageStates(w).length })),
  };
}

/**
 * Q438: the machine_recipe elements of a machine block, the same data recipe_find reads, shown on its page. A recipe whose
 * input is an item tag is left out (the page draws plain item stacks), with a build warning.
 */
function machineRecipes(env: GenEnv, block: Element, stacks: (rows: unknown) => Stack[]): Recipe[] {
  const names = [String(block.id), `${env.modId}:${block.id}`];
  return (env.generated.machine_recipe ?? []).filter((r: Element) => names.includes(str(r.machine).trim())).flatMap((r: Element) => {
    if (list<Record<string, unknown>>(r.inputs).some((input) => str(input.item).startsWith("#"))) {
      buildWarning(env, `machine_recipe/${r.id}: an input is an item tag, which the recipe viewer page of ${block.id} cannot draw; the recipe is left out there`);
      return [];
    }
    const recipe = { inputs: stacks(r.inputs), outputs: stacks(r.outputs), time: Math.max(0, num(r.time)), energy: r.usesEnergy === true ? Math.max(0, num(r.energy)) : 0 };
    return recipe.inputs.length && recipe.outputs.length ? [recipe] : [];
  });
}

function machines(env: GenEnv): Machine[] {
  const stacks = (rows: unknown): Stack[] =>
    list<Record<string, unknown>>(rows).filter((r) => str(r.item)).map((r) => ({ item: str(r.item), count: Math.max(1, Math.min(64, Math.round(Number(r.count) || 1))) }));
  return (env.generated.block ?? []).filter((b: Element) => b.rvCategory === true).map((b: Element) => {
    const recipes = list<Record<string, unknown>>(b.rvRecipes).map((r) => ({
      inputs: stacks(r.inputs), outputs: stacks(r.outputs), time: Math.max(0, Math.round(Number(r.time) || 0)), energy: Math.max(0, Math.round(Number(r.energy) || 0)),
    })).filter((r) => r.inputs.length || r.outputs.length);
    recipes.push(...machineRecipes(env, b, stacks));
    const gui = guiPage(env, b, recipes);
    return {
      id: b.id,
      title: str(b.rvTitle) || str(b.name) || b.id,
      icon: b.id,
      catalysts: list<Record<string, unknown>>(b.rvCatalysts).map((c) => str(c.item)).filter(Boolean),
      recipes,
      inputs: Math.max(1, ...recipes.map((r) => r.inputs.length)),
      outputs: Math.max(1, ...recipes.map((r) => r.outputs.length)),
      ...(gui ? { gui } : {}),
    };
  });
}

/** Java sources, Fabric entrypoints and baked GUI textures (Q353) of the integration on this engine; nothing without a machine. */
export function recipeViewerOutputs(env: GenEnv): { sources: JavaSourceFile[]; entrypoints: { name: string; classes: string }[]; images: { to: string; bytes: Buffer }[] } {
  const all = machines(env);
  if (!all.length) return { sources: [], entrypoints: [], images: [] };
  const images = all.flatMap((m) => (m.gui ? [{ to: m.gui.texture, bytes: m.gui.png }] : []));
  const pkg = `${env.project.mod.package}.integration`;
  const dir = pkg.replaceAll(".", "/");
  const legacy = env.mc === "1.16.5";
  const Stack = legacy ? "net.minecraft.item.ItemStack" : "net.minecraft.world.item.ItemStack";
  const recipeClass = `${modClassName(env)}MachineRecipe`;
  const stack = (s: Stack) => `new ${Stack}(${itemExpr(env, s.item)}, ${s.count})`;
  const recipeSource: JavaSourceFile = {
    path: `${dir}/${recipeClass}.java`,
    code: `package ${pkg};

/** Generated by MCEdge: one recipe of a machine shown in the recipe viewer. */
public class ${recipeClass} {
    public final java.util.List<${Stack}> inputs;
    public final java.util.List<${Stack}> outputs;
    public final int time;
    public final int energy;

    public ${recipeClass}(java.util.List<${Stack}> inputs, java.util.List<${Stack}> outputs, int time, int energy) {
        this.inputs = inputs;
        this.outputs = outputs;
        this.time = time;
        this.energy = energy;
    }

    /** "5.0 s, 200 FE": what the recipe takes, or empty. */
    public String info() {
        String text = this.time > 0 ? (this.time / 20.0) + " s" : "";
        if (this.energy > 0) text += (text.isEmpty() ? "" : ", ") + this.energy + " FE";
        return text;
    }
}
`,
  };
  const recipesOf = (m: Machine) => m.recipes.map((r) =>
    `new ${recipeClass}(java.util.Arrays.asList(${r.inputs.map(stack).join(", ")}), java.util.Arrays.asList(${r.outputs.map(stack).join(", ")}), ${r.time}, ${r.energy})`);
  const width = (m: Machine) => (m.gui ? m.gui.width : m.inputs * SLOT + ARROW + m.outputs * SLOT);
  const height = (m: Machine) => (m.gui ? m.gui.height : SLOT) + (m.recipes.some((r) => r.time || r.energy) ? 12 : 0);
  const outX = (m: Machine) => m.inputs * SLOT + ARROW;
  const cls = `${modClassName(env)}${env.loader === "fabric" ? "Rei" : "Jei"}Plugin`;
  const sources = [recipeSource];
  // Q353: a GUI machine's baked background, its slot table and its progress widgets drawn by the GUI screen's code.
  const guiTexture = (g: GuiPage) => idExpr(env, `${env.modId}:textures/${g.texture}.png`);
  const slotTable = (g: GuiPage) => `
        /** The GUI's recipe slots (frame corners), inputs and outputs in recipe order. */
        private static final int[][] INPUTS = {${g.inputs.map((p) => `{${p.x}, ${p.y}}`).join(", ")}};
        private static final int[][] OUTPUTS = {${g.outputs.map((p) => `{${p.x}, ${p.y}}`).join(", ")}};
`;
  const legacyBind = (id: string) => `net.minecraft.client.Minecraft.getInstance().getTextureManager().bind(${id});
                com.mojang.blaze3d.systems.RenderSystem.enableBlend();
                com.mojang.blaze3d.systems.RenderSystem.defaultBlendFunc();`;
  /** The progress widgets at `ox`/`oy` (Java prefixes, "" or "x + ") plus their own position, in the GUI screen's code. */
  const progressDraw = (g: GuiPage, ox: string, oy: string, state: (count: number) => string) =>
    g.progress.map((p) => stateDraw(env, p.widget, p.drawn, "progress", `${ox}${p.x}`, `${oy}${p.y}`, legacyBind, state(p.count))).filter(Boolean).map((l) => `        ${l}\n`).join("");
  /** JEI: a progress widget's state from JEI's tick timer, one timer per recipe time and state count. */
  const jeiProgress = `
        private final java.util.Map<Long, mezz.jei.api.gui.ITickTimer> timers = new java.util.HashMap<>();

        /** The state of a progress widget with \`count\` states: first to last over the recipe's time (${DEFAULT_TIME} ticks when unset). */
        private int progress(${recipeClass} recipe, int count) {
            int time = recipe.time > 0 ? recipe.time : ${DEFAULT_TIME};
            return this.timers.computeIfAbsent(((long) time << 16) | count, k -> this.guiHelper.createTickTimer(time, count - 1, false)).getValue();
        }
`;

  if (env.loader !== "fabric" && legacy) {
    // JEI 7 (1.16.5): categories by ResourceLocation uid, ingredients set before the layout.
    const uid = (m: Machine) => `new net.minecraft.util.ResourceLocation(${jstr(env.modId)}, ${jstr(m.id)})`;
    const categories = all.map((m) => `
    public static class ${pascal(m.id)}Category implements mezz.jei.api.recipe.category.IRecipeCategory<${recipeClass}> {
        private final mezz.jei.api.gui.drawable.IDrawable background;
        private final mezz.jei.api.gui.drawable.IDrawable icon;${m.gui ? `
        private final mezz.jei.api.gui.drawable.IDrawable gui;
        private final mezz.jei.api.helpers.IGuiHelper guiHelper;
${slotTable(m.gui)}${jeiProgress}` : ""}
        public ${pascal(m.id)}Category(mezz.jei.api.helpers.IGuiHelper guiHelper) {
            this.background = guiHelper.createBlankDrawable(${width(m)}, ${height(m)});
            this.icon = guiHelper.createDrawableIngredient(new ${Stack}(${itemExpr(env, m.icon)}));${m.gui ? `
            this.gui = guiHelper.drawableBuilder(${guiTexture(m.gui)}, 0, 0, ${m.gui.width}, ${m.gui.height}).setTextureSize(${m.gui.width}, ${m.gui.height}).build();
            this.guiHelper = guiHelper;` : ""}
        }

        @Override public net.minecraft.util.ResourceLocation getUid() { return ${uid(m)}; }
        @Override public Class<? extends ${recipeClass}> getRecipeClass() { return ${recipeClass}.class; }
        @Override public String getTitle() { return ${jstr(m.title)}; }
        @Override public mezz.jei.api.gui.drawable.IDrawable getBackground() { return this.background; }
        @Override public mezz.jei.api.gui.drawable.IDrawable getIcon() { return this.icon; }

        @Override
        public void setIngredients(${recipeClass} recipe, mezz.jei.api.ingredients.IIngredients ingredients) {
            ingredients.setInputs(mezz.jei.api.constants.VanillaTypes.ITEM, recipe.inputs);
            ingredients.setOutputs(mezz.jei.api.constants.VanillaTypes.ITEM, recipe.outputs);
        }

        @Override
        public void setRecipe(mezz.jei.api.gui.IRecipeLayout layout, ${recipeClass} recipe, mezz.jei.api.ingredients.IIngredients ingredients) {
            mezz.jei.api.gui.ingredient.IGuiItemStackGroup stacks = layout.getItemStacks();
            for (int i = 0; i < recipe.inputs.size(); i++) {
                stacks.init(i, true, ${m.gui ? "INPUTS[i][0], INPUTS[i][1]" : `i * ${SLOT}, 0`});
                stacks.set(i, recipe.inputs.get(i));
            }
            for (int i = 0; i < recipe.outputs.size(); i++) {
                stacks.init(100 + i, false, ${m.gui ? "OUTPUTS[i][0], OUTPUTS[i][1]" : `${outX(m)} + i * ${SLOT}, 0`});
                stacks.set(100 + i, recipe.outputs.get(i));
            }
        }

        @Override
        public void draw(${recipeClass} recipe, com.mojang.blaze3d.matrix.MatrixStack g, double mouseX, double mouseY) {
            net.minecraft.client.Minecraft mc = net.minecraft.client.Minecraft.getInstance();
${m.gui ? `            com.mojang.blaze3d.systems.RenderSystem.color4f(1.0F, 1.0F, 1.0F, 1.0F);
            this.gui.draw(g);
${progressDraw(m.gui, "", "", (count) => `this.progress(recipe, ${count})`).replaceAll(/^ {8}/gm, "            ")}            if (!recipe.info().isEmpty()) mc.font.draw(g, recipe.info(), 0, ${m.gui.height + 2}, 0xFF404040);`
    : `            mc.font.draw(g, "->", ${m.inputs * SLOT + 8}, 5, 0xFF404040);
            if (!recipe.info().isEmpty()) mc.font.draw(g, recipe.info(), 0, ${SLOT + 2}, 0xFF404040);`}
        }
    }`).join("\n");
    sources.push({
      path: `${dir}/${cls}.java`,
      code: `package ${pkg};

/** Generated by MCEdge: JEI plugin with a recipe category per machine block. */
@mezz.jei.api.JeiPlugin
public class ${cls} implements mezz.jei.api.IModPlugin {
    @Override
    public net.minecraft.util.ResourceLocation getPluginUid() {
        return new net.minecraft.util.ResourceLocation(${jstr(env.modId)}, "jei_plugin");
    }

    @Override
    public void registerCategories(mezz.jei.api.registration.IRecipeCategoryRegistration registration) {
        mezz.jei.api.helpers.IGuiHelper guiHelper = registration.getJeiHelpers().getGuiHelper();
${all.map((m) => `        registration.addRecipeCategories(new ${pascal(m.id)}Category(guiHelper));`).join("\n")}
    }

    @Override
    public void registerRecipes(mezz.jei.api.registration.IRecipeRegistration registration) {
${all.map((m) => `        registration.addRecipes(java.util.Arrays.asList(${recipesOf(m).join(", ")}), ${uid(m)});`).join("\n")}
    }

    @Override
    public void registerRecipeCatalysts(mezz.jei.api.registration.IRecipeCatalystRegistration registration) {
${all.flatMap((m) => [m.icon, ...m.catalysts].map((item) => `        registration.addRecipeCatalyst(new ${Stack}(${itemExpr(env, item)}), ${uid(m)});`)).join("\n")}
    }
${categories}
}
`,
    });
    return { sources, entrypoints: [], images };
  }

  if (env.loader !== "fabric") {
    // JEI 19 (1.21.1) / 21 (1.21.5) / 31 (26.3): RecipeType, from 21 on IRecipeType, a layout builder for the slots, crafting stations (no API marked for removal).
    const v26 = env.mc === "26.3";
    const RecipeType = env.mc === "1.21.1" ? "mezz.jei.api.recipe.RecipeType" : "mezz.jei.api.recipe.types.IRecipeType";
    // JEI 19 names these after stacks and catalysts.
    const add = env.mc === "1.21.1" ? "addItemStack" : "add";
    const station = (stack: string, recipeType: string) => (env.mc === "1.21.1" ? `addRecipeCatalyst(${stack}, ${recipeType})` : `addCraftingStation(${recipeType}, ${stack})`);
    const G = v26 ? "net.minecraft.client.gui.GuiGraphicsExtractor" : "net.minecraft.client.gui.GuiGraphics";
    const text = (t: string, x: number, y: number) => v26
      ? `g.text(net.minecraft.client.Minecraft.getInstance().font, ${t}, ${x}, ${y}, 0xFF404040, false);`
      : `g.drawString(net.minecraft.client.Minecraft.getInstance().font, ${t}, ${x}, ${y}, 0xFF404040, false);`;
    const RL = v26 ? "net.minecraft.resources.Identifier" : "net.minecraft.resources.ResourceLocation";
    const type = (m: Machine) => `${pascal(m.id).toUpperCase()}_TYPE`;
    const categories = all.map((m) => `
    public static class ${pascal(m.id)}Category implements mezz.jei.api.recipe.category.IRecipeCategory<${recipeClass}> {
        private final mezz.jei.api.gui.drawable.IDrawable icon;${m.gui ? `
        private final mezz.jei.api.gui.drawable.IDrawable gui;
        private final mezz.jei.api.helpers.IGuiHelper guiHelper;
${slotTable(m.gui)}${jeiProgress}` : "\n"}
        public ${pascal(m.id)}Category(mezz.jei.api.helpers.IGuiHelper guiHelper) {
            this.icon = guiHelper.createDrawableItemStack(new ${Stack}(${itemExpr(env, m.icon)}));${m.gui ? `
            this.gui = guiHelper.drawableBuilder(${guiTexture(m.gui)}, 0, 0, ${m.gui.width}, ${m.gui.height}).setTextureSize(${m.gui.width}, ${m.gui.height}).build();
            this.guiHelper = guiHelper;` : ""}
        }

        @Override public ${RecipeType}<${recipeClass}> getRecipeType() { return ${type(m)}; }
        @Override public net.minecraft.network.chat.Component getTitle() { return net.minecraft.network.chat.Component.literal(${jstr(m.title)}); }
        @Override public mezz.jei.api.gui.drawable.IDrawable getIcon() { return this.icon; }
        @Override public int getWidth() { return ${width(m)}; }
        @Override public int getHeight() { return ${height(m)}; }

        @Override
        public void setRecipe(mezz.jei.api.gui.builder.IRecipeLayoutBuilder builder, ${recipeClass} recipe, mezz.jei.api.recipe.IFocusGroup focuses) {
            for (int i = 0; i < recipe.inputs.size(); i++) builder.addSlot(mezz.jei.api.recipe.RecipeIngredientRole.INPUT, ${m.gui ? "INPUTS[i][0] + 1, INPUTS[i][1] + 1" : `i * ${SLOT} + 1, 1`}).${add}(recipe.inputs.get(i));
            for (int i = 0; i < recipe.outputs.size(); i++) builder.addSlot(mezz.jei.api.recipe.RecipeIngredientRole.OUTPUT, ${m.gui ? "OUTPUTS[i][0] + 1, OUTPUTS[i][1] + 1" : `${outX(m)} + i * ${SLOT} + 1, 1`}).${add}(recipe.outputs.get(i));
        }

        @Override
        public void draw(${recipeClass} recipe, mezz.jei.api.gui.ingredient.IRecipeSlotsView slots, ${G} g, double mouseX, double mouseY) {
${m.gui ? `            this.gui.draw(g);
${progressDraw(m.gui, "", "", (count) => `this.progress(recipe, ${count})`).replaceAll(/^ {8}/gm, "            ")}            if (!recipe.info().isEmpty()) ${text("recipe.info()", 0, m.gui.height + 2)}`
    : `            ${text('"->"', m.inputs * SLOT + 8, 5)}
            if (!recipe.info().isEmpty()) ${text("recipe.info()", 0, SLOT + 2)}`}
        }
    }`).join("\n");
    sources.push({
      path: `${dir}/${cls}.java`,
      code: `package ${pkg};

/** Generated by MCEdge: JEI plugin with a recipe category per machine block. */
@mezz.jei.api.JeiPlugin
public class ${cls} implements mezz.jei.api.IModPlugin {
${all.map((m) => `    public static final ${RecipeType}<${recipeClass}> ${type(m)} = ${RecipeType}.create(${jstr(env.modId)}, ${jstr(m.id)}, ${recipeClass}.class);`).join("\n")}

    @Override
    public ${RL} getPluginUid() {
        return ${RL}.fromNamespaceAndPath(${jstr(env.modId)}, "jei_plugin");
    }

    @Override
    public void registerCategories(mezz.jei.api.registration.IRecipeCategoryRegistration registration) {
        mezz.jei.api.helpers.IGuiHelper guiHelper = registration.getJeiHelpers().getGuiHelper();
${all.map((m) => `        registration.addRecipeCategories(new ${pascal(m.id)}Category(guiHelper));`).join("\n")}
    }

    @Override
    public void registerRecipes(mezz.jei.api.registration.IRecipeRegistration registration) {
${all.map((m) => `        registration.addRecipes(${type(m)}, java.util.Arrays.asList(${recipesOf(m).join(", ")}));`).join("\n")}
    }

    @Override
    public void registerRecipeCatalysts(mezz.jei.api.registration.IRecipeCatalystRegistration registration) {
${all.flatMap((m) => [m.icon, ...m.catalysts].map((item) => `        registration.${station(`new ${Stack}(${itemExpr(env, item)})`, type(m))};`)).join("\n")}
    }
${categories}
}
`,
    });
    return { sources, entrypoints: [], images };
  }

  // REI (Fabric 1.21.5 / 26.3): a display per recipe, a category drawn from REI's widgets.
  const display = (m: Machine) => `${pascal(m.id)}Display`;
  const id = (m: Machine) => `${pascal(m.id).toUpperCase()}_ID`;
  const recipes = (m: Machine) => `${pascal(m.id).toUpperCase()}_RECIPES`;
  const blocks = all.map((m) => `
    public static class ${display(m)} extends me.shedaniel.rei.api.common.display.basic.BasicDisplay {
        /** A display is saved and synced as the index of its recipe in ${recipes(m)}. */
        public static final me.shedaniel.rei.api.common.display.DisplaySerializer<${display(m)}> SERIALIZER = me.shedaniel.rei.api.common.display.DisplaySerializer.of(
            com.mojang.serialization.Codec.INT.fieldOf("recipe").xmap(${display(m)}::new, d -> d.index),
            net.minecraft.network.codec.ByteBufCodecs.VAR_INT.map(${display(m)}::new, d -> d.index).cast(), false);
        public final int index;
        public final ${recipeClass} recipe;

        public ${display(m)}(int index) {
            super(ingredients(${recipes(m)}.get(index).inputs), ingredients(${recipes(m)}.get(index).outputs));
            this.index = index;
            this.recipe = ${recipes(m)}.get(index);
        }

        @Override
        public me.shedaniel.rei.api.common.category.CategoryIdentifier<?> getCategoryIdentifier() {
            return ${id(m)};
        }

        @Override
        public me.shedaniel.rei.api.common.display.DisplaySerializer<? extends me.shedaniel.rei.api.common.display.Display> getSerializer() {
            return SERIALIZER;
        }
    }

    public static class ${pascal(m.id)}Category implements me.shedaniel.rei.api.client.registry.display.DisplayCategory<${display(m)}> {
        @Override public me.shedaniel.rei.api.common.category.CategoryIdentifier<? extends ${display(m)}> getCategoryIdentifier() { return ${id(m)}; }
        @Override public net.minecraft.network.chat.Component getTitle() { return net.minecraft.network.chat.Component.literal(${jstr(m.title)}); }
        @Override public me.shedaniel.rei.api.client.gui.Renderer getIcon() { return me.shedaniel.rei.api.common.util.EntryStacks.of(${itemExpr(env, m.icon)}); }
        @Override public int getDisplayHeight() { return ${height(m) + 16}; }
        @Override public int getDisplayWidth(${display(m)} display) { return ${width(m) + 16}; }
${m.gui ? slotTable(m.gui) : ""}
        @Override
        public java.util.List<me.shedaniel.rei.api.client.gui.widgets.Widget> setupDisplay(${display(m)} display, me.shedaniel.math.Rectangle bounds) {
            java.util.List<me.shedaniel.rei.api.client.gui.widgets.Widget> widgets = new java.util.ArrayList<>();
${m.gui ? `            int x = bounds.x + 8, y = bounds.y + 8;
            widgets.add(me.shedaniel.rei.api.client.gui.widgets.Widgets.createTexturedWidget(${guiTexture(m.gui)}, x, y, 0.0F, 0.0F, ${m.gui.width}, ${m.gui.height}, ${m.gui.width}, ${m.gui.height}));
            widgets.add(me.shedaniel.rei.api.client.gui.widgets.Widgets.createDrawableWidget((g, mouseX, mouseY, delta) -> {
${progressDraw(m.gui, "x + ", "y + ", (count) => `progress(display.recipe, ${count})`).replaceAll(/^ {8}/gm, "                ")}            }));
            for (int i = 0; i < display.getInputEntries().size(); i++)
                widgets.add(me.shedaniel.rei.api.client.gui.widgets.Widgets.createSlot(new me.shedaniel.math.Point(x + INPUTS[i][0] + 1, y + INPUTS[i][1] + 1)).disableBackground().entries(display.getInputEntries().get(i)).markInput());
            for (int i = 0; i < display.getOutputEntries().size(); i++)
                widgets.add(me.shedaniel.rei.api.client.gui.widgets.Widgets.createSlot(new me.shedaniel.math.Point(x + OUTPUTS[i][0] + 1, y + OUTPUTS[i][1] + 1)).disableBackground().entries(display.getOutputEntries().get(i)).markOutput());
            if (!display.recipe.info().isEmpty())
                widgets.add(me.shedaniel.rei.api.client.gui.widgets.Widgets.createLabel(new me.shedaniel.math.Point(x, y + ${m.gui.height + 2}), net.minecraft.network.chat.Component.literal(display.recipe.info())).leftAligned().noShadow().color(0xFF404040));`
    : `            widgets.add(me.shedaniel.rei.api.client.gui.widgets.Widgets.createRecipeBase(bounds));
            int x = bounds.x + 8, y = bounds.y + 8;
            for (int i = 0; i < display.getInputEntries().size(); i++)
                widgets.add(me.shedaniel.rei.api.client.gui.widgets.Widgets.createSlot(new me.shedaniel.math.Point(x + i * ${SLOT}, y)).entries(display.getInputEntries().get(i)).markInput());
            widgets.add(me.shedaniel.rei.api.client.gui.widgets.Widgets.createArrow(new me.shedaniel.math.Point(x + ${m.inputs * SLOT + 2}, y)));
            for (int i = 0; i < display.getOutputEntries().size(); i++)
                widgets.add(me.shedaniel.rei.api.client.gui.widgets.Widgets.createSlot(new me.shedaniel.math.Point(x + ${outX(m)} + i * ${SLOT}, y)).entries(display.getOutputEntries().get(i)).markOutput());
            if (!display.recipe.info().isEmpty())
                widgets.add(me.shedaniel.rei.api.client.gui.widgets.Widgets.createLabel(new me.shedaniel.math.Point(x, y + ${SLOT + 2}), net.minecraft.network.chat.Component.literal(display.recipe.info())).leftAligned().noShadow().color(0xFF404040));`}
            return widgets;
        }
    }`).join("\n");
  sources.push({
    path: `${dir}/${cls}.java`,
    code: `package ${pkg};

/** Generated by MCEdge: REI client plugin with a category per machine block (entrypoint rei_client). */
public class ${cls} implements me.shedaniel.rei.api.client.plugins.REIClientPlugin {
${all.map((m) => `    public static final me.shedaniel.rei.api.common.category.CategoryIdentifier<${display(m)}> ${id(m)} = me.shedaniel.rei.api.common.category.CategoryIdentifier.of(${jstr(env.modId)}, ${jstr(m.id)});\n    static final java.util.List<${recipeClass}> ${recipes(m)} = java.util.Arrays.asList(${recipesOf(m).join(", ")});`).join("\n")}

    static java.util.List<me.shedaniel.rei.api.common.entry.EntryIngredient> ingredients(java.util.List<${Stack}> stacks) {
        java.util.List<me.shedaniel.rei.api.common.entry.EntryIngredient> list = new java.util.ArrayList<>();
        for (${Stack} stack : stacks) list.add(me.shedaniel.rei.api.common.util.EntryIngredients.of(stack));
        return list;
    }
${all.some((m) => m.gui) ? `
    /** Q353: the state of a GUI progress widget with \`count\` states: first to last over the recipe's time (${DEFAULT_TIME} ticks when unset) on the game clock. */
    static int progress(${recipeClass} recipe, int count) {
        long cycle = (recipe.time > 0 ? recipe.time : ${DEFAULT_TIME}) * 50L;
        return (int) (System.currentTimeMillis() % cycle * count / cycle);
    }
` : ""}
    @Override
    public void registerCategories(me.shedaniel.rei.api.client.registry.category.CategoryRegistry registry) {
${all.map((m) => `        registry.add(new ${pascal(m.id)}Category());\n${[m.icon, ...m.catalysts].map((item) => `        registry.addWorkstations(${id(m)}, me.shedaniel.rei.api.common.util.EntryStacks.of(${itemExpr(env, item)}));`).join("\n")}`).join("\n")}
    }

    @Override
    public void registerDisplays(me.shedaniel.rei.api.client.registry.display.DisplayRegistry registry) {
${all.map((m) => `        for (int i = 0; i < ${recipes(m)}.size(); i++) registry.add(new ${display(m)}(i));`).join("\n")}
    }
${blocks}
}
`,
  });
  return { sources, entrypoints: [{ name: "rei_client", classes: JSON.stringify([`${pkg}.${cls}`]) }], images };
}
