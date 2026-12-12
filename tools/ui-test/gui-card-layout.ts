/**
 * Q361: the GUI editor's property card keeps its layout for every widget type the editor offers (9 kinds in a GUI, 3 in an
 * overlay), with the main fields and with "All properties", at 100 % and 150 % text, in en and tr, dark and light.
 * Per widget it measures: the help text (width, height, lines, not clipped), no horizontal overflow of the card and its body, every
 * label whole (not cut, not broken inside a word) and every control inside the card.
 *   node tools/ui-test/gui-card-layout.ts            all combinations
 *   node tools/ui-test/gui-card-layout.ts quick      tr dark only, 100 % and 150 %
 * Screenshots go to design/361/ (UPDATE_EVIDENCE=1) or .ui-out/.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { makeTempDir } from "../test-temp.ts";
import { assert, evidence, exampleProject, launchApp, REPO, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const SHOTS = process.env.CARD_SHOTS ?? "design/361";
const quick = process.argv.includes("quick");
let failed = false;

const gui = [
  { kind: "label", x: 8, y: 6, width: 100, height: 10, text: "Ruby machine" },
  { kind: "button", x: 100, y: 20, width: 60, height: 20, text: "Craft", procedure: "on_craft" },
  { kind: "image_button", x: 100, y: 44, width: 20, height: 20, image: "textures/ruby.png", procedure: "on_craft" },
  { kind: "toggle_button", x: 124, y: 44, width: 20, height: 20, procedure: "on_craft" },
  { kind: "text_field", x: 8, y: 20, width: 80, height: 14, text: "name" },
  { kind: "checkbox", x: 8, y: 60, width: 80, height: 12, text: "Auto" },
  { kind: "image", x: 8, y: 80, width: 24, height: 24, image: "textures/ruby.png" },
  { kind: "state_image", x: 40, y: 80, width: 24, height: 24, stateProcedure: "meter_level",
    states: [{ image: "textures/ruby.png" }, { image: "textures/ruby_block.png" }] },
  { kind: "slot", x: 20, y: 120, id: 0 },
];
const overlay = [
  { kind: "label", x: 20, y: 20, text: "Mana" },
  { kind: "image", x: 60, y: 20, width: 24, height: 24, image: "textures/ruby.png" },
  { kind: "state_image", x: 100, y: 20, width: 24, height: 24, stateProcedure: "meter_level", states: [{ image: "textures/ruby.png" }, { image: "textures/ruby_block.png" }] },
];

function project() {
  const dir = exampleProject();
  addElement(dir, "procedure", "meter_level", { returnType: "number" });
  addElement(dir, "procedure", "on_craft", {});
  addElement(dir, "gui", "machine", { type: 1, width: 176, height: 166, components: gui });
  addElement(dir, "overlay", "mana_hud", { components: overlay });
  return dir;
}

interface Measure { help: { w: number; h: number; lines: number; clipped: boolean; text: string }[]; hOverflow: number; labels: string[]; controls: string[]; rows: number; card: { w: number; h: number } }

/** Runs in the page: measures the open card (its body is scrolled, so only horizontal limits and per-element clipping count). */
const MEASURE = `(() => {
  const card = document.querySelector(".gcard"), body = card.querySelector(".gcardbody"), br = body.getBoundingClientRect(), cr = card.getBoundingClientRect();
  const out = { help: [], hOverflow: Math.max(0, body.scrollWidth - body.clientWidth) + Math.max(0, card.scrollWidth - card.clientWidth), labels: [], controls: [], rows: 0, card: { w: cr.width, h: cr.height } };
  const shown = (e) => e.offsetParent !== null && !!e.getBoundingClientRect().width;
  for (const h of body.querySelectorAll(".fhelp, .hint")) {
    if (!shown(h)) continue;
    const r = h.getBoundingClientRect(), lh = parseFloat(getComputedStyle(h).lineHeight) || parseFloat(getComputedStyle(h).fontSize) * 1.3;
    out.help.push({ w: r.width, h: r.height, lines: Math.round(r.height / lh), clipped: h.scrollHeight > h.clientHeight + 1 || h.scrollWidth > h.clientWidth + 1 || r.right > br.right + 1 || r.left < br.left - 1, text: h.textContent.slice(0, 40) });
  }
  for (const row of body.querySelectorAll(".frow")) {
    if (!shown(row)) continue;
    out.rows++;
    const l = row.querySelector(":scope > label, :scope > .flabel");
    const lab = row.matches("label") ? row.querySelector(".flabel") : l;
    if (lab) {
      const r = lab.getBoundingClientRect(), text = lab.textContent.trim();
      const words = text.split(/\\s+/);
      // Cut: the label overflows its box, leaves the card, or is narrower than its longest word needs (a word broken across lines).
      const probe = document.createElement("span"); probe.style.cssText = "position:absolute;visibility:hidden;white-space:nowrap;font:" + getComputedStyle(lab).font;
      probe.textContent = words.reduce((a, b) => (b.length > a.length ? b : a), ""); document.body.appendChild(probe);
      const need = probe.getBoundingClientRect().width; probe.remove();
      if (lab.scrollWidth > lab.clientWidth + 1 || lab.scrollHeight > lab.clientHeight + 1 || r.right > br.right + 1 || r.left < br.left - 1 || r.width + 1 < need) out.labels.push(text + " (w " + Math.round(r.width) + " need " + Math.round(need) + ")");
    }
    for (const c of row.querySelectorAll("input:not([type=hidden]), select, textarea, button")) {
      if (!shown(c)) continue;
      const r = c.getBoundingClientRect();
      if (r.right > br.right + 1 || r.left < br.left - 1 || (r.width < 18 && c.type !== "checkbox")) out.controls.push((row.dataset.field || row.textContent.slice(0, 20)) + " " + c.tagName + " x " + Math.round(r.left - br.left) + ".." + Math.round(r.right - br.left) + " of " + Math.round(br.width));
    }
  }
  return out;
})()`;

