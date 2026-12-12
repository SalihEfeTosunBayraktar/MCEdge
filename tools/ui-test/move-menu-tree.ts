/**
 * Q363: the Resources "Move" menu lists the project's folders as a tree: top-level folders only, each with a chevron that opens
 * its subfolders (click, or Right / Left on the row), and it stays inside the window, scrolling when it is taller than the room
 * below its button. Checked with a long synthetic folder list (12 groups of 3 subfolders) in en and tr, dark and light, in a
 * small window, and on a copy of the ETR project when it is on this machine. Screenshots go to design/363/.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assert, copyProject, evidence, exampleProject, expandFolders, run, type App } from "./cdp.ts";

const OUT = evidence("design/363");
const GROUPS = ["Blocks", "Effects", "Entities", "GUI", "Items", "Mod", "Packs", "Props", "Sounds", "Tools", "Vault", "World"];
const SUBS = ["Alpha", "Beta", "Gamma"];
const stored = (project: string) => JSON.parse(readFileSync(join(project, "texture-folders.json"), "utf8")) as { folders: string[]; placement: Record<string, string> };
const until = async (app: App, check: () => Promise<boolean>, message: string) => {
  for (let i = 0; i < 40 && !(await check()); i++) await app.sleep(100);
  assert(await check(), message);
};
const rows = (app: App) => app.eval<{ label: string; depth: number; expanded: string | null }[]>(`[...document.querySelectorAll(".texmove .menulist button")].map((b) => ({
  label: b.textContent.trim(), depth: b.querySelector(".mchev")?.style.marginLeft ? parseInt(b.querySelector(".mchev").style.marginLeft) / 16 : 0, expanded: b.getAttribute("aria-expanded") }))`);
const box = (app: App) => app.eval<{ top: number; bottom: number; left: number; right: number; h: number; sh: number; ch: number; vh: number; vw: number }>(`(() => {
  const m = document.querySelector(".texmove .menulist"), r = m.getBoundingClientRect();
  return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: r.height, sh: m.scrollHeight, ch: m.clientHeight, vh: innerHeight, vw: innerWidth };
})()`);
const inside = (b: Awaited<ReturnType<typeof box>>) => b.top >= 0 && b.left >= 0 && b.bottom <= b.vh && b.right <= b.vw;
/** Opens the disk group holding ruby.png: with this many folders the list draws only what is in view, so scroll to the end first (Q285). */
const reach = async (app: App) => {
  for (let i = 0; i < 3; i++) {
    await app.eval(`document.querySelector(".texarea").scrollTop = 1e9`);
    await app.sleep(500);
  }
  await app.waitFor(`document.querySelector('.tgroup[data-group=""] .gfold')`);
  if ((await app.eval<string>(`document.querySelector('.tgroup[data-group=""] .gfold').getAttribute("aria-expanded")`)) === "false") await app.click('.tgroup[data-group=""] .gfold');
  await app.waitFor(`document.querySelector('.texcell[data-path="textures/ruby.png"]')`);
};
const openMenu = async (app: App, cellPath: string) => {
  await app.click(`.texcell[data-path="${cellPath}"]`);
  await app.click(".texmove .abtn");
  await app.waitFor(`document.querySelector(".texmove .menulist")`);
};

