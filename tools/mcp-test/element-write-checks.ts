/**
 * Q336 (review F10, F12, F17): update_element / create_element run the GUI, procedure and AI-goal checks of the dedicated
 * tools and refuse a bad write; write_procedure refuses an unknown trigger; git_revert aborts on a conflict and never
 * leaves markers; agent strings cannot reach git as options; copy_texture with overwrite drops a stale .mcmeta.
 *   node tools/mcp-test/element-write-checks.ts
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { writePng } from "../../src/generator/png.ts";
import { exampleProject } from "../ui-test/cdp.ts";
import { assert, connect } from "./client.ts";

const project = exampleProject();
const git = (...args: string[]) => {
  const r = spawnSync("git", ["-C", project, ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
};
const mcp = await connect(project);
const refused = async (name: string, args: Record<string, unknown>) => {
  const out = await mcp.call(name, args, true);
  return typeof out === "string" ? out : JSON.stringify(out);
};
try {
  // ---- F10: GUI widgets ----
  const missing = await refused("create_element", { type: "gui", id: "q336_gui", values: { components: [{ kind: "image", x: 0, y: 0, image: "textures/gui/nope.png" }] } });
  assert(/not saved/.test(missing) && /not in the project/.test(missing), `create_element refuses a GUI image that does not exist: ${missing}`);
  const made = await mcp.call("create_element", { type: "gui", id: "q336_gui" });
  assert(made.element.id === "q336_gui", "a GUI without widgets is created (so the refused one wrote nothing)");
  const slots = await refused("update_element", { type: "gui", id: "q336_gui", values: { components: [{ kind: "slot", x: 0, y: 0, id: 1 }, { kind: "slot", x: 20, y: 0, id: 1 }] } });
  assert(/slot index 1 used twice/.test(slots), `update_element refuses duplicate slots: ${slots}`);
  const shape = await refused("update_element", { type: "gui", id: "q336_gui", values: { components: [{ kind: "nonsense", x: 0, y: 0 }] } });
  assert(/not saved/.test(shape) && /components/.test(shape), `and a widget the schema rejects: ${shape}`);
  const ok = await mcp.call("update_element", { type: "gui", id: "q336_gui", values: { components: [{ kind: "label", x: 4, y: 4, text: "hi" }] } });
  assert(ok.element.components.length === 1 && Array.isArray(ok.issues), "a valid widget list is saved and the issues come back");

  // ---- F10: procedures ----
  const program = { format: 1, variables: [], stacks: [{ x: 0, y: 0, blocks: [{ block: "start" }] }] };
  const trig = await refused("write_procedure", { id: "q336_proc", program, globalTrigger: "player_ticking" });
  assert(/unknown globalTrigger/.test(trig) && /"saved": ?false/.test(trig), `write_procedure refuses an unknown trigger: ${trig}`);
  const ret = await refused("write_procedure", { id: "q336_proc", program, returnType: "banana" });
  assert(/"saved": ?false/.test(ret), `an unknown return type is refused too: ${ret}`);
  const good = await mcp.call("write_procedure", { id: "q336_proc", program });
  assert(good.saved === true && good.created === true, "a procedure without a trigger is saved (so the refused ones wrote nothing)");
  const upd = await refused("update_element", { type: "procedure", id: "q336_proc", values: { globalTrigger: "player_ticking" } });
  assert(/unknown globalTrigger/.test(upd), `update_element refuses an unknown trigger: ${upd}`);
  const badProgram = await refused("update_element", { type: "procedure", id: "q336_proc", values: { program: { format: 99, variables: [], stacks: [] } } });
  assert(/format must be/.test(badProgram), `and a program checkProgram rejects: ${badProgram}`);

  // ---- F10: AI goals ----
  const notGoal = { format: 1, variables: [], stacks: [{ x: 0, y: 0, blocks: [{ block: "start" }, { block: "set_variable" }] }] };
  const made2 = await mcp.call("create_element", { type: "living_entity", id: "q336_mob" });
  assert(made2.element.id === "q336_mob", "a living entity is created");
  const goals = await refused("update_element", { type: "living_entity", id: "q336_mob", values: { aixml: notGoal } });
  assert(/not an AI goal block/.test(goals), `update_element refuses non-goal blocks in aixml: ${goals}`);

  // ---- F17: copy_texture ----
  const still = writePng({ width: 4, height: 4, data: new Uint8Array(4 * 4 * 4).fill(255) });
  const strip = writePng({ width: 4, height: 8, data: new Uint8Array(4 * 8 * 4).fill(255) });
  const tex = (name: string) => join(project, "textures", name);
  writeFileSync(tex("q336_still.png"), still);
  writeFileSync(tex("q336_anim.png"), strip);
  writeFileSync(tex("q336_anim.png.mcmeta"), JSON.stringify({ animation: { frametime: 2 } }));
  writeFileSync(tex("q336_target.png"), strip);
  writeFileSync(tex("q336_target.png.mcmeta"), JSON.stringify({ animation: { frametime: 9 } }));
  const copy = await mcp.call("copy_texture", { path: "textures/q336_still.png", to: "textures/q336_target.png", overwrite: true });
  assert(copy.animation === false && !existsSync(tex("q336_target.png.mcmeta")), "a still copied over an animation removes the target's .mcmeta");
  await mcp.call("copy_texture", { path: "textures/q336_anim.png", to: "textures/q336_target.png", overwrite: true });
  assert(JSON.parse(readFileSync(tex("q336_target.png.mcmeta"), "utf8")).animation.frametime === 2, "an animation copied over a target takes the source's .mcmeta");

  // ---- F12: git ----
  git("init", "-q");
  git("config", "user.name", "t");
  git("config", "user.email", "t@t");
  const file = join(project, "q336.txt");
  const commit = (text: string, msg: string) => {
    writeFileSync(file, text);
    git("add", "-A");
    git("commit", "-q", "-m", msg);
    return git("rev-parse", "HEAD").trim();
  };
  commit("a\n", "one");
  const second = commit("b\n", "two");
  commit("c\n", "three");
  const before = readFileSync(file, "utf8");
  const msg = await refused("git_revert", { hash: second });
  assert(/conflicts in q336\.txt/.test(msg) && /aborted/.test(msg), `git_revert reports the conflicting file and the abort: ${msg}`);
  const norm = (t: string) => t.replace(/\r\n/g, "\n");
  assert(norm(readFileSync(file, "utf8")) === norm(before) && !/<<<<<<<|>>>>>>>/.test(readFileSync(file, "utf8")), "the file has no conflict markers");
  assert(!existsSync(join(project, ".git", "REVERT_HEAD")) && git("status", "--porcelain").trim() === "", "the repository is not left mid-revert and the tree is clean");
  const outFile = join(project, "pwned.txt");
  const opt = await refused("git_show", { hash: `--output=${outFile}` });
  assert(/not a commit/.test(opt) && !existsSync(outFile), `git_show refuses an option: ${opt}`);
  const opt2 = await refused("git_revert", { hash: "--abort" });
  assert(/not a commit/.test(opt2), `git_revert refuses an option: ${opt2}`);
  const opt3 = await refused("git_create_branch", { name: "q336b", from: "--orphan" });
  assert(/not a commit/.test(opt3), `git_create_branch refuses an option as from: ${opt3}`);
  const shown = await mcp.call("git_show", { hash: second });
  assert(/two/.test(String(shown)), "git_show still shows a real commit");
  console.log("PASS");
} finally {
  await mcp.close();
}
