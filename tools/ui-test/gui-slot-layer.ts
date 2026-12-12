/**
 * Q346: a button's and an image button's layer against slot items in the GUI editor. The "Slot items" field (below by
 * default, above) saves `slotLayer`; the canvas draws widgets in the generated screen's order: a button below the
 * slot items with the game's widgets (before labels with z <= 0), one above them after those labels and before
 * images with z > 0. Slots and labels have no such field. The generated Java is checked by
 * tools/codegen-test/slot-layer-check.ts on all five engines. Args: theme, language. Screenshots in design/346/.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, evidence, exampleProject, REPO, run, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const theme = (process.argv[2] ?? "dark") as "dark" | "light";
const lang = process.argv[3] ?? "en";
const S = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
const project = exampleProject();
const ruby = "textures/ruby.png";
addElement(project, "gui", "layergui", {
  type: 0, width: 176, height: 100,
  components: [
    { kind: "slot", x: 20, y: 20, id: 0 },
    { kind: "button", x: 14, y: 26, width: 30, height: 12, text: "Over", procedure: "" },
    { kind: "image_button", x: 22, y: 22, width: 16, height: 16, image: ruby, hoverImage: ruby, procedure: "" },
    { kind: "label", x: 10, y: 30, text: "Label", color: "" },
    { kind: "image", name: "front", x: 30, y: 30, width: 8, height: 8, image: ruby, z: 1 },
  ],
});
type W = { kind: string; slotLayer?: string };
const saved = () => (JSON.parse(readFileSync(join(project, "elements", "guis", "layergui.json"), "utf8")) as { components: W[] }).components;
const waitSaved = async (app: App) => {
  await app.sleep(500);
  await app.waitFor(`!document.querySelector(".smsg.saving")`);
};
const hasField = (app: App, label: string) =>
  app.eval<boolean>(`[...document.querySelectorAll(".guiform .frow label")].some((l) => l.textContent.trim() === ${JSON.stringify(label)})`);
/** Canvas widgets in DOM (drawing) order, by kind; the button by its text. */
const order = (app: App) => app.eval<string>(`[...document.querySelectorAll(".guistage .gwidget")].map((e) => [...e.classList].find((c) => c.startsWith("k-")).slice(2)).join(",")`);
const FIELD = S["gui.field.slotLayer"];

await run(async (app) => {
  await app.setTheme(theme);
  await app.waitFor(`document.querySelector(".tile")`);
  await app.click(".tile", "layergui", { double: true });
  await app.waitFor(`document.querySelectorAll(".guistage .gwidget").length === 5`);
  assert((await order(app)) === "slot,button,image_button,label,image", `default: buttons under the labels: ${await order(app)}`);

  await app.click(".guilist .lrow", "Over");
  await app.waitFor(`[...document.querySelectorAll(".guiform .frow label")].some((l) => l.textContent.trim() === ${JSON.stringify(FIELD)})`);
  const select = await app.eval<string[]>(`[...[...document.querySelectorAll(".guiform .frow")].find((r) => r.querySelector("label")?.textContent.trim() === ${JSON.stringify(FIELD)}).querySelectorAll("option")].map((o) => o.textContent.trim())`);
  assert(JSON.stringify(select) === JSON.stringify([S["gui.slotLayer.below"], S["gui.slotLayer.above"]]), `options in ${lang}: ${select}`);
  await app.setField(FIELD, "1", ".guiform"); // below, above
  await waitSaved(app);
  assert(saved()[1].slotLayer === "above", `button slotLayer saved: ${JSON.stringify(saved()[1])}`);
  assert((await order(app)) === "slot,image_button,label,button,image", `above button after the label, before the z 1 image: ${await order(app)}`);

  await app.click(".guilist .lrow", "ruby");
  await app.waitFor(`[...document.querySelectorAll(".guiform .frow label")].some((l) => l.textContent.trim() === ${JSON.stringify(FIELD)})`);
  await app.setField(FIELD, "1", ".guiform");
  await waitSaved(app);
  assert(saved()[2].slotLayer === "above", `image button slotLayer saved: ${JSON.stringify(saved()[2])}`);
  assert((await order(app)) === "slot,label,button,image_button,image", `both above, in list order: ${await order(app)}`);
  await app.shot(evidence(`design/346/editor-${theme}-${lang}.png`));

  // Back to below: the image button returns under the label.
  await app.setField(FIELD, "0", ".guiform");
  await waitSaved(app);
  assert(saved()[2].slotLayer === "below", `below saved: ${JSON.stringify(saved()[2])}`);
  assert((await order(app)) === "slot,image_button,label,button,image", `image button below again: ${await order(app)}`);

  await app.click(".guilist .lrow", "Label");
  await app.waitFor(`document.querySelector(".guiform .frow")`);
  assert(!(await hasField(app, FIELD)), "a label has no slot layer field");
}, { project, theme, language: lang });
console.log(`gui-slot-layer ${theme} ${lang} PASS`);
