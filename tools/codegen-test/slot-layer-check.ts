// Q346: a button or image_button with slotLayer "above" is drawn over the slots' items. The screen adds it as a child
// only (clicks, no drawing with the renderables) and draws it itself after the slot pass: in renderLabels on 1.16.5 and
// 1.21.5 (moved back by leftPos/topPos, at depth 250 and up, below the carried item), in extractContents after
// super.extractContents in a new stratum on 26.x. Default buttons, invisible ones and other GUIs are unchanged, and an
// image with z 1 still goes over the above buttons.
// Generates the test project (no Gradle) on every engine and reads SlotLayerGuiScreen.java / RubyGuiScreen.java.
// Run make.ts first when spec.ts changed.
// usage: node tools/codegen-test/slot-layer-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const T = import.meta.dirname;
const ROOT = join(T, "../..");
type W = { kind: string; name?: string; slotLayer?: string; invisible?: boolean; textScale?: number; z?: number };
const widgets = JSON.parse(readFileSync(join(T, "project/elements/guis/slot_layer_gui.json"), "utf8")).components as W[];
const at = (test: (w: W) => boolean) => {
  const i = widgets.findIndex(test);
  assert.ok(i >= 0, "spec widget present");
  return i;
};
const UNDER = at((w) => w.name === "under"), OVER = at((w) => w.name === "over"), SMALL = at((w) => w.name === "small_over");
const IMAGE_BUTTON = at((w) => w.kind === "image_button" && w.slotLayer === "above");
const HIDDEN = at((w) => w.kind === "button" && w.invisible === true);
const FRONT_IMAGE = at((w) => w.kind === "image" && w.z === 1);
const ABOVE = [OVER, IMAGE_BUTTON, SMALL];

/** The body of the method whose declaration contains `head` (to its closing brace at 4 spaces). */
const method = (src: string, head: string) => {
  const start = src.indexOf(head);
  assert.ok(start >= 0, `method ${head}`);
  return src.slice(start, src.indexOf("\n    }", start));
};

for (const engine of ["forge-1.16.5", "neoforge-1.21.5", "neoforge-26.3", "fabric-1.21.5", "fabric-26.3"]) {
  const gen = spawnSync("node", ["src/cli.ts", "build", join(T, "project"), "--target", engine, "--no-gradle"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(gen.status, 0, `${engine}: generate failed\n${gen.stdout}${gen.stderr}`);
  const dir = join(T, "project/out", engine, "src/main/java/dev/mcedge/wavethree/client/gui");
  const screen = readFileSync(join(dir, "SlotLayerGuiScreen.java"), "utf8");
  const legacy = engine === "forge-1.16.5", v26 = engine.endsWith("26.3");
  const plainAdd = legacy ? "addButton" : "addRenderableWidget";
  for (const i of ABOVE) assert.ok(screen.includes(`this.widget${i} = this.addWidget(`), `${engine}: above widget ${i} is a child only`);
  for (const i of [UNDER, HIDDEN]) assert.ok(screen.includes(`this.widget${i} = this.${plainAdd}(`), `${engine}: widget ${i} keeps ${plainAdd}`);
  // Where the above buttons are drawn, in list order, and the z 1 image after them.
  const pass = v26 ? method(screen, "public void extractContents(net.minecraft.client.gui.GuiGraphicsExtractor g, int mouseX") : method(screen, "protected void renderLabels(");
  const draw = (i: number) => pass.indexOf(v26 ? `this.widget${i}.extractRenderState(g, mouseX, mouseY, a);` : `this.widget${i}.render(g, mouseX, mouseY, 0.0F);`);
  const places = ABOVE.map(draw);
  places.forEach((p, k) => assert.ok(p > 0, `${engine}: above widget ${ABOVE[k]} drawn in the after-slots pass\n${pass}`));
  assert.deepEqual([...places].sort((a, b) => a - b), places, `${engine}: above widgets in list order`);
  for (const i of [UNDER, HIDDEN]) assert.equal(draw(i), -1, `${engine}: widget ${i} not drawn again`);
  const image = pass.indexOf(`slot_layer_gui_${FRONT_IMAGE}.png`);
  assert.ok(image > Math.max(...places), `${engine}: z 1 image after the above buttons`);
  if (v26) {
    assert.ok(pass.indexOf("super.extractContents(g, mouseX, mouseY, a);") < places[0], `${engine}: after the container's contents`);
    for (const i of ABOVE) assert.ok(pass.slice(0, draw(i)).trimEnd().endsWith("g.nextStratum();"), `${engine}: widget ${i} in its own stratum`);
  } else {
    const translate = legacy ? "g.translate((double) -this.leftPos, (double) -this.topPos, 0.0D);" : "g.pose().translate((float) -this.leftPos, (float) -this.topPos, 0.0F);";
    for (const [k, i] of ABOVE.entries()) {
      const before = pass.slice(0, draw(i));
      assert.ok(before.trimEnd().endsWith(translate), `${engine}: widget ${i} moved back to screen coordinates`);
      assert.ok(before.includes(legacy ? `g.translate(0.0D, 0.0D, ${250 + k}.0D);` : `g.pose().translate(0.0F, 0.0F, ${250 + k}.0F);`), `${engine}: widget ${i} at depth ${250 + k}`);
    }
  }
  // The scaled text of the above button is drawn with it, not with the labels under the items.
  const label = `"gui.wavethree.slot_layer_gui.small_over"`;
  const labels = v26 ? method(screen, "protected void extractLabels(") : pass.slice(0, places[0]);
  assert.ok(!labels.includes(label), `${engine}: scaled text of the above button not drawn under the items`);
  assert.ok(pass.indexOf(label) > places[2], `${engine}: scaled text drawn after its above button`);
  // A GUI without above buttons is generated as before: no addWidget, no buttons drawn by the screen.
  const ruby = readFileSync(join(dir, "RubyGuiScreen.java"), "utf8");
  assert.ok(!ruby.includes("addWidget(") && !/this\.widget\d+\.(render|extractRenderState)\(g,/.test(ruby), `${engine}: ruby_gui unchanged`);
  console.log(`${engine}: OK`);
}
console.log("slot-layer-check OK");
