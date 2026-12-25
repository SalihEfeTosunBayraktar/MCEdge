// Writes the project of look-tests.sh: a copy of the test project (make.ts first) and what only that script needs: leaves with
// a chosen falling particle, leaves without one, an overlay above cows, /lookholo, which shows both holograms of the
// test project, and commands that open its GUIs and close them.
// usage: node tools/codegen-test/look-project.ts <output dir>
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";

const dir = process.argv[2];
const from = join(import.meta.dirname, "project");
mkdirSync(dir, { recursive: true });
rmSync(join(dir, "elements"), { recursive: true, force: true });
for (const part of ["mcedge.json", "variables.json", "elements", "models", "structures", "textures"]) cpSync(join(from, part), join(dir, part), { recursive: true });
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
const leaves = { texture: "textures/ruby_block.png", blockBase: "Leaves" };
write("block", "look_leaves", { ...leaves, name: "Look Leaves", leavesParticleType: "minecraft:falling_water", leavesParticleChance: 0.5 });
write("block", "look_leaves_plain", { ...leaves, name: "Look Leaves Plain" });
write("command", "lookholo", { commandName: "lookholo", permissionLevel: "No requirement", argsxml: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [
  { block: "start" },
  { block: "hologram_place", fields: { hologram: "shop_sign" }, inputs: { name: "shop", x: 8, y: 100, z: 80, duration: 0 } },
  { block: "hologram_attach", fields: { hologram: "name_tag" }, inputs: { name: "tag", entity: { block: "dep_entity", fields: { dep: "entity" } }, duration: 0 } },
] }] } });
write("overlay", "look_card", { overlayTarget: "AboveEntity", worldTarget: "Entity", worldEntity: "minecraft:cow", components: [{ kind: "label", name: "card", x: 0, y: 0, text: "Cow card", color: "#FFFF55", background: "#000000", backgroundOpacity: 50 }] });
const forPlayer = (name: string, block: Record<string, unknown>) => write("command", name, { commandName: name, permissionLevel: "No requirement", argsxml: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [
  { block: "start" }, { ...block, inputs: { entity: { block: "dep_entity", fields: { dep: "entity" } } } },
] }] } });
for (const gui of ["ruby_gui", "styled_gui", "trade_gui"]) forPlayer(`look_${gui}`, { block: "gui_open", fields: { gui } });
forPlayer("look_close", { block: "gui_close" });
console.log("wrote", dir);
