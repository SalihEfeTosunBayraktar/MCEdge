/**
 * Q359: a copy of examples/hello with the two test fonts (make-fonts.py, LICENSE.txt) imported as fonts/mcedge_dots.ttf
 * (size 18, oversample 4) and fonts/mcedge_slant.png, and texts in them: a GUI (labels in each font and in the game's
 * minecraft:alt, a plain label, a label naming a font the project lacks, a button), an overlay, a toast, a hologram and a
 * bubble, and a procedure showing those three (so their renderers are generated). The example's mod dependencies are
 * dropped, so a Gradle build needs no other mod. Used by fonts-check.ts, the fonts UI test and fontshot/run.ts.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exampleProject } from "../../ui-test/cdp.ts";
import { addElement } from "../../ui-test/fixtures.ts";

export const FONTS_DIR = import.meta.dirname;
export const DOTS = "mcedge_dots", SLANT = "mcedge_slant";

export const FONT_GUI = {
  type: 0, width: 176, height: 166, renderBgLayer: true,
  components: [
    { kind: "label", name: "dots", x: 8, y: 8, text: "Dotted Font 123", color: "#404040", font: DOTS },
    { kind: "label", name: "slant", x: 8, y: 34, text: "Slanted bitmap", color: "#404040", font: SLANT },
    { kind: "label", name: "alt", x: 8, y: 50, text: "Enchanting", color: "#404040", font: "minecraft:alt" },
    { kind: "label", name: "plain", x: 8, y: 64, text: "Default font", color: "#404040" },
    { kind: "label", name: "gone", x: 8, y: 78, text: "Missing font", color: "#404040", font: "no_such_font" },
    { kind: "button", name: "btn", x: 8, y: 96, width: 120, height: 20, text: "Dotted button", font: DOTS },
  ],
};

export const FONT_HUD = {
  anchor: "top_left",
  components: [
    { kind: "label", name: "hud_dots", x: 6, y: 40, text: "HUD Dotted 42", color: "#FFFFFF", font: DOTS },
    { kind: "label", name: "hud_slant", x: 6, y: 66, text: "HUD slanted", color: "#FFFF55", font: SLANT },
  ],
};

/** Puts the test fonts into a project's fonts/ with their settings. */
export function addTestFonts(project: string): void {
  mkdirSync(join(project, "fonts"), { recursive: true });
  copyFileSync(join(FONTS_DIR, `${DOTS}.ttf`), join(project, "fonts", `${DOTS}.ttf`));
  copyFileSync(join(FONTS_DIR, `${SLANT}.png`), join(project, "fonts", `${SLANT}.png`));
  writeFileSync(join(project, "fonts.json"), `${JSON.stringify({ [DOTS]: { size: 18, oversample: 4, shift: [0, 0], skip: "", height: 8, ascent: 7 } }, null, 2)}\n`);
}

export function fontProject(): string {
  const project = exampleProject();
  addTestFonts(project);
  addElement(project, "gui", "fontgui", FONT_GUI);
  addElement(project, "overlay", "fonthud", FONT_HUD);
  addElement(project, "toast", "fonttoast", { title: "Dotted toast", text: "Toast body text", font: DOTS });
  addElement(project, "hologram", "fontholo", { lines: [{ kind: "text", text: "Slanted hologram" }], font: SLANT });
  addElement(project, "bubble", "fontbubble", { caption: "Dotted caption", captionFont: DOTS });
  const entity = { block: "dep_entity", fields: { dep: "entity" } };
  addElement(project, "procedure", "font_texts", { title: "Font texts", returnType: "none", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [
    { block: "start" },
    { block: "toast_show", fields: { toast: "fonttoast" }, inputs: { entity, title: "", text: "" } },
    { block: "hologram_place", fields: { hologram: "fontholo" }, inputs: { name: "font", x: 0, y: 100, z: 0, duration: 0 } },
    { block: "bubble_show", fields: { bubble: "fontbubble" }, inputs: { entity, caption: "", duration: -1 } },
  ] }] } });
  const config = join(project, "mcedge.json");
  const json = JSON.parse(readFileSync(config, "utf8"));
  json.mod.dependencies = [];
  writeFileSync(config, `${JSON.stringify(json, null, 2)}
`);
  return project;
}
