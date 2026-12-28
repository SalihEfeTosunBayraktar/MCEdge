// Q518: the world map through a real stdio MCP connection, on a copy of the codegen test project: the generic element tools
// create, read and update it, a second one and values out of range are reported, procedure_blocks lists the map's blocks and
// procedure_triggers its trigger, a procedure with them is written, find_references sees the display condition, and the
// generator writes the runtime and the texts. usage: node tools/codegen-test/world-map-mcp-check.ts
import assert from "node:assert/strict";
import { cpSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { connect } from "../mcp-test/client.ts";
import { makeTempDir } from "../test-temp.ts";

const dir = join(makeTempDir("mcedge-map-mcp-"), "p");
cpSync(join(import.meta.dirname, "project"), dir, { recursive: true, filter: (from) => !from.includes(`${join("project", "out")}`) });
const mcp = await connect(dir);
const call = (name: string, args: Record<string, unknown> = {}) => mcp.call<any>(name, args);
try {
  assert.match(JSON.stringify(await call("list_element_types")), /"world_map"/);
  assert.match(JSON.stringify(await call("element_type_schema", { type: "world_map" })), /revealRadius/);
  assert.equal((await call("read_element", { type: "world_map", id: "atlas" })).anchor, "bottom_left");
  const updated = await call("update_element", { type: "world_map", id: "atlas", values: { size: 120, zoom: "0.5", openKey: "J" } });
  assert.equal(updated.element.size, 120);
  assert.deepEqual(updated.issues, []);
  const bad = await call("update_element", { type: "world_map", id: "atlas", values: { size: 999 } });
  assert.ok(JSON.stringify(bad.issues).includes("size"), "a size over the maximum is a problem");
  await call("update_element", { type: "world_map", id: "atlas", values: { size: 120 } });
  const second = await call("create_element", { type: "world_map", id: "other" });
  assert.equal(second.element.openKey, "M", "type defaults");
  assert.match(JSON.stringify(await call("validate_project")), /worldMapTwice|only one/i, "a second map is a problem");
  await call("delete_element", { type: "world_map", id: "other" });

  const blocks = await call("procedure_blocks", { category: "map" });
  assert.deepEqual((blocks.blocks ?? blocks).map((b: { id: string }) => b.id), ["waypoint_set", "waypoint_set_all", "waypoint_remove", "waypoint_remove_all", "waypoint_show", "waypoint_exists", "map_open"]);
  assert.match(JSON.stringify(await call("procedure_triggers")), /map_waypoint_clicked/);
  await call("create_element", { type: "procedure", id: "travel", values: { title: "Travel", returnType: "none", globalTrigger: "map_waypoint_clicked", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [
    { block: "start" }, { block: "waypoint_remove", inputs: { entity: { block: "dep_entity", fields: { dep: "entity" } }, waypoint: { block: "dep_text", fields: { dep: "waypoint" } } } }] }] } } });
  assert.deepEqual((await call("validate_element", { type: "procedure", id: "travel" })).issues ?? [], []);
  assert.match(JSON.stringify(await call("find_references", { type: "procedure", id: "always" })), /atlas/, "the display condition is a reference");

  await call("regenerate_code", { engines: ["neoforge-26.3"] });
  const out = join(dir, "out/neoforge-26.3/src/main");
  assert.match(readFileSync(join(out, "java/dev/mcedge/wavethree/procedures/client/WorldMapHud.java"), "utf8"), /minimapBox\(0, 2, 8, 10, 120, true,/);
  assert.ok(existsSync(join(out, "java/dev/mcedge/wavethree/procedures/TravelProcedure.java")));
  const lang = JSON.parse(readFileSync(join(out, "resources/assets/wavethree/lang/en_us.json"), "utf8"));
  assert.equal(lang["map.wavethree.waypoints"], "Waypoints");
  console.log("PASS world map MCP: read/update/validate, one per project, blocks, trigger, references, generated code");
} finally {
  await mcp.close();
}