for (const [language, theme, width, height] of [["en", "dark", 1440, 900], ["tr", "dark", 1440, 900], ["en", "light", 1440, 900], ["en", "dark", 1000, 520]] as const) {
  const en = language === "en";
  const project = exampleProject();
  const folders = GROUPS.flatMap((g) => [g, ...SUBS.map((s) => `${g}/${s}`)]);
  writeFileSync(join(project, "texture-folders.json"), JSON.stringify({ folders, placement: { "textures/ruby_block.png": "Items/Beta" } }));
  await run(async (app) => {
    await app.waitFor(`document.querySelector(".tile")`, 60000);
    await app.click(".rtab", en ? "Resources" : "Kaynaklar");
    await app.waitFor(`document.querySelector(".gfold")`);
    await reach(app);
    await openMenu(app, "textures/ruby.png");

    // Collapsed: "No folder" and the twelve top-level folders; none shows a subfolder.
    let list = await rows(app);
    assert(list.length === 1 + GROUPS.length, `collapsed menu rows: ${list.map((r) => r.label)}`);
    assert(list.slice(1).every((r, i) => r.label === GROUPS[i] && r.depth === 0 && r.expanded === "false"), `top-level rows with chevrons: ${JSON.stringify(list)}`);
    let b = await box(app);
    assert(inside(b), `inside the window: ${JSON.stringify(b)}`);
    if (height >= 900) assert(b.h < b.vh * 0.5, `not unmanageably tall: ${b.h} of ${b.vh}`);
    await app.shot(`${OUT}/${language}-${theme}-${width}-collapsed.png`);

    // A click on a chevron opens that folder (the menu stays open); Left on the row closes it, Right opens it.
    await app.click(".texmove .menulist button:nth-child(2) .mchev");
    await until(app, async () => (await rows(app)).length === 1 + GROUPS.length + SUBS.length, "chevron opens Blocks");
    list = await rows(app);
    assert(list.slice(2, 5).map((r) => r.label).join() === SUBS.join() && list.slice(2, 5).every((r) => r.depth === 1 && r.expanded === null), `subfolders: ${JSON.stringify(list.slice(0, 6))}`);
    await app.eval(`document.querySelectorAll(".texmove .menulist button")[1].focus()`);
    await app.key("ArrowLeft");
    await until(app, async () => (await rows(app)).length === 1 + GROUPS.length, "Left closes");
    await app.key("ArrowRight");
    await until(app, async () => (await rows(app)).length === 1 + GROUPS.length + SUBS.length, "Right opens");

    // Open every folder with the keyboard: the menu is taller than the window's room, so it scrolls and stays inside.
    for (let i = 0; i < GROUPS.length; i++) {
      const at = (await rows(app)).findIndex((r, n) => n > 0 && r.expanded === "false");
      if (at < 0) break;
      await app.eval(`document.querySelectorAll(".texmove .menulist button")[${at}].focus()`);
      await app.key("ArrowRight");
      await app.sleep(60);
    }
    list = await rows(app);
    assert(list.length === 1 + GROUPS.length * (1 + SUBS.length), `all open: ${list.length}`);
    b = await box(app);
    assert(inside(b) && b.sh > b.ch, `all open: inside the window and scrolling: ${JSON.stringify(b)}`);
    await app.shot(`${OUT}/${language}-${theme}-${width}-open.png`);

    // Pick a subfolder: the texture goes there.
    await app.click(".texmove .menulist button", "Gamma");
    await until(app, async () => !!stored(project).placement["textures/ruby.png"]?.endsWith("/Gamma"), `moved: ${JSON.stringify(stored(project).placement)}`);
    const top = stored(project).placement["textures/ruby.png"].split("/")[0];

    // The menu opens at the folder the texture is in: its parent is open and its check mark shows.
    // The texture is in Blocks/Gamma now: open Blocks and Gamma to reach it.
    await app.eval(`document.querySelector(".texarea").scrollTop = 0`);
    await app.sleep(500);
    await app.click('.tgroup[data-group="@folder:Blocks"] .gfold');
    await app.click('.tgroup[data-group="@folder:Blocks/Gamma"] .gfold');
    await app.waitFor(`document.querySelector('.texcell[data-path="textures/ruby.png"]')`);
    await openMenu(app, "textures/ruby.png");
    list = await rows(app);
    assert(list.some((r) => r.label === "Gamma") && list.find((r) => r.label === top)?.expanded === "true", `the current folder shows: ${JSON.stringify(list.slice(0, 8))}`);
    assert(await app.eval<boolean>(`[...document.querySelectorAll(".texmove .menulist button[aria-checked=true]")].some((b) => b.textContent.trim() === "Gamma")`), "the current folder is checked");
    await app.key("Escape");
  }, { project, language, theme, width, height });
}

// An ETR-sized project: the real folder list, the menu inside the window and shorter than the flat list.
{
  const project = copyProject("C:/MyProjects/AI-Assisted/ETREconomy-MCEdge", "etr");
  const file = join(project, "texture-folders.json");
  const folderCount = existsSync(file) ? stored(project).folders.length : 0;
  await run(async (app) => {
    await app.click(".rtab", "Kaynaklar");
    await app.waitFor(`document.querySelector(".gfold")`, 30000);
    await app.eval(`document.querySelector(".texarea").scrollTop = 1e9`);
    await app.sleep(800);
    await expandFolders(app);
    await app.waitFor(`document.querySelector(".texcell")`, 10000);
    const path = await app.eval<string>(`document.querySelector(".texcell").dataset.path`);
    await openMenu(app, path);
    const list = await rows(app);
    const b = await box(app);
    console.log(`ETR: ${folderCount} folders, ${list.length} rows collapsed, menu ${Math.round(b.h)} px of ${b.vh}`);
    assert(inside(b), `ETR menu inside the window: ${JSON.stringify(b)}`);
    assert(folderCount < 20 || list.length < folderCount, `ETR menu is shorter than the flat list: ${list.length} of ${folderCount}`);
    await app.shot(`${OUT}/etr-collapsed.png`);
  }, { project, language: "tr", width: 1280, height: 720 });
}
