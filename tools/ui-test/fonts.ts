/**
 * Q359: fonts, in en and tr, dark and light. On a copy of examples/hello with a GUI (a label without a font, a label
 * naming a font the project lacks): Resources > Fonts imports the test TrueType font and the bitmap font
 * (tools/codegen-test/fonts, dialogs mocked), the preview draws the selected font (ink on its canvas), a setting saves
 * to fonts.json; the GUI editor's font picker lists Default, minecraft:alt and both fonts, picking one saves the widget's
 * font, shows a sample line and redraws the label on the canvas in it (another width than the default font's, its tall glyphs not clipped); the
 * Problems panel lists the label whose font is missing. Screenshots in design/359/.
 *   npm run build:app && node tools/ui-test/fonts.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, evidence, exampleProject, REPO, run, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";
import { DOTS, FONTS_DIR, SLANT } from "../codegen-test/fonts/fixture.ts";

const inkOf = (app: App, selector: string) => app.eval<number>(`(() => {
  const c = document.querySelector(${JSON.stringify(selector)});
  if (!c || !c.width) return 0;
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
  return n;
})()`);

for (const language of ["en", "tr"]) {
  for (const theme of ["dark", "light"] as const) {
    const S = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${language}.json`), "utf8")) as Record<string, string>;
    const project = exampleProject();
    addElement(project, "gui", "fontgui", { type: 0, width: 176, height: 90, components: [
      { kind: "label", name: "dots", x: 8, y: 8, text: "Dotted Font 123", color: "#404040" },
      { kind: "label", name: "lost", x: 8, y: 40, text: "Lost font", color: "#404040", font: "gone_font" },
    ] });
    const tag = `${language}-${theme}`;
    await run(async (app) => {
      await app.waitFor(`document.querySelector(".tile")`, 60000);
      // Resources > Fonts: empty, then the import of the shown tab brings both fonts in.
      await app.click(".rtab", S["section.resources"]);
      await app.click(".ltab", S["resources.tab.fonts"]);
      await app.waitFor(`document.body.textContent.includes(${JSON.stringify(S["files.empty.font"])})`);
      await app.mockDialogs({ open: [join(FONTS_DIR, `${DOTS}.ttf`), join(FONTS_DIR, `${SLANT}.png`)] });
      await app.click(".abtn", S["files.import.font"]);
      await app.waitFor(`document.querySelector('tr[data-key="fonts/${SLANT}.png"]')`);
      assert(await app.eval<boolean>(`!!document.querySelector('tr[data-key="fonts/${DOTS}.ttf"]')`), "both fonts are listed");

      // The preview draws the TrueType font; its size saves to fonts.json.
      await app.click(`tr[data-key="fonts/${DOTS}.ttf"]`);
      const drawer = await app.eval<boolean>(`!!document.querySelector(".fontpreview")`);
      if (!drawer) await app.click(".abtn", S["dock.details"]);
      await app.waitFor(`document.querySelector('.fontpreview[data-loaded="1"]')`, 15000);
      await app.sleep(300);
      const ink = await inkOf(app, ".fontpreview canvas");
      assert(ink > 100, `the preview draws the font: ${ink} inked pixels`);
      await app.setField(S["font.size"], "18");
      await app.sleep(600);
      const stored = JSON.parse(readFileSync(join(project, "fonts.json"), "utf8"));
      assert(stored[DOTS]?.size === 18, `size saved: ${JSON.stringify(stored)}`);
      await app.shot(evidence(`design/359/fonts-ttf-${tag}.png`));
      await app.click(`tr[data-key="fonts/${SLANT}.png"]`);
      await app.waitFor(`document.querySelector('.fontpreview[data-font="${SLANT}"][data-loaded="1"]')`, 15000);
      assert(await app.eval<boolean>(`document.body.textContent.includes(${JSON.stringify(S["font.ascent"])})`), "a bitmap font shows its height and ascent");
      await app.shot(evidence(`design/359/fonts-bitmap-${tag}.png`));

      // GUI editor: the picker, the saved font, the canvas redrawn in it.
      await app.click(".rtab", S["section.elements"]);
      await app.waitFor(`document.querySelector(".tile")`);
      await app.click(".tile", "fontgui", { double: true });
      await app.waitFor(`document.querySelector(".guistage .gwidget.k-label")`);
      const before = await app.eval<number>(`document.querySelector('.guistage .gwidget.k-label canvas').width`);
      await app.click(".guistage .gwidget", "Dotted Font 123");
      await app.waitFor(`document.querySelector(".guiform select.fontpick")`);
      const options = await app.eval<string[]>(`[...document.querySelector(".guiform select.fontpick").options].map((o) => o.value)`);
      assert(JSON.stringify(options) === JSON.stringify(["", "minecraft:alt", DOTS, SLANT]), `picker choices: ${JSON.stringify(options)}`);
      await app.setValue(".guiform select.fontpick", DOTS);
      await app.waitFor(`document.querySelector(".guiform .fontsample canvas")`, 15000);
      await app.sleep(800);
      const saved = JSON.parse(readFileSync(join(project, "elements", "guis", "fontgui.json"), "utf8")).components[0];
      assert(saved.font === DOTS, `the widget's font is saved: ${JSON.stringify(saved)}`);
      const after = await app.eval<number>(`document.querySelector('.guistage .gwidget.k-label canvas').width`);
      assert(after !== before && (await inkOf(app, ".guistage .gwidget.k-label canvas")) > 50, `the label is redrawn in the font: width ${before} -> ${after}`);
      // Size 18 reaches above the 9-pixel line: the canvas grows upward, the line stays at the widget's top, nothing is clipped.
      const grown = await app.eval<string>(`(() => {
        const span = document.querySelector('.guistage .gwidget.k-label .gtext'), c = span.querySelector('canvas');
        const top = (e) => Math.round(e.getBoundingClientRect().top);
        return [getComputedStyle(span).overflow, top(c) < top(span) - 1, Math.abs(top(span) - top(span.parentElement)) <= 1].join(" ");
      })()`);
      assert(grown === "visible true true", `the label's glyphs above its line are shown, the line in place: ${grown}`);
      await app.shot(evidence(`design/359/gui-picker-${tag}.png`));

      // Problems: the label naming a font the project lacks.
      await app.click(".sitem", language === "en" ? "problem" : "sorun");
      const message = S["check.fontMissing"].replace("{font}", "gone_font");
      await app.waitFor(`[...document.querySelectorAll(".problems li")].some((li) => li.textContent.includes(${JSON.stringify(message)}))`);
      await app.shot(evidence(`design/359/problems-${tag}.png`));
    }, { project, theme, language });
    console.log(`ok ${tag}`);
  }
}
console.log("PASS");
