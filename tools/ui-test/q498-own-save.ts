/**
 * Q498: the editor's own earlier save is not an outside change. A second save that left before the first one's reply
 * (so it still carries the older base) must not be merged and must not raise the merge badge; an agent's write between
 * the two saves is still merged (KUYRUK 159).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, run } from "./cdp.ts";

const project = exampleProject();
const file = join(project, "elements", "items", "ruby.json");
const stored = () => {
  const { $schema: _, ...element } = JSON.parse(readFileSync(file, "utf8"));
  return element;
};

await run(async (app) => {
  await app.waitFor(`document.querySelector(".tile")`, 30000);
  const save = (element: object, base: object) =>
    app.eval<{ merged?: { taken: string[]; conflicts: string[] } }>(
      `window.mcedge.saveElement(${JSON.stringify(project)}, "item", ${JSON.stringify(element)}, false, ${JSON.stringify(base)})`);
  const base = stored();

  await save({ ...base, name: "Ru" }, base);
  const second = await save({ ...base, name: "Ruby Gem" }, base);
  assert(!second.merged, `own save counted as an outside change: ${JSON.stringify(second.merged)}`);
  assert(stored().name === "Ruby Gem", "the later save wins");

  const before = stored();
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), stackSize: 16 }, null, 2) + "\n");
  const raced = await save({ ...before, name: "Raced" }, before);
  assert(raced.merged?.taken.includes("stackSize"), `an outside write is still merged: ${JSON.stringify(raced.merged)}`);
  assert(stored().stackSize === 16 && stored().name === "Raced", "both changes survive");
}, { project });
