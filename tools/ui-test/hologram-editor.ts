/**
 * Q288: a hologram is designed in the app like a bubble. New element > Hologram creates one with a text line; its editor
 * shows a live canvas (the lines over a block, or over a head) that follows the form, and the shared show / hide timeline
 * (Q228) plays its transitions by the shared rule. The element is saved, a designed hologram with an icon and an item
 * line is drawn, and a procedure's Holograms category leads with "place hologram", whose list holds the holograms.
 * English and Turkish, dark and light; screenshots go to design/288/. usage: node tools/ui-test/hologram-editor.ts
 * (after npm run build:app)
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, launchApp, type App, evidence } from "./cdp.ts";
import { addElement } from "./fixtures.ts";
import { hologramLayout } from "../../src/elements/hologramLayout.ts";
import { timelineAt } from "../../src/elements/transitions.ts";

const OUT = evidence("design/288");
mkdirSync(OUT, { recursive: true });
const trTypes = JSON.parse(readFileSync("config/element-types/tr.json", "utf8")).hologram as { name: string; fields: Record<string, { label: string }> };
const enType = JSON.parse(readFileSync("element-types/hologram/type.json", "utf8")) as { name: string; pages: { groups: { fields: { key: string; label: string; fields?: { key: string; label: string }[] }[] }[] }[] };
const enLabels = Object.fromEntries(enType.pages.flatMap((p) => p.groups.flatMap((g) => g.fields.flatMap((f) => [[f.key, f.label], ...(f.fields ?? []).map((s) => [`${f.key}.${s.key}`, s.label])]))));
const en = JSON.parse(readFileSync("config/ui-strings/en.json", "utf8")) as Record<string, string>;
const tr = JSON.parse(readFileSync("config/ui-strings/tr.json", "utf8")) as Record<string, string>;
const trBlocks = JSON.parse(readFileSync("config/procedure-blocks/tr.json", "utf8")) as { categories: Record<string, string> };

const SHOP = {
  lines: [{ kind: "text", text: "Ruby shop", icon: "", item: "minecraft:diamond", size: 16 }, { kind: "icon", text: "", icon: "textures/ruby.png", item: "minecraft:diamond", size: 16 },
    { kind: "item", text: "", icon: "", item: "minecraft:diamond", size: 20 }, { kind: "text", text: "Open", icon: "", item: "minecraft:diamond", size: 16 }],
  textColor: "#ffd24a", textShadow: true, scale: 1.5, facing: "vertical", offset: 0.5,
};

function makeProject(): string {
  const project = exampleProject();
  addElement(project, "procedure", "main", { program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }] }] } });
  addElement(project, "hologram", "shop_sign", SHOP);
  return project;
}

const CANVAS = `document.querySelector(".bubblepreview canvas")`;
const picture = (app: App) => app.eval<string>(`${CANVAS}.toDataURL()`);
const layout = (app: App) => app.eval<ReturnType<typeof hologramLayout>>(`JSON.parse(${CANVAS}.dataset.layout)`);
const boxes = (app: App) => app.eval<{ top: number; bottom: number; baseTop: number; liftBlocks: number }>(`JSON.parse(${CANVAS}.dataset.boxes)`);
const saved = (project: string, id: string) => JSON.parse(readFileSync(join(project, "elements", "holograms", `${id}.json`), "utf8")) as Record<string, unknown>;
const WS = `document.querySelector(".blocklyhost").blocklyWorkspace`;

async function waitSaved(app: App, project: string, id: string, pick: (e: Record<string, unknown>) => unknown, value: unknown) {
  for (let i = 0; i < 50 && JSON.stringify(pick(saved(project, id))) !== JSON.stringify(value); i++) await app.sleep(100);
  assert(JSON.stringify(pick(saved(project, id))) === JSON.stringify(value), `saved ${JSON.stringify(pick(saved(project, id)))}, expected ${JSON.stringify(value)}`);
}

for (const language of ["en", "tr"] as const) {
  const label = (key: string) => (language === "en" ? enLabels[key] : trTypes.fields[key].label);
  const typeName = language === "en" ? enType.name : trTypes.name;
  const ui = language === "en" ? en : tr;
  const project = makeProject();
  const app = await launchApp({ project, language, width: 1440, height: 900 });
  try {
    await app.waitFor(`document.querySelector(".tile")`);
    // New element > Hologram.
    await app.click(".ctxlead .abtn.primary");
    await app.waitFor(`document.querySelector(".addpop")`);
    await app.setValue(".addpop .popsearch input", typeName);
    await app.sleep(200);
    assert(await app.eval<boolean>(`!![...document.querySelectorAll(".addpop .ptype")].find((b) => b.querySelector(".pname").textContent === ${JSON.stringify(typeName)} && !b.disabled)`), `${language}: ${typeName} is in New element`);
    await app.eval(`[...document.querySelectorAll(".addpop .ptype")].find((b) => b.querySelector(".pname").textContent === ${JSON.stringify(typeName)}).click()`);
    await app.waitFor(`document.querySelector(".popform input")`);
    await app.setValue(".popform input", "board");
    await app.key("Enter");
    await app.waitFor(`document.querySelector('[data-testid="hologram-preview"]')`, 15000);
    await app.sleep(500);

    // The canvas follows the form: the new hologram's text line, then a changed text and size.
    const first = await layout(app);
    assert(first.lines.length === 1 && first.lines[0].kind === "text" && first.lines[0].text === "Hologram", `${language}: a new hologram has one text line ${JSON.stringify(first.lines)}`);
    const before = await picture(app);
    await app.setField(label("lines.text"), "Welcome");
    await app.sleep(300);
    assert(await picture(app) !== before, `${language}: the changed text redraws the canvas`);
    await waitSaved(app, project, "board", (e) => (e.lines as { text: string }[])[0].text, "Welcome");
    const small = await boxes(app);
    await app.setField(label("scale"), "2");
    await waitSaved(app, project, "board", (e) => e.scale, 2);
    await app.sleep(300);
    const big = await boxes(app);
    assert(big.bottom - big.top > small.bottom - small.top, `${language}: a bigger scale draws the lines bigger ${JSON.stringify(small)} -> ${JSON.stringify(big)}`);
    assert(Math.abs(big.liftBlocks - 0.25) < 0.01, `${language}: the lines sit the offset (0.25 blocks) over the block: ${big.liftBlocks}`);
    // Over an entity: the head is smaller than the block, so the lines sit lower on the canvas.
    await app.click('[data-testid="hologram-on-entity"]');
    await app.sleep(300);
    assert((await boxes(app)).baseTop !== big.baseTop, `${language}: "above an entity" draws a head instead of the block`);
    await app.click('[data-testid="hologram-on-entity"]');
    await app.sleep(300);

    // Q228 timeline: the defaults fade in and out over 10 ticks, the canvas follows the shared rule.
    const TIMELINE = `document.querySelector('[data-testid="hologram-timeline"]')`;
    const lengths = await app.eval<Record<string, number>>(`JSON.parse(${TIMELINE}.dataset.lengths)`);
    assert(JSON.stringify(lengths) === JSON.stringify({ appear: 10, hold: 40, disappear: 10, total: 60 }), `${language}: timeline lengths ${JSON.stringify(lengths)}`);
    const timing = { ...hologramLayout(saved(project, "board")).timing, active: 50 };
    const scrub = async (age: number) => {
      await app.eval(`(() => { const e = document.querySelector('[data-testid="hologram-scrub"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, ${age}); e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      await app.sleep(250);
      return app.eval<{ alpha: number; scale: number; offset: number; phase: string }>(`JSON.parse(${CANVAS}.dataset.state)`);
    };
    for (const [age, phase] of [[3, "appear"], [20, "hold"], [55, "disappear"], [60, "gone"]] as const) {
      const state = await scrub(age);
      const expected = timelineAt(timing, age);
      assert(state.phase === phase && expected.phase === phase, `${language}: tick ${age} is in ${phase}, the canvas says ${state.phase}`);
      assert(Math.abs(state.alpha - expected.state.alpha) < 0.02, `${language}: tick ${age} alpha ${state.alpha} follows the shared rule ${expected.state.alpha}`);
    }
    await scrub(3);
    for (const theme of ["dark", "light"] as const) {
      await app.setTheme(theme);
      await app.sleep(400);
      await app.shot(`${OUT}/editor-${language}-${theme}-appear.png`);
    }
    await app.setTheme("dark");

    // The designed hologram: text, an icon, an item and text, drawn with the item shown while visible.
    await app.click(".ctxbar [data-crumb=section]");
    await app.waitFor(`document.querySelector(".tile")`);
    await app.click(".tile", "shop_sign", { double: true });
    await app.waitFor(`document.querySelector('[data-testid="hologram-preview"]')`, 15000);
    await app.sleep(800);
    const shop = await layout(app);
    assert(JSON.stringify(shop.lines.map((l) => [l.kind, l.top, l.height])) === JSON.stringify(hologramLayout(SHOP).lines.map((l) => [l.kind, l.top, l.height])), `${language}: the designed lines ${JSON.stringify(shop.lines)}`);
    for (const theme of ["dark", "light"] as const) {
      await app.setTheme(theme);
      await app.sleep(500);
      await app.shot(`${OUT}/editor-${language}-${theme}.png`);
    }
    await app.setTheme("dark");

    // A procedure: the Holograms category leads with place hologram; its list holds both holograms.
    await app.click(".ctxbar [data-crumb=section]");
    await app.waitFor(`document.querySelector(".tile")`);
    await app.click(".tile", "main", { double: true });
    await app.waitFor(`document.querySelector(".blocklyhost")?.dataset.blocks`);
    const list = await app.eval<string[]>(`[...document.querySelectorAll("#ref-hologram_element option")].map((o) => o.value)`);
    assert(list.includes("board") && list.includes("shop_sign"), `${language}: the hologram list holds board and shop_sign: ${list}`);
    await app.click(".blocklyToolboxCategory", language === "en" ? "Holograms" : trBlocks.categories.holograms);
    await app.sleep(400);
    const types = await app.eval<string[]>(`${WS}.getToolbox().getFlyout().getWorkspace().getTopBlocks(true).map((b) => b.type)`);
    assert(JSON.stringify(types) === JSON.stringify(["hologram_place", "hologram_attach", "hologram_set_line", "hologram_remove"]), `${language}: the Holograms category: ${types}`);
    for (const theme of ["dark", "light"] as const) {
      await app.setTheme(theme);
      await app.sleep(500);
      // The theme change closes the flyout: open the category again for the picture.
      await app.click(".blocklyToolboxCategory", language === "en" ? "Holograms" : trBlocks.categories.holograms);
      await app.sleep(400);
      await app.shot(`${OUT}/procedure-${language}-${theme}.png`);
    }
  } finally {
    await app.close();
  }
}
console.log("PASS hologram-editor");
