/**
 * Q516: the bar widget in the GUI and overlay editors. The canvas draws the track and the part its own numbers fill, in
 * whole GUI pixels, a texture cropped (not squeezed) to it; the direction, the numbers and the procedures save; Add
 * widget makes one in a GUI and in an overlay. The generator is checked by tools/codegen-test/q516-bar-check.ts, MCP by
 * tools/mcp-test/surface.ts. Args: theme, language. Screenshots in design/516/.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, REPO, run, type App, evidence } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const theme = (process.argv[2] ?? "dark") as "dark" | "light";
const lang = process.argv[3] ?? "en";
const S = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
const project = exampleProject();
addElement(project, "procedure", "boss_health", { returnType: "number" });
const track = { background: "#000000", backgroundOpacity: 60 };
addElement(project, "gui", "bars", { type: 0, width: 176, height: 100, components: [
  { kind: "bar", name: "hp", x: 10, y: 10, width: 100, height: 8, value: 75, maximum: 100, color: "#c03030", ...track },
  { kind: "bar", name: "mana", x: 10, y: 30, width: 48, height: 48, value: 1, maximum: 4, direction: "up", image: "textures/ruby_block.png", ...track },
] });
addElement(project, "overlay", "bosshud", { components: [{ kind: "bar", x: 113, y: 20, width: 200, height: 6, value: 130, maximum: 200, color: "#8040c0", ...track }] });
type W = Record<string, unknown> & { kind: string };
const saved = (folder: string, id: string) => (JSON.parse(readFileSync(join(project, "elements", folder, `${id}.json`), "utf8")) as { components: W[] }).components;
const waitSaved = async (app: App) => {
  await app.sleep(500);
  await app.waitFor(`!document.querySelector(".smsg.saving")`);
};
/** The filled part of the n-th bar as shares of the bar: left, top, width, height in percent; and its texture's width as a share of the bar's. */
const part = (n: number) => `(() => {
  const w = document.querySelectorAll(".guistage .gwidget.k-bar")[${n}], bar = w.querySelector(".gbar").getBoundingClientRect(), f = w.querySelector(".gbarfill").getBoundingClientRect();
  const pic = w.querySelector(".gbarfill img, .gbarfill canvas")?.getBoundingClientRect();
  const p = (v, of) => Math.round(v / of * 100);
  return [p(f.left - bar.left, bar.width), p(f.top - bar.top, bar.height), p(f.width, bar.width), p(f.height, bar.height), pic ? p(pic.width, bar.width) + "x" + p(pic.height, bar.height) + "@" + p(pic.top - bar.top, bar.height) : ""].join(" ").trim();
})()`;

await run(async (app) => {
  await app.setTheme(theme);
  await app.waitFor(`document.querySelector(".tile")`);
  await app.click(".tile", "bars", { double: true });
  await app.waitFor(`document.querySelectorAll(".guistage .gwidget.k-bar").length === 2 && document.querySelector(".guistage .gbarfill img")`);
  assert(await app.eval<string>(part(0)) === "0 0 75 100", `three quarters from the left: ${await app.eval<string>(part(0))}`);
  assert(await app.eval<string>(part(1)) === "0 75 100 25 100x100@0", `a quarter from the bottom, the texture whole and cropped: ${await app.eval<string>(part(1))}`);
  assert(await app.eval<string>(`getComputedStyle(document.querySelector(".guistage .gbarfill")).backgroundColor`) === "rgb(192, 48, 48)", "fill colour");

  await app.click(".guilist .lrow", "hp");
  await app.waitFor(`[...document.querySelectorAll(".guiform .frow > label")].some((l) => l.textContent.includes(${JSON.stringify(S["gui.field.valueProcedure"])}))`);
  const labels = await app.eval<string[]>(`[...document.querySelectorAll(".guiform .frow > label")].map((l) => l.textContent.replace("*", "").trim())`);
  for (const key of ["valueProcedure", "value", "maxProcedure", "maximum", "direction"]) assert(labels.includes(S[`gui.field.${key}`]), `field ${S[`gui.field.${key}`]}: ${labels}`);
  await app.shot(evidence(`design/516/gui-${theme}-${lang}.png`));
  await app.setField(S["gui.field.value"], "20", ".guiform");
  await app.setField(S["gui.field.maximum"], "50", ".guiform");
  await app.setField(S["gui.field.direction"], "1", ".guiform"); // right, left, up, down
  await app.setField(S["gui.field.valueProcedure"], "boss_health", ".guiform");
  await waitSaved(app);
  const w = saved("guis", "bars")[0];
  assert(w.value === 20 && w.maximum === 50 && w.direction === "left" && w.valueProcedure === "boss_health", `numbers, direction, procedure saved: ${JSON.stringify(w)}`);
  assert(await app.eval<string>(part(0)) === "60 0 40 100", `two fifths from the right: ${await app.eval<string>(part(0))}`);

  await app.click(".abtn", S["gui.add"]);
  await app.click(".menulist button", S["gui.kind.bar"]);
  await waitSaved(app);
  const added = saved("guis", "bars").at(-1)!;
  assert(added.kind === "bar" && added.width === 80 && added.height === 8 && added.maximum === 100, `new bar: ${JSON.stringify(added)}`);
  await app.shot(evidence(`design/516/added-${theme}-${lang}.png`));

  await app.click(".ctxbar [data-crumb=section]");
  await app.sleep(300);
  await app.click(".tile", "bosshud", { double: true });
  await app.waitFor(`document.querySelector(".guistage .gbarfill")`);
  assert(await app.eval<string>(part(0)) === "0 0 65 100", `overlay bar: ${await app.eval<string>(part(0))}`);
  await app.click(".abtn", S["gui.add"]);
  const offered = await app.eval<string[]>(`[...document.querySelectorAll(".menulist button")].map((b) => b.textContent.trim())`);
  assert(offered.includes(S["gui.kind.bar"]), `overlay offers the bar: ${offered}`);
  await app.key("Escape");
  await app.shot(evidence(`design/516/overlay-${theme}-${lang}.png`));
}, { project, theme, language: lang });
