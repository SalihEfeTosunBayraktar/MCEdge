/**
 * Q331: a texture drawn only by a GUI or overlay widget counts as in use. delete_texture and the folder delete of
 * texture_folders refuse it, and a GUI image whose file is missing is a Problem (fileNotFound) before any build.
 *   node tools/mcp-test/gui-texture-in-use.ts
 */
import { copyFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { exampleProject } from "../ui-test/cdp.ts";
import { assert, connect } from "./client.ts";

const project = exampleProject();
for (const n of ["panel", "glow", "spare"]) copyFileSync(join(project, "textures/ruby.png"), join(project, `textures/${n}.png`));
const mcp = await connect(project);
try {
  await mcp.call("create_element", { type: "gui", id: "shop", values: { type: 1 } });
  await mcp.call("write_gui_layout", { id: "shop", widgets: [{ kind: "image", x: 0, y: 0, width: 16, height: 16, image: "textures/panel.png" }] });
  await mcp.call("create_element", { type: "overlay", id: "hud" });
  await mcp.call("write_gui_layout", { type: "overlay", id: "hud", widgets: [{ kind: "state_image", x: 0, y: 0, width: 16, height: 16, states: [{ image: "textures/glow.png" }] }] });

  const refused = await mcp.call("delete_texture", { path: "textures/panel.png" }, true);
  assert(String(refused).includes("gui/shop"), `GUI image blocks delete_texture: ${refused}`);
  const refusedHud = await mcp.call("delete_texture", { path: "textures/glow.png" }, true);
  assert(String(refusedHud).includes("overlay/hud"), `overlay image blocks delete_texture: ${refusedHud}`);

  // The folder delete keeps the widget textures and removes the spare one.
  await mcp.call("texture_folders", { action: "create", path: "Ui" });
  await mcp.call("texture_folders", { action: "move", textures: ["textures/panel.png", "textures/glow.png", "textures/spare.png"], folder: "Ui" });
  const done = await mcp.call("texture_folders", { action: "remove", path: "Ui", deleteContents: true });
  assert(done.deleted.join() === "textures/spare.png" && done.kept.length === 2, `folder delete: ${JSON.stringify(done)}`);
  assert(existsSync(join(project, "textures/panel.png")) && existsSync(join(project, "textures/glow.png")) && !existsSync(join(project, "textures/spare.png")), "files on disk");

  // A missing file (deleted outside the app) is a Problem before the build.
  rmSync(join(project, "textures/panel.png"));
  const problems = (await mcp.call("validate_project")) as { path: string; code?: string; message: string }[];
  assert(problems.some((p) => p.code === "fileNotFound" && p.path.startsWith("gui/shop") && p.message.includes("textures/panel.png")), `missing GUI image reported: ${JSON.stringify(problems)}`);
  console.log("PASS");
} finally {
  await mcp.close();
}
