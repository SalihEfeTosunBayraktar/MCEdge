/**
 * Q392: a field or type the engine's Minecraft version cannot have shows "not in this version" instead of "not generated".
 * On forge-1.16.5 a painting's title and author (and the armor trim type) are unavailable; on neoforge-1.21.5 the same
 * elements show no such marker. Real generator gaps keep the old marker. Args: language (en|tr), theme (dark|light).
 * Screenshots go to design/392/<what>-<theme>-<lang>.png. Needs `npm run build:app`; hidden window.
 *   node tools/ui-test/not-in-version.ts [en|tr] [dark|light]
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, evidence, exampleProject, launchApp, REPO, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on; the test needs the Electron app");

const strings = (language: string) => JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${language}.json`), "utf8")) as Record<string, string>;
const languages = process.argv[2] ? [process.argv[2]] : ["en", "tr"];
const themes = (process.argv[3] ? [process.argv[3]] : ["dark", "light"]) as ("dark" | "light")[];

const openTile = async (app: App, id: string) => {
  await app.key("Escape");
  await app.eval(`document.querySelectorAll(".rail .rtab")[0].click()`);
  await app.waitFor(`document.querySelector(".tiles .tile")`);
  await app.eval(`[...document.querySelectorAll(".tile:not(.foldertile)")].find((e) => (e.querySelector("code")?.textContent ?? e.textContent.slice(0, ${id.length})) === ${JSON.stringify(id)}).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
  await app.waitFor(`document.querySelector(".edhead")`, 15000);
  await app.sleep(700);
};
const pick = async (app: App, name: string) => {
  await app.click(".enginebtn");
  await app.click(".menuwrap .menulist button", name);
  await app.waitFor(`document.querySelector(".enginebtn").textContent.trim() === ${JSON.stringify(name)}`);
};
const engineName = (app: App, version: string) =>
  app.eval<string[]>(`(async () => { await document.querySelector(".enginebtn").click(); const n = [...document.querySelectorAll(".menuwrap .menulist button")].map((x) => x.textContent.trim()); document.querySelector(".enginebtn").click(); return n; })()`)
    .then((names) => names.find((n) => n.includes(version)) ?? assert(false, `no engine for ${version}: ${names.join(", ")}`));
const marks = (app: App) => app.eval<{ ver: string[]; gap: string[] }>(`({
  ver: [...document.querySelectorAll(".frow .genmark.ver")].map((m) => m.getAttribute("aria-label")),
  gap: [...document.querySelectorAll(".frow .genmark:not(.ver):not(.part)")].map((m) => m.getAttribute("aria-label")),
})`);

for (const language of languages) {
  const t = strings(language);
  for (const theme of themes) {
    const project = exampleProject();
    addElement(project, "painting", "sunset", { title: "Sunset", author: "Me" });
    addElement(project, "armor_trim", "ember", {});
    addElement(project, "block", "slab", {});
    const app = await launchApp({ project, language, theme });
    try {
      await app.waitFor(`document.querySelector(".tiles .tile")`, 60000);
      const shot = (what: string) => app.shot(evidence(`design/392/${what}-${theme}-${language}.png`));
      const old = await engineName(app, "1.16.5");
      await pick(app, old);

      // Painting: title and author do not exist in 1.16.5.
      await openTile(app, "sunset");
      let m = await marks(app);
      assert(m.ver.length >= 2, `painting on 1.16.5: title and author marked not in this version, got ${m.ver.length}`);
      assert(m.ver.every((label) => label.startsWith(t["editor.notInVersion"])), `marker text starts with "${t["editor.notInVersion"]}": ${m.ver.join(" | ")}`);
      assert(m.ver.every((label) => label.includes("1.16.5")), `marker names the version: ${m.ver.join(" | ")}`);
      await shot("painting-1.16.5");

      // armor_trim: the whole type is newer than 1.16.5.
      await openTile(app, "ember");
      const head = await app.eval<string>(`document.querySelector(".edhead .genbadge")?.textContent.trim() ?? ""`);
      assert(head === t["editor.notInVersion"], `armor_trim badge "${head}" is "${t["editor.notInVersion"]}"`);
      const notice = await app.eval<string>(`document.querySelector(".notice")?.textContent ?? ""`);
      assert(notice.includes("1.16.5"), `armor_trim notice names the version: ${notice}`);
      await shot("armor-trim-1.16.5");

      // A real gap keeps the old marker: block.disableOffset is generated on no engine, and exists in every version.
      await openTile(app, "slab");
      // Pages mount as they near the view: scroll through them until the row is there.
      await app.eval(`(async () => { for (const page of document.querySelectorAll(".pgsec")) { page.scrollIntoView(); await new Promise((r) => setTimeout(r, 150)); if (document.querySelector('.frow[data-field="disableOffset"]')) return; } })()`);
      const gapRow = await app.eval<{ found: boolean; ver: number; gap: number }>(`(() => { const row = document.querySelector('.frow[data-field="disableOffset"]'); return { found: !!row, ver: row?.querySelectorAll(".genmark.ver").length ?? 0, gap: row?.querySelectorAll(".genmark:not(.ver):not(.part)").length ?? 0 }; })()`);
      assert(gapRow.found, "block.disableOffset row is in the block editor");
      assert(gapRow.ver === 0, "block.disableOffset on 1.16.5 has no not-in-version marker");
      assert(gapRow.gap === 1, `block.disableOffset keeps the not-generated marker (found ${gapRow.gap})`);
      await shot("block-1.16.5");

      // The same elements on a 1.21.5 engine: painting fields exist, armor_trim is generated.
      await pick(app, await engineName(app, "1.21.5"));
      await openTile(app, "sunset");
      assert((await marks(app)).ver.length === 0, "painting on 1.21.5 has no not-in-version marker");
      await openTile(app, "ember");
      assert(!(await app.eval<boolean>(`!!document.querySelector(".edhead .genbadge")`)), "armor_trim on 1.21.5 has no badge");
      await shot("armor-trim-1.21.5");
      console.log(`PASS ${language} ${theme}`);
    } finally {
      await app.close();
    }
  }
}
