import type { BlockDef, CodeArgs } from "../blockTypes.ts";
import { at, check, ent, num, stmt, txt, W, world, xyz } from "./dsl.ts";

// Camera effects (Q521): <Mod>Camera (src/generator/cameraEffects.ts) sends them to a player or to everyone within a radius.
const CAMERA = (c: CodeArgs) => `${c.pkg}.procedures.${c.modClass}Camera`;
const shake = () => [num("strength", 2), num("seconds", 1), num("fade", 0.5)];
const flash = () => [txt("color", "#FFFFFF"), num("opacity", 80), num("seconds", 0.5)];
const fade = () => [txt("color", "#000000"), num("in", 1), num("hold", 1), num("out", 1)];
const near = () => [...xyz(), num("radius", 32)];

export const cameraBlocks: BlockDef[] = [
  stmt("camera_shake", "camera", "server", { inputs: [ent(), ...shake()], code: (c) => `${CAMERA(c)}.shake(${c.i.entity}, ${c.i.strength}, ${c.i.seconds}, ${c.i.fade});` }),
  stmt("camera_shake_near", "camera", "server", {
    deps: W, inputs: [...near(), ...shake()], fields: [check("weaker", true)],
    code: (c) => `${CAMERA(c)}.shakeNear(${world(c)}, ${at(c)}, ${c.i.radius}, ${c.i.strength}, ${c.i.seconds}, ${c.i.fade}, ${c.f.weaker === true});`,
  }),
  stmt("screen_flash", "camera", "server", { inputs: [ent(), ...flash()], code: (c) => `${CAMERA(c)}.flash(${c.i.entity}, ${c.i.color}, ${c.i.opacity}, ${c.i.seconds});` }),
  stmt("screen_flash_near", "camera", "server", { deps: W, inputs: [...near(), ...flash()], code: (c) => `${CAMERA(c)}.flashNear(${world(c)}, ${at(c)}, ${c.i.radius}, ${c.i.color}, ${c.i.opacity}, ${c.i.seconds});` }),
  stmt("screen_fade", "camera", "server", { inputs: [ent(), ...fade()], code: (c) => `${CAMERA(c)}.fade(${c.i.entity}, ${c.i.color}, ${c.i.in}, ${c.i.hold}, ${c.i.out});` }),
  stmt("screen_fade_near", "camera", "server", { deps: W, inputs: [...near(), ...fade()], code: (c) => `${CAMERA(c)}.fadeNear(${world(c)}, ${at(c)}, ${c.i.radius}, ${c.i.color}, ${c.i.in}, ${c.i.hold}, ${c.i.out});` }),
];
