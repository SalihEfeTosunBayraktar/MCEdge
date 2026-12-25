// Q477 through a real stdio MCP connection, on a copy of the codegen test project: procedure_blocks lists the firework
// blocks, write_procedure accepts them without warnings, and every engine generates the launch code in its own form
// (item tag on 1.16.5, data components later). No Gradle. usage: node tools/codegen-test/q477-firework-check.ts
import assert from "node:assert/strict";
import { cpSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { makeTempDir } from "../test-temp.ts";

const root = join(import.meta.dirname, "../..");
const dir = join(makeTempDir("mcedge-firework-"), "p");
cpSync(join(import.meta.dirname, "project"), dir, { recursive: true, filter: (from) => !from.includes(`${join("project", "out")}`) });
const client = new Client({ name: "mcedge-firework-test", version: "1.0.0" });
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
  const blocks = await call("procedure_blocks", { category: "world", query: "firework" });
  const list = blocks.blocks ?? blocks;
  assert.deepEqual(list.map((b: { id: string }) => b.id), ["firework_launch", "firework_explosion"]);
  for (const b of list) assert.equal(b.engines.length, 6, `${b.id} on all engines`);
  assert.deepEqual(list[0].inputs.map((i: { name: string }) => i.name), ["x", "y", "z", "flight", "explosions"]);
  assert.deepEqual(list[1].inputs.map((i: { name: string }) => i.name), ["colors", "fade", "trail", "twinkle"]);

  const saved = await call("write_procedure", { id: "new_year_rocket", program: { format: 1, variables: [], stacks: [{ x: 0, y: 0, blocks: [
    { block: "start" },
    { block: "firework_launch", inputs: { x: 1, y: 2, z: 3, flight: 2, explosions: [
      { block: "repeat", inputs: { times: 2, do: [{ block: "firework_explosion", fields: { shape: "star" }, inputs: { colors: "gold, #00ffff" } }] } },
    ] } },
  ] }] } });
  assert.doesNotMatch(JSON.stringify(saved.warnings ?? []), /not_generated|unknown|not generated/, JSON.stringify(saved));

  const engines = ["forge-1.16.5", "neoforge-1.21.1", "neoforge-1.21.5", "neoforge-26.3", "fabric-1.21.5", "fabric-26.3"];
  await call("regenerate_code", { engines });
  for (const engine of engines) {
    const src = join(dir, "out", engine, "src/main/java/dev/mcedge/wavethree/procedures");
    const procedure = readFileSync(join(src, "NewYearRocketProcedure.java"), "utf8");
    assert.match(procedure, /fireworkBegin\(\);[\s\S]*fireworkExplosion\(2,[\s\S]*fireworkLaunch\(world,/, engine);
    const helpers = readFileSync(join(src, "ProcedureHelpers.java"), "utf8");
    assert.match(helpers, engine === "forge-1.16.5" ? /getOrCreateTagElement\("Fireworks"\)/ : /DataComponents\.FIREWORKS/, engine);
  }
  console.log("PASS firework: procedure_blocks, write_procedure, generated code on 5 engines");
} finally {
  await client.close();
}
