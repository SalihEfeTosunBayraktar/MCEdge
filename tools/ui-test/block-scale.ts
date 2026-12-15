/**
 * Q297: a block's Extra settings page and its scale. The page replaces Seat, Advanced properties and Energy and fluid
 * storage: groups Scale, Spans several blocks, Seat, Advanced, then Block features (Ticking, Redstone, Light, Bonemeal,
 * Flammability, Energy storage, Fluid tank), then the groups of the project's integrations; all collapsed at first, and a
 * block has no Integrations page. The scale is one row X / Y / Z with a link toggle: while linked one axis sets all three,
 * unlinked an axis stands alone; the values are saved, and the 3D previews draw the scale with a one-block reference cube.
 * Reopened: a plain single-texture cube (render type 11) scales too: the toggle names its mode (Linked / Separate), the
 * Extra settings preview and the Visual page's face cube draw the scale beside the reference cube; a cross block, which
 * the game does not scale, shows the cannot-scale note under the row.
 * English dark and Turkish light; screenshots go to design/297/. usage: node tools/ui-test/block-scale.ts (after npm run build:app)
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, launchApp, REPO, evidence, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = evidence("design/297");
mkdirSync(OUT, { recursive: true });
const enType = JSON.parse(readFileSync("element-types/block/type.json", "utf8")) as { pages: { id: string; title: string; groups: { title: string; section?: string; collapsed?: boolean; fields: { key: string }[] }[] }[] };
const trType = JSON.parse(readFileSync("config/element-types/tr.json", "utf8")).block as { pages: Record<string, string>; groups: Record<string, string> };
const uiStrings = { en: JSON.parse(readFileSync("config/ui-strings/en.json", "utf8")), tr: JSON.parse(readFileSync("config/ui-strings/tr.json", "utf8")) } as Record<"en" | "tr", Record<string, string>>;
const extra = enType.pages.find((p) => p.id === "extra")!;
const FEATURES = ["Ticking", "Redstone", "Light", "Bonemeal", "Flammability", "Energy storage", "Fluid tank"];
const TOP = ["Scale", "Spans several blocks", "Multiblock structure", "Seat", "Advanced", "Block features", "Recipe viewer"];
const OLD_PAGES = ["Seat", "Advanced properties", "Energy and fluid storage", "Integrations", "Oturma", "Gelişmiş özellikler", "Enerji ve sıvı depolama", "Entegrasyonlar"];

// The type definition itself.
assert(JSON.stringify(extra.groups.map((g) => g.title)) === JSON.stringify(["Scale", "Spans several blocks", "Multiblock structure", "Seat", "Advanced", ...FEATURES]), `type.json group order: ${extra.groups.map((g) => g.title)}`);
assert(extra.groups.every((g) => g.collapsed) && extra.groups.filter((g) => g.section === "Block features").map((g) => g.title).join() === FEATURES.join(), "type.json: collapsed groups and the Block features section");
assert(!enType.pages.some((p) => ["seat", "advanced", "energy_fluid"].includes(p.id)), "type.json: the old pages are gone");

function makeProject(): string {
  const project = exampleProject();
  mkdirSync(join(project, "models"), { recursive: true });
  const lamp = JSON.parse(readFileSync(join(REPO, "tools/codegen-test/project/models/ruby_lamp.json"), "utf8"));
  lamp.textures = { 0: "ruby_block", 1: "hellomcedge:ruby", particle: "ruby_block" };
  writeFileSync(join(project, "models", "ruby_lamp.json"), JSON.stringify(lamp, null, 2));
  copyFileSync(join(project, "textures", "ruby.png"), join(project, "models", "unused.png"));
  addElement(project, "block", "ruby_lamp", { name: "Ruby Lamp", texture: "textures/ruby_block.png", renderType: 2, customModelName: "ruby_lamp",
    // A block entity: Energy storage and Fluid tank show only for blocks with an inventory.
    hasInventory: true });
  addElement(project, "block", "sanded_brick", { name: "Sanded Brick", texture: "textures/ruby_block.png", renderType: 11 });
  addElement(project, "block", "ruby_cross", { name: "Ruby Cross", texture: "textures/ruby.png", renderType: 12 });
  // The recipe viewer integration is on, so its group shows with the others.
  const file = join(project, "mcedge.json");
  const mcedge = JSON.parse(readFileSync(file, "utf8"));
  mcedge.mod.integrations = [{ id: "recipe_viewer", required: false }];
  writeFileSync(file, JSON.stringify(mcedge, null, 2));
  return project;
}

const stored = (project: string, id = "ruby_lamp") => JSON.parse(readFileSync(join(project, "elements", "blocks", `${id}.json`), "utf8")) as Record<string, unknown>;
async function waitStored(project: string, what: string, check: (e: Record<string, unknown>) => boolean, id = "ruby_lamp") {
  for (let i = 0; i < 60 && !check(stored(project, id)); i++) await new Promise((r) => setTimeout(r, 100));
  assert(check(stored(project, id)), `saved ${what}: ${JSON.stringify(stored(project, id))}`);
}
async function open(app: App, name: string) {
  await app.eval(`document.getElementById("target")?.removeAttribute("id"); [...document.querySelectorAll(".tile")].find((t) => t.querySelector(".tname")?.textContent === ${JSON.stringify(name)}).id = "target"`);
  await app.click("#target", undefined, { double: true });
  await app.waitFor(`document.querySelector(".edname")?.textContent === ${JSON.stringify(name)}`);
}
const tabs = (app: App) => app.eval<string[]>(`[...document.querySelectorAll(".pageindex .pgi")].map((b) => b.textContent.replace(/\\d+$/, "").trim())`);
interface Part { title: string; closed: boolean }
/** The parts of the Extra settings page in order (Q352): advanced folds, and the Block features heading (a plain heading, never closed). */
const topGroups = (app: App) => app.eval<Part[]>(`[...document.querySelectorAll(".pgsec[data-page=extra] .pgmain > *")].map((f) => f.classList.contains("fgsec")
  ? { title: f.querySelector(":scope > .fgh").textContent.trim(), closed: false } : { title: f.querySelector(".fgtoggle > span").textContent.trim(), closed: f.classList.contains("closed") })`);
