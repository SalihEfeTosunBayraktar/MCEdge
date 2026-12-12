/**
 * Q358: the open editors sit in the left menu under the section they belong to, grouped like a taskbar's grouped apps.
 * - Elements (by type: items, procedures) under Mod elements, textures under Resources; each group is a tile with up to
 *   four mini icons and its count, folds its entries in and out (aria-expanded, remembered), and is named for a screen
 *   reader; collapsed menu: icons with tooltips, expanded: the type and editor names.
 * - The right-click menu of an entry: Close, Save and close, Close others, Close all of its group, Close all, Show in
 *   its section; of a group tile: close the group or all. Shift+F10 opens it, Escape returns the focus; Delete closes.
 * - Save and close on a texture with unsaved strokes left as a draft shows it, saves the PNG and closes it.
 * - Show in Mod elements selects the element in the grid; Ctrl+W and Alt+Left still work.
 * en/tr x dark/light x menu collapsed/expanded at 1280x720, then 150 % text. Screenshots: design/358/.
 *   node tools/ui-test/rail-editors-q358.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { readPng, writePng } from "../../src/generator/png.ts";
import { makeTempDir } from "../test-temp.ts";
import { assert, evidence, exampleProject, expandFolders, launchApp, REPO, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = "design/358";
const shot = async (app: App, name: string) => {
  // The whole window: a plain screenshot of a zoomed window shows only its top-left corner.
  const r = await app.cdp("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 1280, height: 720, scale: 1 } });
  const path = resolve(REPO, evidence(`${OUT}/${name}.png`));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, Buffer.from(r.data, "base64"));
};
const solid = (width: number, height: number) => {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i++) data[i] = i % 4 === 3 ? 255 : 120 + (i % 7);
  return writePng({ width, height, data });
};
const project = () => {
  const dir = exampleProject();
  mkdirSync(join(dir, "textures", "entity"), { recursive: true });
  writeFileSync(join(dir, "textures", "entity", "zomb.png"), solid(64, 64));
  addElement(dir, "procedure", "main");
  return dir;
};
const pixel = (dir: string, x: number, y: number) => {
  const img = readPng(readFileSync(join(dir, "textures", "entity", "zomb.png")));
  return [...img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];
};
const setMenu = async (app: App, expanded: boolean) => {
  if ((await app.eval<boolean>(`document.querySelector(".rail").classList.contains("wide")`)) !== expanded) await app.click(".rtoggle");
  await app.waitFor(`document.querySelector(".rail").classList.contains("wide") === ${expanded}`);
};
const go = async (app: App, section: string) => {
  await app.click(`.rtab[data-section=${section}]`);
  await app.waitFor(`document.querySelector(".rtab[data-section=${section}]").classList.contains("on") && !document.querySelector(".content > .ctxbar")`);
  await app.sleep(200);
};
const openTile = async (app: App, id: string) => {
  await go(app, "elements");
  await app.waitFor(`document.querySelector(".tiles .tile")`);
  await app.eval(`[...document.querySelectorAll(".tile:not(.foldertile)")].find((e) => e.querySelector("code")?.textContent === ${JSON.stringify(id)}).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
  await app.waitFor(`document.querySelector(".ctxbar .here")?.dataset.tab?.endsWith("/${id}")`, 15000);
  await app.sleep(300);
};
const keys = (app: App) => app.eval<string[]>(`[...document.querySelectorAll(".rail .reshow[data-tab]")].map((b) => b.dataset.tab)`);
const shown = (app: App) => app.eval<string | null>(`document.querySelector(".ctxbar .here")?.dataset.tab ?? null`);
const entry = (key: string) => `.rail .reshow[data-tab="${key}"]`;
const menuLabels = (app: App) => app.eval<string[]>(`[...document.querySelectorAll(".ctx [role=menuitem]")].map((b) => b.childNodes[0]?.textContent?.trim() ?? b.textContent.trim())`);
const rightClick = async (app: App, selector: string) => {
  await app.click(selector, undefined, { button: "right" });
  await app.waitFor(`document.querySelector(".ctx [role=menuitem]")`);
};

let failed = false;
const fail = (tag: string, e: unknown) => ((failed = true), console.error(`FAIL ${tag}: ${(e as Error).message}`));

for (const lang of ["en", "tr"] as const) {
  const s = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
  const f = (key: string, vars: Record<string, string | number>) => Object.entries(vars).reduce((text, [k, v]) => text.replace(`{${k}}`, String(v)), s[key]);
  for (const theme of ["dark", "light"] as const) {
    for (const menu of ["collapsed", "expanded"] as const) {
      const tag = `${lang}-${theme}-${menu}`;
      const dir = project();
      const app = await launchApp({ project: dir, userData: makeTempDir("mcedge-ui-data-"), language: lang, theme, width: 1280, height: 720 });
      try {
        await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 30000);
        await setMenu(app, menu === "expanded");
        const railWidth = await app.eval<number>(`Math.round(document.querySelector(".rail").getBoundingClientRect().width)`);

        // 1. Two items, a procedure and a texture: grouped under their sections.
        await openTile(app, "ruby");
        await openTile(app, "ruby_apple");
        await openTile(app, "main");
        await go(app, "resources");
        await app.waitFor(`document.querySelector(".gfold")`, 30000);
        await expandFolders(app);
        await app.click(".texcell", "zomb.png", { double: true });
        await app.waitFor(`document.querySelector(".paintcanvas")`, 15000);
        await app.sleep(400);
        const tex = (await shown(app))!;
        assert(tex?.startsWith("texture:") && tex.endsWith("zomb.png"), `${tag}: the texture is shown (${tex})`);
        const layout = await app.eval<{ under: Record<string, string | null>; label: Record<string, string | null>; groups: Record<string, { n: number; minis: number; expanded: string | null; label: string | null }> }>(`(() => {
          const under = {}, label = {}, groups = {};
          for (const box of document.querySelectorAll(".rail .reditors")) {
            under[box.dataset.section] = box.previousElementSibling?.dataset.section ?? null;
            label[box.dataset.section] = box.getAttribute("aria-label");
            for (const g of box.querySelectorAll(".regroup")) groups[g.dataset.group] = { n: g.querySelectorAll(".reshow").length, minis: g.querySelectorAll(".minis > *").length,
              expanded: g.querySelector(".regtile").getAttribute("aria-expanded"), label: g.querySelector(".regtile").getAttribute("aria-label") };
          }
          return { under, label, groups };
        })()`);
        assert(layout.under.elements === "elements" && layout.under.resources === "resources", `${tag}: each group box sits right under its section: ${JSON.stringify(layout.under)}`);
        assert(layout.label.elements === f("ctx.openEditorsIn", { section: s["section.elements"], n: 3 }) && layout.label.resources === f("ctx.openEditorsIn", { section: s["section.resources"], n: 1 }),
          `${tag}: the boxes are named with the section and count: ${JSON.stringify(layout.label)}`);
        const g = layout.groups;
        assert(g["element:item"]?.n === 2 && g["element:item"].minis === 2 && g["element:procedure"]?.n === 1 && g.texture?.n === 1 && g.texture.minis === 1,
          `${tag}: items, procedures and textures are groups with their mini icons: ${JSON.stringify(g)}`);
        assert(Object.values(g).every((x) => x.expanded === "true") && /2/.test(g["element:item"].label ?? ""), `${tag}: groups start open and are named with their count: ${JSON.stringify(g)}`);
        const names = await app.eval<{ entry: number; group: number }>(`({ entry: Math.round(document.querySelector(".rail .reshow .etname").getBoundingClientRect().width),
          group: Math.round(document.querySelector(".rail .regname")?.getBoundingClientRect().width ?? 0) })`);
        if (menu === "collapsed") assert(names.entry <= 1 && names.group === 0, `${tag}: collapsed, icons only: ${JSON.stringify(names)}`);
        else assert(names.entry > 20 && names.group > 20, `${tag}: expanded, names shown: ${JSON.stringify(names)}`);
        const after = await app.eval<{ w: number; over: number }>(`(() => { const r = document.querySelector(".rail"), m = document.querySelector(".rail .rmain");
          return { w: Math.round(r.getBoundingClientRect().width), over: Math.max(0, m.scrollWidth - m.clientWidth) }; })()`);
        assert(after.w === railWidth && after.over === 0, `${tag}: the editors do not widen the menu or overflow it (${railWidth} -> ${JSON.stringify(after)})`);
        await shot(app, `groups-${tag}`);

        // 2. A group tile folds its entries (remembered); its mini icons stay.
        await app.click(`.rail .regroup[data-group="element:item"] .regtile`);
        await app.waitFor(`document.querySelector('.rail .regroup[data-group="element:item"] .regtile').getAttribute("aria-expanded") === "false"`);
        assert(await app.eval<boolean>(`!document.querySelector('${entry("element:item/ruby")}') && document.querySelectorAll('.rail .regroup[data-group="element:item"] .minis > *').length === 2`), `${tag}: folded: no entries, two mini icons`);
        assert((await app.eval<string>(`localStorage.getItem("mcedge.ui.editors.closed")`)).includes("element:item"), `${tag}: the fold is remembered`);
        await shot(app, `folded-${tag}`);
        await app.click(`.rail .regroup[data-group="element:item"] .regtile`);
        await app.waitFor(`!!document.querySelector('${entry("element:item/ruby")}')`);

        // 3. Save and close a texture whose strokes were left as a draft: it shows, saves and closes.
        await app.click(`.pcard .sw[title="#b02e26"]`);
        const r = await app.rect(".paintcanvas");
        const at: [number, number] = [r.x + 5.5 * (r.width / 64), r.y + 7.5 * (r.width / 64)];
        await app.mouse("mouseMoved", ...at, 0);
        await app.mouse("mousePressed", ...at);
        await app.mouse("mouseReleased", ...at);
        await app.waitFor(`!!document.querySelector(".ctxbar .edname .unsaved")`, 5000);
        await app.click(entry("element:item/ruby"));
        await app.waitFor(`document.querySelector(".ctxbar .here")?.dataset.tab === "element:item/ruby"`);
        assert(pixel(dir, 5, 7)[0] !== 0xb0, `${tag}: leaving the texture did not write it`);
        assert(await app.eval<boolean>(`document.querySelector(".ctxbar [data-crumb=section]").textContent === ${JSON.stringify(s["section.elements"])} && document.querySelector(".rtab[data-section=elements]").classList.contains("on")`),
          `${tag}: an item shown from the menu is in Mod elements (crumb and rail), not in the section shown before`);
        await rightClick(app, entry(tex));
        const texMenu = await menuLabels(app);
        assert(JSON.stringify(texMenu) === JSON.stringify([s["ctx.close"], s["ctx.saveClose"], s["ctx.closeOthers"], f("ctx.closeGroup", { name: s["ctx.textures"] }), s["ctx.closeAll"], f("ctx.reveal", { section: s["section.resources"] })]),
          `${tag}: the entry's menu: ${JSON.stringify(texMenu)}`);
        await shot(app, `menu-${tag}`);
        await app.click(".ctx [role=menuitem]", s["ctx.saveClose"]);
        await app.waitFor(`!document.querySelector('${entry(tex)}')`, 10000);
        const px = pixel(dir, 5, 7);
        assert(px[0] === 0xb0 && px[1] === 0x2e && px[2] === 0x26, `${tag}: Save and close wrote the stroke (${px})`);
        assert(await app.eval<boolean>(`!document.querySelector('.rail .reditors[data-section=resources]')`), `${tag}: the Resources box is gone with its last editor`);

        // 4. Show in Mod elements: the grid with the element selected; the editor stays open.
        await rightClick(app, entry("element:item/ruby_apple"));
        await app.click(".ctx [role=menuitem]", f("ctx.reveal", { section: s["section.elements"] }));
        await app.waitFor(`!document.querySelector(".content > .ctxbar") && document.querySelector(".tile.sel code")?.textContent === "ruby_apple"`);
        assert((await keys(app)).length === 3 && (await shown(app)) === null, `${tag}: shown in the list, editors kept: ${await keys(app)}`);
        await shot(app, `reveal-${tag}`);

        // 5. Keyboard: Shift+F10 on an entry opens its menu, Escape returns; Delete closes; Ctrl+W and Alt+Left still work.
        await app.eval(`document.querySelector('${entry("element:procedure/main")}').focus()`);
        await app.key("F10", 8);
        await app.waitFor(`document.activeElement?.getAttribute("role") === "menuitem"`);
        await app.key("Escape");
        await app.waitFor(`!document.querySelector(".ctx [role=menuitem]")`);
        assert(await app.eval<boolean>(`document.activeElement === document.querySelector('${entry("element:procedure/main")}')`), `${tag}: Escape returns the focus to the entry`);
        await app.key("Enter");
        await app.waitFor(`document.querySelector(".ctxbar .here")?.dataset.tab === "element:procedure/main"`);
        // Alt+Left walks the history, which keeps editors closed since that still exist (KUYRUK 130): the saved texture.
        await app.eval(`document.activeElement?.blur()`);
        await app.key("ArrowLeft", 1);
        await app.waitFor(`document.querySelector(".ctxbar .here")?.dataset.tab === ${JSON.stringify(tex)}`);
        await app.eval(`document.activeElement?.blur()`);
        await app.key("ArrowRight", 1);
        await app.waitFor(`document.querySelector(".ctxbar .here")?.dataset.tab === "element:procedure/main"`);
        await app.click(entry("element:item/ruby"));
        await app.waitFor(`document.querySelector(".ctxbar .here")?.dataset.tab === "element:item/ruby"`);
        await app.eval(`document.activeElement?.blur()`);
        await app.key("w", 2);
        await app.waitFor(`!document.querySelector('${entry("element:item/ruby")}')`);
        await app.eval(`document.querySelector('${entry("element:item/ruby_apple")}').focus()`);
        await app.key("Delete");
        await app.waitFor(`!document.querySelector('${entry("element:item/ruby_apple")}')`);
        assert(JSON.stringify(await keys(app)) === JSON.stringify(["element:procedure/main", tex]), `${tag}: Ctrl+W and Delete closed ruby and ruby_apple: ${await keys(app)}`);

        // 6. A group tile's menu closes its group.
        await openTile(app, "ruby");
        await rightClick(app, `.rail .regroup[data-group="element:item"] .regtile`);
        assert(JSON.stringify(await menuLabels(app)) === JSON.stringify([f("ctx.closeGroup", { name: g["element:item"].label!.split(":")[0] }), s["ctx.closeAll"]]), `${tag}: the group's menu: ${await menuLabels(app)}`);
        await app.click(".ctx [role=menuitem]", f("ctx.closeGroup", { name: g["element:item"].label!.split(":")[0] }));
        await app.waitFor(`!document.querySelector('.rail .regroup[data-group="element:item"]')`);
        assert(JSON.stringify(await keys(app)) === JSON.stringify(["element:procedure/main", tex]), `${tag}: the group closed: ${await keys(app)}`);
        console.log(`PASS ${tag}`);
      } catch (e) {
        fail(tag, e);
        await app.shot("tools/ui-test/last-failure.png").catch(() => {});
      } finally {
        await app.close();
      }
    }
  }
}

// 150 % text: groups and entries fit the menu in both states.
{
  const userData = makeTempDir("mcedge-ui-data-");
  const dir = project();
  writeFileSync(join(userData, "app-state.json"), JSON.stringify({ exportFolders: {}, recent: [{ dir, name: "UI test", openedAt: new Date().toISOString() }],
    preferences: { language: "tr", theme: "dark", fontScale: 1.5, uiFont: "", codeFont: "", level: "java", mode: "advanced" } }));
  const app = await launchApp({ project: dir, userData, width: 1280, height: 720 });
  try {
    await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 30000);
    await openTile(app, "ruby");
    await openTile(app, "ruby_apple");
    await openTile(app, "main");
    for (const menu of ["collapsed", "expanded"] as const) {
      await setMenu(app, menu === "expanded");
      await app.sleep(200);
      const o = await app.eval<number>(`Math.max(0, document.documentElement.scrollWidth - innerWidth) + (() => { const m = document.querySelector(".rail .rmain"); return Math.max(0, m.scrollWidth - m.clientWidth); })()`);
      assert(o === 0, `150 % ${menu}: nothing overflows (${o})`);
      await shot(app, `groups-tr-dark-150-${menu}`);
    }
    console.log("PASS 150 %");
  } catch (e) {
    fail("150 %", e);
    await app.shot("tools/ui-test/last-failure.png").catch(() => {});
  } finally {
    await app.close();
  }
}
if (failed) process.exitCode = 1;
else console.log("PASS");
