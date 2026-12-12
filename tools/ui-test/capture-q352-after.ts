/**
 * Q352 phase 8: the "after" screenshots of the new layout (not a test, run by hand; listed in run-all's NOT_TESTS).
 * en/tr x dark/light x 100 %/150 % text at 1280x720, each with the left menu collapsed and expanded: the Mod elements
 * grid, the element editor, the GUI editor, the texture editor, Resources and Settings -> design/352/after/.
 *   node tools/ui-test/capture-q352-after.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { writePng } from "../../src/generator/png.ts";
import { makeTempDir } from "../test-temp.ts";
import { exampleProject, launchApp, REPO, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = "design/352/after";
const components = [
  { kind: "label", x: 8, y: 6, width: 100, height: 10, text: "Ruby machine" },
  { kind: "button", x: 100, y: 20, width: 60, height: 20, text: "Craft" },
  { kind: "slot", x: 20, y: 30, id: 0 }, { kind: "slot", x: 44, y: 30, id: 1 },
  { kind: "checkbox", x: 8, y: 60, width: 80, height: 12, text: "Auto" },
];
const solid = (width: number, height: number) => {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i++) data[i] = i % 4 === 3 ? 255 : 120 + (i % 7);
  return writePng({ width, height, data });
};
const project = () => {
  const dir = exampleProject();
  mkdirSync(join(dir, "textures", "entity"), { recursive: true });
  writeFileSync(join(dir, "textures", "entity", "zomb.png"), solid(64, 64));
  addElement(dir, "living_entity", "zomb", { name: "Zomb", mobModelName: "Biped", mobModelTexture: "textures/entity/zomb.png" });
  addElement(dir, "block", "lamp", { name: "Ruby Lamp" });
  addElement(dir, "gui", "machine", { type: 1, width: 176, height: 166, components });
  return dir;
};
const tile = async (app: App, name: string) => {
  await app.eval(`document.getElementById("target")?.removeAttribute("id"); [...document.querySelectorAll(".tile")].find((t) => t.querySelector(".tname")?.textContent === ${JSON.stringify(name)}).id = "target"`);
  await app.click("#target", undefined, { double: true });
};
const section = async (app: App, id: string) => {
  await app.click(`.rtab[data-section=${id}]`);
  await app.sleep(300);
};
const back = async (app: App) => {
  await app.click(".ctxbar [data-crumb=section]");
  await app.sleep(300);
};
let count = 0;
for (const lang of ["en", "tr"] as const) {
  for (const theme of ["dark", "light"] as const) {
    for (const scale of [1, 1.5]) {
      const tag = `${lang}-${theme}-${scale === 1 ? "100" : "150"}`;
      const userData = makeTempDir("mcedge-ui-data-");
      const dir = project();
      writeFileSync(join(userData, "app-state.json"), JSON.stringify({ exportFolders: {}, recent: [{ dir, name: "UI test", openedAt: new Date().toISOString() }],
        preferences: { language: lang, theme, fontScale: scale, uiFont: "", codeFont: "", level: "java", mode: "advanced" } }));
      const app = await launchApp({ project: dir, userData, width: 1280, height: 720 });
      try {
        await app.waitFor(`document.querySelectorAll(".tile").length > 1 && document.querySelector(".rail")`, 30000);
        for (const menu of ["collapsed", "expanded"]) {
          if ((menu === "expanded") !== (await app.eval<boolean>(`document.querySelector(".rail").classList.contains("wide")`))) await app.click(".rtoggle");
          const shot = async (screen: string) => {
            // The default screenshot of a zoomed window shows only its top-left corner: clip the whole 1280x720 window instead.
            const r = await app.cdp("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 1280, height: 720, scale: 1 } });
            const path = resolve(REPO, `${OUT}/${screen}-${tag}-${menu}.png`);
            mkdirSync(dirname(path), { recursive: true });
            await app.sleep(150);
            writeFileSync(path, Buffer.from(r.data, "base64"));
            count++;
          };
          await section(app, "elements");
          if (!(await app.eval<boolean>(`!!document.querySelector(".tiles")`))) await back(app);
          await shot("grid");
          await tile(app, "Ruby Lamp");
          await app.waitFor(`document.querySelector(".pgsec")`, 15000);
          await app.sleep(500);
          await shot("element-editor");
          await back(app);
          await tile(app, "machine");
          await app.waitFor(`document.querySelector(".guistage")`, 15000);
          await app.sleep(800);
          await shot("gui-editor");
          await back(app);
          await section(app, "resources");
          await app.sleep(500);
          await shot("resources");
          await app.click(".texcell", "zomb.png", { double: true });
          await app.waitFor(`document.querySelector(".paintcanvas")`, 15000);
          await app.sleep(800);
          await shot("texture-editor");
          await back(app);
          await section(app, "settings");
          await app.sleep(500);
          await shot("settings");
        }
        console.log(`PASS ${tag}`);
      } catch (e) {
        process.exitCode = 1;
        console.error(`FAIL ${tag}: ${(e as Error).message}`);
        await app.shot(`.ui-out/capture-fail-${tag}.png`).catch(() => {});
      } finally {
        await app.close();
      }
    }
  }
}
console.log(`${count} screenshots`);