const open = async (app: App, name: string) => {
  await app.eval(`document.getElementById("target")?.removeAttribute("id"); [...document.querySelectorAll(".tile")].find((t) => t.querySelector(".tname")?.textContent === ${JSON.stringify(name)}).id = "target"`);
  await app.click("#target", undefined, { double: true });
  await app.waitFor(`document.querySelector(".guistage")`, 15000);
  await app.sleep(500);
};
const select = async (app: App, kind: string) => {
  await app.eval(`document.querySelector(".gwidget.k-${kind}").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }))`);
  await app.waitFor(`document.querySelector(".gcard")`);
  await app.sleep(250);
};

/** The whole window as the user sees it (the harness's own shot crops a zoomed page, so 150 % text is taken through the protocol). */
const snap = async (app: App, file: string) => {
  const path = resolve(REPO, evidence(file));
  mkdirSync(dirname(path), { recursive: true });
  const { data } = await app.cdp("Page.captureScreenshot", { format: "png" });
  writeFileSync(path, Buffer.from(data, "base64"));
  console.log(`screenshot ${evidence(file)}`);
};
const scales = [1, 1.5];
for (const lang of quick ? ["tr"] : ["en", "tr"]) {
  for (const theme of quick ? ["dark"] as const : ["dark", "light"] as const) {
    for (const scale of scales) {
      const tag = `${lang}-${theme}-${scale === 1 ? "100" : "150"}`;
      for (const [element, kinds] of [["machine", gui.map((w) => w.kind)], ["mana_hud", overlay.map((w) => w.kind)]] as const) {
      const userData = makeTempDir("mcedge-ui-data-");
      const dir = project();
      writeFileSync(join(userData, "app-state.json"), JSON.stringify({ exportFolders: {}, recent: [{ dir, name: "UI test", openedAt: new Date().toISOString() }],
        preferences: { language: lang, theme, fontScale: scale, uiFont: "", codeFont: "", level: "java", mode: "advanced" } }));
      const app = await launchApp({ project: dir, userData, language: lang, theme, width: 1280, height: 720 });
      try {
        await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 30000);
        {
          await open(app, element);
          if (await app.eval<boolean>(`!!document.querySelector(".gdrawerbtn[aria-expanded=true]")`)) await app.click(".gdrawerbtn");
          for (const kind of kinds) {
            await select(app, kind);
            for (const all of [false, true]) {
              const isOpen = await app.eval<boolean>(`document.querySelector(".gcardall")?.getAttribute("aria-expanded") === "true"`);
              if (await app.eval<boolean>(`!!document.querySelector(".gcardall")`) && isOpen !== all) { await app.click(".gcardall"); await app.sleep(200); }
              else if (all && !(await app.eval<boolean>(`!!document.querySelector(".gcardall")`))) continue;
              const m = await app.eval<Measure>(MEASURE);
              const name = `${element === "machine" ? "gui" : "overlay"}-${kind}${all ? "-all" : ""}`;
              const bad: string[] = [];
              if (m.hOverflow > 0) bad.push(`horizontal overflow ${m.hOverflow}px`);
              for (const h of m.help) {
                if (h.clipped) bad.push(`help clipped "${h.text}"`);
                if (h.w < 150) bad.push(`help squished "${h.text}" ${Math.round(h.w)}px wide, ${h.lines} lines, ${Math.round(h.h)}px high`);
                if (h.lines > 8) bad.push(`help too tall "${h.text}" ${h.lines} lines`);
              }
              for (const l of m.labels) bad.push(`label cut ${l}`);
              for (const c of m.controls) bad.push(`control outside ${c}`);
              if (m.rows === 0) bad.push("no rows");
              if (bad.length) { failed = true; console.error(`FAIL ${tag} ${name}: ${bad.join("; ")}`); }
              else if (kind === "state_image" || kind === "button") console.log(`ok ${tag} ${name}: ${m.rows} rows, help ${m.help.map((h) => `${Math.round(h.w)}x${Math.round(h.h)}/${h.lines}`).join(" ") || "-"}`);
              if (kind === "state_image" && all) await app.eval(`document.querySelector(".gcardbody .listctl")?.scrollIntoView({ block: "start" })`);
              if (kind === "state_image" || kind === "button" || kind === "label") await snap(app, `${SHOTS}/${tag}-${name}.png`);
            }
          }
        }
      } catch (e) {
        failed = true;
        console.error(`FAIL ${tag}: ${(e as Error).message}`);
        await app.shot(evidence(`${SHOTS}/fail-${tag}.png`)).catch(() => {});
      } finally {
        await app.close();
      }
      }
    }
  }
}
assert(!failed, "the property card layout has problems (see FAIL lines)");
console.log("PASS");
