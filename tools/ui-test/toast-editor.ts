/**
 * Q289: a toast is designed in the app like a bubble. New element > Toast creates one; its editor shows a live canvas
 * (its corner of the screen with the box, title and text) that follows the form, and the shared show / hide timeline
 * (Q228) plays its transitions by the shared rule. The element is saved, a designed toast with an icon in another corner
 * is drawn, and a procedure's Toasts category holds "show toast" and "show toast to all players", whose list holds the
 * toasts. English and Turkish, dark and light; screenshots go to design/289/. usage: node tools/ui-test/toast-editor.ts
 * (after npm run build:app)
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, launchApp, type App, evidence } from "./cdp.ts";
import { addElement } from "./fixtures.ts";
import { toastBox, toastLines, toastStyle, type ToastBox } from "../../src/elements/toastLayout.ts";
import { timelineAt } from "../../src/elements/transitions.ts";

const OUT = evidence("design/289");
mkdirSync(OUT, { recursive: true });
const trTypes = JSON.parse(readFileSync("config/element-types/tr.json", "utf8")).toast as { name: string; fields: Record<string, { label: string }> };
const enType = JSON.parse(readFileSync("element-types/toast/type.json", "utf8")) as { name: string; pages: { groups: { fields: { key: string; label: string }[] }[] }[] };
const enLabels = Object.fromEntries(enType.pages.flatMap((p) => p.groups.flatMap((g) => g.fields.map((f) => [f.key, f.label]))));
const en = JSON.parse(readFileSync("config/ui-strings/en.json", "utf8")) as Record<string, string>;
const tr = JSON.parse(readFileSync("config/ui-strings/tr.json", "utf8")) as Record<string, string>;
const trBlocks = JSON.parse(readFileSync("config/procedure-blocks/tr.json", "utf8")) as { categories: Record<string, string> };

const QUEST = { title: "Quest done", text: "Reward: 3 rubies\nSee the board", icon: "textures/ruby.png", iconSize: 24, corner: "bottom_left", margin: 8, titleColor: "#55ff55" };

function makeProject(): string {
  const project = exampleProject();
  addElement(project, "procedure", "main", { program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }] }] } });
  addElement(project, "toast", "quest_done", QUEST);
  return project;
}

const CANVAS = `document.querySelector(".bubblepreview canvas")`;
const picture = (app: App) => app.eval<string>(`${CANVAS}.toDataURL()`);
const box = (app: App) => app.eval<ToastBox & { x: number; y: number; zoom: number }>(`JSON.parse(${CANVAS}.dataset.box)`);
const saved = (project: string, id: string) => JSON.parse(readFileSync(join(project, "elements", "toasts", `${id}.json`), "utf8")) as Record<string, unknown>;
const WS = `document.querySelector(".blocklyhost").blocklyWorkspace`;
const measure = (s: string) => s.length * 6;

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
    // New element > Toast.
    await app.click(".ctxlead .abtn.primary");
    await app.waitFor(`document.querySelector(".addpop")`);
    await app.setValue(".addpop .popsearch input", typeName);
    await app.sleep(200);
    assert(await app.eval<boolean>(`!![...document.querySelectorAll(".addpop .ptype")].find((b) => b.querySelector(".pname").textContent === ${JSON.stringify(typeName)} && !b.disabled)`), `${language}: ${typeName} is in New element`);
    await app.eval(`[...document.querySelectorAll(".addpop .ptype")].find((b) => b.querySelector(".pname").textContent === ${JSON.stringify(typeName)}).click()`);
    await app.waitFor(`document.querySelector(".popform input")`);
    await app.setValue(".popform input", "news");
    await app.key("Enter");
    await app.waitFor(`document.querySelector('[data-testid="toast-preview"]')`, 15000);
    await app.sleep(500);

    // The canvas follows the form: the new toast in the top right corner, then a longer title widens the box.
    const first = await box(app);
    const defaults = toastStyle(saved(project, "news"));
    const expected = toastBox(defaults, defaults.title, toastLines(defaults.text), measure);
    assert(first.width === expected.width && first.height === expected.height, `${language}: a new toast's box ${JSON.stringify(first)} is ${JSON.stringify(expected)}`);
    assert(Math.abs((first.x + first.width + defaults.margin) * first.zoom - 296) < 0.01 && Math.abs(first.y - defaults.margin) < 0.01, `${language}: a new toast sits in the top right corner: ${JSON.stringify(first)}`);
    const before = await picture(app);
    const long = "A much longer title than the box is wide";
    await app.setField(label("title"), long);
    await waitSaved(app, project, "news", (e) => e.title, long);
    await app.sleep(300);
    assert(await picture(app) !== before, `${language}: the changed title redraws the canvas`);
    const wide = await box(app);
    assert(wide.width === 6 + measure(long) + 6 && wide.width > first.width, `${language}: the box grows to the longest line: ${wide.width}`);
    // The select holds option indexes: 3 is bottom right.
    await app.setField(label("corner"), "3");
    await waitSaved(app, project, "news", (e) => e.corner, "bottom_right");
    await app.sleep(300);
    const moved = await box(app);
    assert(Math.abs((moved.y + moved.height + defaults.margin) * moved.zoom - 200) < 0.01, `${language}: bottom right puts the box at the bottom edge: ${JSON.stringify(moved)}`);

    // Q228 timeline: the defaults fade and slide in over 8 ticks, stay 100 ticks in all, fade out over 10.
    const TIMELINE = `document.querySelector('[data-testid="toast-timeline"]')`;
    const lengths = await app.eval<Record<string, number>>(`JSON.parse(${TIMELINE}.dataset.lengths)`);
    assert(JSON.stringify(lengths) === JSON.stringify({ appear: 8, hold: 92, disappear: 10, total: 110 }), `${language}: timeline lengths ${JSON.stringify(lengths)}`);
    const timing = toastStyle(saved(project, "news")).timing;
    const scrub = async (age: number) => {
      await app.eval(`(() => { const e = document.querySelector('[data-testid="toast-scrub"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, ${age}); e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      await app.sleep(250);
      return app.eval<{ alpha: number; scale: number; offset: number; phase: string }>(`JSON.parse(${CANVAS}.dataset.state)`);
    };
    for (const [age, phase] of [[3, "appear"], [50, "hold"], [104, "disappear"], [110, "gone"]] as const) {
      const state = await scrub(age);
      const want = timelineAt(timing, age);
      assert(state.phase === phase && want.phase === phase, `${language}: tick ${age} is in ${phase}, the canvas says ${state.phase}`);
      assert(Math.abs(state.alpha - want.state.alpha) < 0.02 && Math.abs(state.offset - want.state.offset) < 0.02, `${language}: tick ${age} ${JSON.stringify(state)} follows the shared rule ${JSON.stringify(want.state)}`);
    }
    await scrub(3);
    for (const theme of ["dark", "light"] as const) {
      await app.setTheme(theme);
      await app.sleep(400);
      await app.shot(`${OUT}/editor-${language}-${theme}-appear.png`);
    }
    await app.setTheme("dark");

    // The designed toast: an icon, two text rows, bottom left.
    await app.click(".ctxbar [data-crumb=section]");
    await app.waitFor(`document.querySelector(".tile")`);
    await app.click(".tile", "quest_done", { double: true });
    await app.waitFor(`document.querySelector('[data-testid="toast-preview"]')`, 15000);
    await app.sleep(800);
    const quest = await box(app);
    const style = toastStyle(QUEST);
    const want = toastBox(style, style.title, toastLines(style.text), measure);
    assert(JSON.stringify([quest.width, quest.height, quest.iconX, quest.iconY, quest.textX, quest.textY]) === JSON.stringify([want.width, want.height, want.iconX, want.iconY, want.textX, want.textY]), `${language}: the designed box ${JSON.stringify(quest)}`);
    assert(quest.textX === 6 + 24 + 6 && quest.x === style.margin, `${language}: the text sits right of the 24 pixel icon, the box at the left edge`);
    for (const theme of ["dark", "light"] as const) {
      await app.setTheme(theme);
      await app.sleep(500);
      await app.shot(`${OUT}/editor-${language}-${theme}.png`);
    }
    await app.setTheme("dark");

    // A procedure: the Toasts category holds both blocks; its list holds both toasts.
    await app.click(".ctxbar [data-crumb=section]");
    await app.waitFor(`document.querySelector(".tile")`);
    await app.click(".tile", "main", { double: true });
    await app.waitFor(`document.querySelector(".blocklyhost")?.dataset.blocks`);
    const list = await app.eval<string[]>(`[...document.querySelectorAll("#ref-toast_element option")].map((o) => o.value)`);
    assert(list.includes("news") && list.includes("quest_done"), `${language}: the toast list holds news and quest_done: ${list}`);
    const category = language === "en" ? "Toasts" : trBlocks.categories.toasts;
    await app.click(".blocklyToolboxCategory", category);
    await app.sleep(400);
    const types = await app.eval<string[]>(`${WS}.getToolbox().getFlyout().getWorkspace().getTopBlocks(true).map((b) => b.type)`);
    assert(JSON.stringify(types) === JSON.stringify(["toast_show", "toast_show_all"]), `${language}: the Toasts category: ${types}`);
    for (const theme of ["dark", "light"] as const) {
      await app.setTheme(theme);
      await app.sleep(500);
      // The theme change closes the flyout: open the category again for the picture.
      await app.click(".blocklyToolboxCategory", category);
      await app.sleep(400);
      await app.shot(`${OUT}/procedure-${language}-${theme}.png`);
    }
  } finally {
    await app.close();
  }
}
console.log("PASS toast-editor");