/** The folds under the Block features heading. */
const inner = (app: App) => app.eval<Part[]>(`[...document.querySelectorAll(".pgsec[data-page=extra] .fgsec > .fgp.fold")].map((f) => ({ title: f.querySelector(".fgtoggle > span").textContent.trim(), closed: f.classList.contains("closed") }))`);
const axes = (app: App) => app.eval<string[]>(`["scaleX", "scaleY", "scaleZ"].map((k) => document.querySelector("label.scaleaxis[data-field=" + k + "] input").value)`);
const dataOf = (app: App, selector: string) => app.eval<{ scale: string; reference: string }>(`({ scale: document.querySelector(${JSON.stringify(selector)}).dataset.scale, reference: document.querySelector(${JSON.stringify(selector)}).dataset.reference })`);

for (const language of ["en", "tr"] as const) {
  const theme = language === "en" ? "dark" : "light";
  const other = theme === "dark" ? "light" : "dark";
  const group = (title: string) => (language === "en" ? title : trType.groups[title] ?? title);
  const page = (id: string) => (language === "en" ? enType.pages.find((p) => p.id === id)!.title : trType.pages[id]);
  const project = makeProject();
  const app = await launchApp({ project, language, theme, width: 1440, height: 900 });
  try {
    await app.waitFor(`document.querySelector(".tile")`);
    await app.click(".tile", "Ruby Lamp", { double: true });
    await app.waitFor(`document.querySelector(".edname")?.textContent === "Ruby Lamp"`);

    // Pages: Extra settings last; no Seat, Advanced properties, Energy and fluid or Integrations page.
    const names = await tabs(app);
    assert(names.length > 1 && names[names.length - 1] === page("extra"), `${language}: Extra settings is the last page: ${names}`);
    assert(!names.some((n) => OLD_PAGES.includes(n)), `${language}: old pages gone: ${names}`);

    // The block editor's own model preview: the model at scale 1 with the reference cube beside it.
    await app.waitFor(`document.querySelector(".mpcanvas[data-reference]")`, 15000);
    let seen = await dataOf(app, ".mpcanvas");
    assert(seen.reference === "1" && seen.scale === "1,1,1", `${language}: model preview at scale 1 with the reference: ${JSON.stringify(seen)}`);

    // The Extra settings page: the groups in order (the integration's group last), all collapsed.
    await app.click(".pageindex .pgi", page("extra"));
    await app.waitFor(`document.querySelector(".pgsec[data-page=extra] .fgp.fold")`);
    const top = await topGroups(app);
    assert(top.length === TOP.length && top.slice(0, 6).every((g, i) => g.title === group(TOP[i])), `${language}: groups ${JSON.stringify(top)}`);
    assert(language === "tr" || top[6].title === "Recipe viewer", `${language}: the integration group is on the page: ${JSON.stringify(top)}`);
    assert(top.filter((g) => g.title !== group("Block features")).every((g) => g.closed), `${language}: every group starts collapsed: ${JSON.stringify(top)}`);
    assert(await app.eval<boolean>(`!document.querySelector(".form .scalerow")`), `${language}: collapsed groups show no fields`);

    // Block features is a plain heading over the seven groups, all collapsed; opening one shows its fields.
    const parts = await inner(app);
    assert(JSON.stringify(parts.map((g) => g.title)) === JSON.stringify(FEATURES.map(group)) && parts.every((g) => g.closed), `${language}: seven collapsed groups: ${JSON.stringify(parts)}`);
    assert(await app.eval<boolean>(`!document.querySelector(".form [data-field=tickRate]")`), `${language}: Ticking is closed`);
    await app.click(".fgtoggle", group("Ticking"));
    await app.waitFor(`document.querySelector(".form [data-field=tickRate]")`);
    await app.click(".fgtoggle", group("Energy storage"));
    await app.waitFor(`document.querySelector(".form [data-field=hasEnergyStorage]")`);

    // Scale: linked by default; X sets all three.
    await app.click(".fgtoggle", group("Scale"));
    await app.waitFor(`document.querySelector(".scalerow")`);
    assert(JSON.stringify(await axes(app)) === '["1","1","1"]', `${language}: scale starts at 1`);
    const pressed = () => app.eval<string>(`document.querySelector("[data-testid=scale-link]").getAttribute("aria-pressed")`);
    assert(await pressed() === "true", `${language}: linked at first`);
    await app.setValue("label.scaleaxis[data-field=scaleX] input", "2");
    await app.sleep(300);
    assert(JSON.stringify(await axes(app)) === '["2","2","2"]', `${language}: linked, all three follow: ${JSON.stringify(await axes(app))}`);
    await waitStored(project, "linked 2", (e) => e.scaleX === 2 && e.scaleY === 2 && e.scaleZ === 2);

    // The preview draws the scale and the reference cube; the toggle takes the cube away.
    await app.waitFor(`document.querySelector(".seatcanvas")?.dataset.scale === "2,2,2"`, 10000);
    assert((await dataOf(app, ".seatcanvas")).reference === "1", `${language}: reference cube in the preview`);
    await app.click(".seatpreview .mpreference input");
    await app.sleep(300);
    assert((await dataOf(app, ".seatcanvas")).reference === "0", `${language}: reference toggled off`);
    await app.click(".seatpreview .mpreference input");
    await app.sleep(300);
    assert((await dataOf(app, ".seatcanvas")).reference === "1", `${language}: reference toggled on`);

    // Unlinked: Y alone.
    await app.click("[data-testid=scale-link]");
    await app.sleep(200);
    assert(await pressed() === "false", `${language}: unlinked`);
    await app.setValue("label.scaleaxis[data-field=scaleY] input", "0.5");
    await app.sleep(300);
    assert(JSON.stringify(await axes(app)) === '["2","0.5","2"]', `${language}: unlinked, Y alone: ${JSON.stringify(await axes(app))}`);
    await waitStored(project, "unlinked Y", (e) => e.scaleX === 2 && e.scaleY === 0.5 && e.scaleZ === 2 && e.scaleLinked === false);
    await app.waitFor(`document.querySelector(".seatcanvas")?.dataset.scale === "2,0.5,2"`, 10000);

    await app.sleep(600);
    await app.shot(`${OUT}/extra-${language}-${theme}.png`);
    await app.setTheme(other);
    await app.sleep(400);
    await app.shot(`${OUT}/extra-${language}-${other}.png`);
    await app.setTheme(theme);

    // Reopened: a plain single-texture cube scales; the toggle names its mode.
    const ui = uiStrings[language];
    const openScale = async () => {
      await app.click(".pageindex .pgi", page("extra"));
      await app.waitFor(`document.querySelector(".pgsec[data-page=extra] .fgp.fold")`);
      if (await app.eval<boolean>(`!document.querySelector(".scalerow")`)) await app.click(".fgtoggle", group("Scale"));
      await app.waitFor(`document.querySelector(".scalerow")`);
    };
    const linkText = () => app.eval<string>(`document.querySelector("[data-testid=scale-link]").textContent.trim()`);
    const note = () => app.eval<string | null>(`document.querySelector("[data-testid=scale-note]")?.textContent.trim() ?? null`);
    await app.click(".ctxbar [data-crumb=section]");
    await open(app, "Sanded Brick");
    await openScale();
    assert(await pressed() === "true" && await linkText() === ui["scale.linkedLabel"], `${language}: brick linked, label ${await linkText()}`);
    assert(await note() === null, `${language}: no cannot-scale note on a full cube`);
    await app.setValue("label.scaleaxis[data-field=scaleX] input", "0.5");
    await app.sleep(300);
    assert(JSON.stringify(await axes(app)) === '["0.5","0.5","0.5"]', `${language}: brick linked, all three follow: ${JSON.stringify(await axes(app))}`);
    await waitStored(project, "brick linked 0.5", (e) => e.scaleX === 0.5 && e.scaleY === 0.5 && e.scaleZ === 0.5, "sanded_brick");
    await app.waitFor(`document.querySelector(".seatcanvas")?.dataset.scale === "0.5,0.5,0.5"`, 10000);
    assert((await dataOf(app, ".seatcanvas")).reference === "1", `${language}: brick preview has the reference cube`);
    await app.click("[data-testid=scale-link]");
    await app.sleep(200);
    assert(await pressed() === "false" && await linkText() === ui["scale.separateLabel"], `${language}: brick separate, label ${await linkText()}`);
    await app.setValue("label.scaleaxis[data-field=scaleY] input", "2");
    await app.sleep(300);
    assert(JSON.stringify(await axes(app)) === '["0.5","2","0.5"]', `${language}: brick separate, Y alone: ${JSON.stringify(await axes(app))}`);
    await waitStored(project, "brick separate Y", (e) => e.scaleX === 0.5 && e.scaleY === 2 && e.scaleZ === 0.5 && e.scaleLinked === false, "sanded_brick");
    await app.waitFor(`document.querySelector(".seatcanvas")?.dataset.scale === "0.5,2,0.5"`, 10000);
    await app.sleep(600);
    await app.shot(`${OUT}/brick-extra-${language}-${theme}.png`);
    // The Visual page's face cube draws the same scale beside the full size block.
    await app.click(".pageindex .pgi", page("visual"));
    await app.waitFor(`document.querySelector(".cubecanvas")?.dataset.scale === "0.5,2,0.5"`, 10000);
    assert((await dataOf(app, ".cubecanvas")).reference === "1", `${language}: face cube shows the reference cube`);
    await app.eval(`document.querySelector(".cuberow").scrollIntoView({ block: "center" })`);
    await app.sleep(600);
    await app.shot(`${OUT}/brick-visual-${language}-${theme}.png`);

    // A cross keeps its size in the game, and the scale row says so.
    await app.click(".ctxbar [data-crumb=section]");
    await open(app, "Ruby Cross");
    await openScale();
    assert(await note() === ui["scale.cannot"], `${language}: cross shows the cannot-scale note: ${await note()}`);
    console.log(`PASS ${language}`);
  } finally {
    await app.close();
  }
}
console.log("PASS block-scale");
