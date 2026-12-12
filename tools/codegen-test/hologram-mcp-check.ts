// Q288: hologram elements through a real stdio MCP connection, on a copy of the codegen test project: the generic element
// tools create, read and update a hologram, invalid values are reported, procedure_blocks lists the hologram blocks,
// find_references sees the procedure placing a hologram, and the generator writes holograms.json, the icon images and
// the lang keys of the text lines. usage: node tools/codegen-test/hologram-mcp-check.ts
import assert from "node:assert/strict";
import { cpSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { makeTempDir } from "../test-temp.ts";

const root = join(import.meta.dirname, "../..");
const dir = join(makeTempDir("mcedge-hologram-mcp-"), "p");
cpSync(join(import.meta.dirname, "project"), dir, { recursive: true, filter: (from) => !from.includes(`${join("project", "out")}`) });
const client = new Client({ name: "mcedge-hologram-test", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: "node", args: ["src/cli.ts", "mcp", dir], cwd: root }));
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  const text = r.content.map((c) => c.text).join("\n");
  assert.ok(!r.isError, `${name}: ${text}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};
try {
  assert.match(JSON.stringify(await call("list_element_types")), /"hologram"/);
  assert.match(JSON.stringify(await call("element_type_schema", { type: "hologram" })), /viewDistance/);

  const created = await call("create_element", { type: "hologram", id: "quest_board", values: {
    lines: [{ kind: "text", text: "Quests" }, { kind: "icon", icon: "textures/ruby.png", size: 12 }, { kind: "item", item: "minecraft:emerald", size: 16 }],
    facing: "fixed", rotation: 180, appear: ["scale"], duration: 0 } });
  assert.equal(created.element.lines.length, 3);
  assert.equal(created.element.viewDistance, 32, "type defaults fill the rest");
  assert.deepEqual(created.issues, []);
  const updated = await call("update_element", { type: "hologram", id: "quest_board", values: { scale: 2, viewDistance: 64, disappear: ["fade", "slide_up"] } });
  assert.equal(updated.element.scale, 2);
  assert.equal((await call("read_element", { type: "hologram", id: "quest_board" })).viewDistance, 64);
  const bad = await call("update_element", { type: "hologram", id: "quest_board", values: { viewDistance: 999 } });
  assert.ok(JSON.stringify(bad.issues).includes("viewDistance"), "a view distance over the maximum is a problem");
  await call("update_element", { type: "hologram", id: "quest_board", values: { viewDistance: 64 } });

  const blocks = await call("procedure_blocks", { category: "holograms" });
  const ids = (blocks.blocks ?? blocks).map((b: { id: string }) => b.id);
  assert.deepEqual(ids, ["hologram_place", "hologram_attach", "hologram_set_line", "hologram_remove"]);
  const place = (blocks.blocks ?? blocks).find((b: { id: string }) => b.id === "hologram_place");
  assert.deepEqual(place.fields.map((f: { name: string; registry?: string }) => [f.name, f.registry]), [["hologram", "hologram_element"]]);
  assert.deepEqual(place.inputs.map((i: { name: string }) => i.name), ["name", "x", "y", "z", "duration"]);

  assert.match(JSON.stringify(await call("find_references", { type: "hologram", id: "shop_sign" })), /hologram_blocks/, "the procedure placing shop_sign uses it");

  await call("regenerate_code", { engines: ["neoforge-26.3"] });
  const out = join(dir, "out/neoforge-26.3/src/main/resources/assets/wavethree");
  const data = JSON.parse(readFileSync(join(out, "holograms.json"), "utf8")).holograms;
  assert.deepEqual(data.quest_board.lines.map((l: { kind: string; top: number; height: number }) => [l.kind, l.top, l.height]), [["text", 0, 10], ["icon", 12, 12], ["item", 26, 16]]);
  assert.equal(data.quest_board.lines[1].texture, "wavethree:textures/hologram/quest_board_2.png");
  assert.equal(data.quest_board.lines[2].item, "minecraft:emerald");
  assert.equal(data.quest_board.facing, "fixed");
  assert.equal(data.quest_board.rotation, 180);
  assert.equal(data.quest_board.view, 64);
  assert.deepEqual(data.quest_board.timing.disappear.effects, ["fade", "slide_up"], "show / hide timing written to holograms.json");
  assert.ok(existsSync(join(out, "textures/hologram/quest_board_2.png")), "the icon is copied");
  const lang = JSON.parse(readFileSync(join(out, "lang/en_us.json"), "utf8"));
  assert.equal(lang["hologram.wavethree.quest_board.1"], "Quests", "text lines are translatable");
  console.log("PASS hologram MCP: create/read/update/validate hologram, procedure_blocks holograms, find_references, holograms.json, icon, lang keys");
} finally {
  await client.close();
}
