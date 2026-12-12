// Q289: toast elements through a real stdio MCP connection, on a copy of the codegen test project: the generic element
// tools create, read and update a toast, invalid values are reported, procedure_blocks lists the toast blocks,
// find_references sees the procedure showing a toast, and the generator writes toasts.json, the icon image and the
// lang keys of the designed title and text. usage: node tools/codegen-test/toast-mcp-check.ts
import assert from "node:assert/strict";
import { cpSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { makeTempDir } from "../test-temp.ts";

const root = join(import.meta.dirname, "../..");
const dir = join(makeTempDir("mcedge-toast-mcp-"), "p");
cpSync(join(import.meta.dirname, "project"), dir, { recursive: true, filter: (from) => !from.includes(`${join("project", "out")}`) });
const client = new Client({ name: "mcedge-toast-test", version: "1.0.0" });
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
  assert.match(JSON.stringify(await call("list_element_types")), /"toast"/);
  assert.match(JSON.stringify(await call("element_type_schema", { type: "toast" })), /backgroundOpacity/);

  const created = await call("create_element", { type: "toast", id: "level_up", values: {
    title: "Level up", text: "You reached level {text}", icon: "textures/ruby.png", corner: "bottom_right", appear: ["slide_up", "fade"] } });
  assert.equal(created.element.title, "Level up");
  assert.equal(created.element.duration, 100, "type defaults fill the rest");
  assert.deepEqual(created.issues, []);
  const updated = await call("update_element", { type: "toast", id: "level_up", values: { width: 200, duration: 60, sound: "minecraft:entity.player.levelup" } });
  assert.equal(updated.element.width, 200);
  assert.equal((await call("read_element", { type: "toast", id: "level_up" })).duration, 60);
  const bad = await call("update_element", { type: "toast", id: "level_up", values: { width: 999 } });
  assert.ok(JSON.stringify(bad.issues).includes("width"), "a width over the maximum is a problem");
  await call("update_element", { type: "toast", id: "level_up", values: { width: 200 } });

  const blocks = await call("procedure_blocks", { category: "toasts" });
  const list = blocks.blocks ?? blocks;
  assert.deepEqual(list.map((b: { id: string }) => b.id), ["toast_show", "toast_show_all"]);
  for (const id of ["toast_show", "toast_show_all"]) {
    const block = list.find((b: { id: string }) => b.id === id);
    assert.deepEqual(block.fields.map((f: { name: string; registry?: string }) => [f.name, f.registry]), [["toast", "toast_element"]]);
    assert.deepEqual(block.inputs.map((i: { name: string }) => i.name), id === "toast_show" ? ["entity", "title", "text"] : ["title", "text"]);
  }

  assert.match(JSON.stringify(await call("find_references", { type: "toast", id: "quest_done" })), /toast_blocks/, "the procedure showing quest_done uses it");

  await call("regenerate_code", { engines: ["neoforge-26.3"] });
  const out = join(dir, "out/neoforge-26.3/src/main/resources/assets/wavethree");
  const data = JSON.parse(readFileSync(join(out, "toasts.json"), "utf8")).toasts;
  assert.equal(data.level_up.icon, "wavethree:textures/toast/level_up_icon.png");
  assert.equal(data.level_up.corner, "bottom_right");
  assert.equal(data.level_up.width, 200);
  assert.equal(data.level_up.sound, "minecraft:entity.player.levelup");
  assert.equal(data.level_up.timing.active, 60, "the active time is the duration");
  assert.deepEqual(data.level_up.timing.appear.effects, ["fade", "slide_up"], "show / hide timing written to toasts.json");
  assert.equal(data.level_up.titleKey, "toast.wavethree.level_up.title");
  assert.ok(existsSync(join(out, "textures/toast/level_up_icon.png")), "the icon is copied");
  const lang = JSON.parse(readFileSync(join(out, "lang/en_us.json"), "utf8"));
  assert.equal(lang["toast.wavethree.level_up.title"], "Level up", "the title is translatable");
  assert.equal(lang["toast.wavethree.level_up.text"], "You reached level {text}", "the text is translatable");
  console.log("PASS toast MCP: create/read/update/validate toast, procedure_blocks toasts, find_references, toasts.json, icon, lang keys");
} finally {
  await client.close();
}
