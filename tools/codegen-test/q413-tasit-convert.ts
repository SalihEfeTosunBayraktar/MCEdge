// Q413: rebuilds a copy of the episode-3 vehicle mod (Taşıt Modu) with MCEdge's own vehicle features only: no custom element
// (the hand-written base class TasitVehicle), no locked code (the 10 entity classes kilitle.py patched), no java_code
// procedures, the HUD an overlay of labels and a gauge state image whose procedures are blocks.
// Every change goes through the MCP server (`mcedge mcp <copy>`), the way an agent edits a project: unlock_element_code,
// delete_element, update_element, write_procedure, write_gui_layout, set_tag, set_translations, validate_project; the trailer
// (towing) adds import_resources (its entity model) and create_element (trailer, hitch key, recipe).
// The source project is only read.
// usage: node tools/codegen-test/q413-tasit-convert.ts <source tasit_modu> <copy dir (created, must not exist)>
import assert from "node:assert/strict";
import { cpSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { connect } from "../mcp-test/client.ts";

const [src, dir] = process.argv.slice(2);
assert.ok(src && dir, "usage: q413-tasit-convert.ts <source tasit_modu> <copy dir>");
assert.ok(!existsSync(dir), `${dir} exists; pass a new folder`);
// Copy without build output and live editor state.
cpSync(src, dir, { recursive: true, filter: (p) => !/[\\/](out|\.mcedge)([\\/]|$)/.test(p.slice(src.length)) });

const mcp = await connect(dir);
const call = (tool: string, args: Record<string, unknown>) => mcp.call(tool, args);

// ---- 1. Locked code: the 10 vehicle classes go back to generated code (their kilitle.py edits are now fields).
const locked = await call("list_locked_code", {});
for (const l of (Array.isArray(locked) ? locked : locked.elements ?? [])) await call("unlock_element_code", { type: l.type, id: l.id, force: true });
assert.ok(!existsSync(join(dir, "locked-code")) || readdirSync(join(dir, "locked-code"), { recursive: true }).every((f) => !String(f).endsWith(".java")), "no locked code left");

// ---- 2. Procedures, blocks only.
type N = unknown;
const ent = { block: "dep_entity", fields: { dep: "entity" } };
const text = (value: string) => ({ block: "text", fields: { value } });
const tr = (key: string) => ({ block: "text_translate", inputs: { key: text(key) } });
const join2 = (...parts: N[]): N => parts.reduce((a, b) => ({ block: "text_join", inputs: { a, b } }));
const numText = (value: N) => ({ block: "text_from_number", inputs: { value } });
const ar = (op: string, a: N, b: N) => ({ block: "math_arithmetic", fields: { op }, inputs: { a, b } });
const cmp = (op: string, a: N, b: N) => ({ block: "logic_compare", fields: { op }, inputs: { a, b } });
const get = (v: string) => ({ block: "local_number_get", fields: { var: v } });
const set = (v: string, value: N) => ({ block: "local_number_set", fields: { var: v }, inputs: { value } });
const iff = (cond: N, then: N[]) => ({ block: "if", inputs: { cond, then } });
const program = (vars: [string, string][], blocks: N[]) => ({ format: 1, variables: vars.map(([name, type]) => ({ name, type })), stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] });
const returns: Record<string, string> = { logic: "return_logic", number: "return_number", string: "return_text" };
const proc = (id: string, title: string, returnType: string, prog: unknown) => call("write_procedure", { id, title, returnType, globalTrigger: "no_ext_trigger", program: prog });
const value = (id: string, title: string, returnType: string, v: N) => proc(id, title, returnType, program([], [{ block: returns[returnType], inputs: { value: v } }]));
const vehicleOf = { block: "entity_vehicle", inputs: { entity: ent } };
const hasRider = { block: "entity_has_passengers", inputs: { entity: ent } };

// HUD readings (the overlay calls them with the local player): shown while riding one of the mod's vehicles (entity tag).
await call("set_tag", { type: "entity_type", id: "tasit:araclar", entries: ["araba", "motosiklet", "traktor", "ekim_makinesi", "tekne", "bicerdover", "tir", "otobus", "ucak", "helikopter"] });
await value("hud_gorunur", "Hud Gorunur", "logic", { block: "logic_operation", fields: { op: "AND" }, inputs: {
  a: { block: "entity_exists", inputs: { entity: vehicleOf } },
  b: { block: "entity_in_tag", fields: { tag: "tasit:araclar" }, inputs: { entity: vehicleOf } } } });
await value("hud_yakitli", "Hud Yakitli", "logic", { block: "entity_vehicle_has_fuel", inputs: { entity: ent } });
await value("hud_hiz_yazi", "Hud Hiz Yazi", "string", join2(numText({ block: "math_round_to", inputs: { value: { block: "entity_speed_kmh", inputs: { entity: ent } }, decimals: 0 } }), text(" km/h")));
await value("hud_koltuk_yazi", "Hud Koltuk Yazi", "string", { block: "logic_ternary_text", inputs: {
  cond: { block: "entity_is_driver", inputs: { entity: ent } }, a: tr("hud.tasit.surucu"),
  b: join2(tr("hud.tasit.koltuk"), text(" "), numText({ block: "entity_seat_of", inputs: { entity: ent } })) } });
// "Fuel m:ss" or "Tank empty".
await proc("hud_yakit_yazi", "Hud Yakit Yazi", "string", program([["sn", "number"], ["dk", "number"]], [
  set("sn", { block: "math_single", fields: { op: "ROUNDDOWN" }, inputs: { value: { block: "entity_vehicle_fuel", fields: { unit: "seconds" }, inputs: { entity: ent } } } }),
  iff(cmp("LTE", get("sn"), 0), [{ block: "return_text", inputs: { value: tr("hud.tasit.depo_bos") } }]),
  set("dk", ar("DIVIDE_INT", get("sn"), 60)),
  set("sn", ar("MODULO", get("sn"), 60)),
  { block: "return_text", inputs: { value: join2(tr("hud.tasit.yakit"), text(" "), numText(get("dk")), text(":"),
    { block: "logic_ternary_text", inputs: { cond: cmp("LT", get("sn"), 10), a: text("0"), b: text("") } }, numText(get("sn"))) } },
]));
// The gauge's state (0-10) for one state image instead of 11 images with a condition each.
await value("hud_yakit_adim", "Hud Yakit Adim", "number", { block: "entity_vehicle_fuel_step", inputs: { entity: ent, steps: 10 } });
// Seat key (client): the switch runs on the server.
await proc("koltuk_degistir", "Koltuk Degistir", "none", program([], [{ block: "run_on_server", inputs: { do: [{ block: "entity_switch_seat", inputs: { entity: ent } }] } }]));
// Combine harvester: with someone on board, ripe crops of the 5 x 2 cells in front of the header go to the driver (no replanting).
await proc("bicerdover_hasat", "Bicerdover Hasat", "none", program([], [iff(hasRider, [
  { block: "entity_harvest_crops", fields: { replant: false, collect: "rider", tag: "minecraft:crops", property: "age" }, inputs: { entity: ent, forward: 2, width: 5, depth: 2 } },
])]));
// Seeder: with someone on board, the planter bar 2 blocks behind it sows the 3 cells across from the driver's seeds.
await proc("ekim_ek", "Ekim Ek", "none", program([], [iff(hasRider, [
  { block: "entity_plant_seeds", fields: { from: "rider", item: "" }, inputs: { entity: ent, forward: -2, width: 3, depth: 1 } },
])]));
// Trailer (towing, Q412): the HUD tells the driver a trailer is hitched (trailer of).
const trailerOf = (vehicle: N) => ({ block: "entity_trailer_of", inputs: { vehicle } });
const exists = (entity: N) => ({ block: "entity_exists", inputs: { entity } });
const and = (a: N, b: N) => ({ block: "logic_operation", fields: { op: "AND" }, inputs: { a, b } });
await value("hud_romorklu", "Hud Romorklu", "logic", exists(trailerOf(vehicleOf)));
await value("hud_romork_yazi", "Hud Romork Yazi", "string", tr("hud.tasit.romork"));
// Hitch key (client, the server decides): the driver lets the trailer go, or hitches the nearest free trailer (tag
// tasit:romorklar, not towed: tower of) within 10 blocks of the vehicle; the hitch block puts it behind the vehicle and
// refuses a vehicle that cannot tow. The driver reads what happened in the action bar (MCEdge's own vehicle texts).
const eGet = (v: string) => ({ block: "local_entity_get", fields: { var: v } });
const eSet = (v: string, value: N) => ({ block: "local_entity_set", fields: { var: v }, inputs: { value } });
const say = (key: string) => ({ block: "player_message_translated", fields: { actionbar: true }, inputs: { entity: ent, key: text(key), args: { block: "list_new" } } });
const arac = eGet("arac"), aday = eGet("aday");
const distance = (a: N, b: N) => ({ block: "entity_distance", inputs: { a, b } });
await proc("romork_bagla", "Romork Bagla", "none", program([["arac", "entity"], ["romork", "entity"], ["aday", "entity"], ["mesafe", "number"]], [
  { block: "run_on_server", inputs: { do: [iff({ block: "entity_is_driver", inputs: { entity: ent } }, [
    eSet("arac", vehicleOf),
    { block: "if_else", inputs: { cond: exists(trailerOf(arac)), then: [
      { block: "entity_unhitch", inputs: { entity: trailerOf(arac) } },
      say("vehicle.tasit.unhitched"),
    ], else: [
      set("mesafe", 10),
      { block: "for_each_entity", fields: { var: "aday" }, inputs: {
        x: { block: "entity_x", inputs: { entity: arac } }, y: { block: "entity_y", inputs: { entity: arac } }, z: { block: "entity_z", inputs: { entity: arac } }, range: 10, do: [
          iff(and(and({ block: "entity_in_tag", fields: { tag: "tasit:romorklar" }, inputs: { entity: aday } },
            { block: "logic_negate", inputs: { value: exists({ block: "entity_tower_of", inputs: { entity: aday } }) } }),
          cmp("LT", distance(aday, arac), get("mesafe"))), [eSet("romork", aday), set("mesafe", distance(aday, arac))]),
        ] } },
      iff(exists(eGet("romork")), [{ block: "entity_hitch_trailer", inputs: { entity: eGet("romork"), tower: arac } }]),
      { block: "if_else", inputs: { cond: exists(trailerOf(arac)), then: [say("vehicle.tasit.hitched")], else: [say("hud.tasit.romork_yok")] } },
    ] } },
  ])] } },
]));

// ---- 3. Overlay: the same layout, its readings from the block procedures, the gauge one state image.
const overlay = JSON.parse(readFileSync(join(dir, "elements/overlays/arac_gostergesi.json"), "utf8"));
const widgets = overlay.components.filter((w: { name: string }) => !w.name.startsWith("gosterge_"));
widgets.push({ kind: "state_image", name: "gosterge", x: 321, y: 224, width: 92, height: 8, anchor: "bottom_right", condition: "hud_yakitli",
  stateProcedure: "hud_yakit_adim", states: Array.from({ length: 11 }, (_, k) => ({ image: `textures/screens/hud_yakit_${k}.png` })) });
widgets.push({ kind: "label", name: "romork", x: 416, y: 212, text: "", color: "#f2c12e", textProcedure: "hud_romork_yazi", condition: "hud_romorklu", align: "right", anchor: "bottom_right" });
await call("write_gui_layout", { type: "overlay", id: "arac_gostergesi", widgets });

// ---- 4. Vehicles: what TasitVehicle and the locked classes did, as fields.
// Hull boxes beside the hitbox (TasitVehicle.HULL: forward, right, bottom, width, height).
type B = [number, number, number, number, number];
const HULL: Record<string, B[]> = {
  araba: [[1.55, 0, 0, 1.3, 0.95], [-1.6, 0, 0, 1.3, 0.95]],
  motosiklet: [[0.95, 0, 0, 0.7, 1.2], [-0.95, 0, 0, 0.7, 1.05]],
  traktor: [[1.5, 0, 0, 1.4, 1.2]],
  ekim_makinesi: [[1.45, 0, 0, 1.3, 1.2], [-1.75, 0, 0, 1.5, 1.6]],
  tekne: [[1.6, 0, 0, 1.4, 0.8], [2.55, 0, 0, 0.7, 0.65], [-1.75, 0, 0, 1.4, 1.0], [-0.08, 0, 0, 1.95, 0.45]],
  bicerdover: [[2.35, -1.73, 0, 1.15, 0.9], [2.35, -0.58, 0, 1.15, 0.9], [2.35, 0.58, 0, 1.15, 0.9], [2.35, 1.73, 0, 1.15, 0.9], [1.4, 0, 0, 1.0, 3.4], [-1.95, 0, 0, 1.8, 2.7]],
  tir: [[2.35, 0, 0, 2.3, 3.8], [3.1, 0, 0, 2.3, 3.8], [-2.35, 0, 0, 2.3, 3.9], [-3.6, 0, 0, 2.3, 3.9], [-4.9, 0, 0, 2.3, 3.9]],
  otobus: [[2.35, 0, 0, 2.3, 3.3], [3.55, 0, 0, 2.3, 3.3], [-2.35, 0, 0, 2.3, 3.3], [-3.6, 0, 0, 2.3, 3.3]],
  ucak: [[1.0, 0, 0, 0.9, 1.75], [1.95, 0, 0.1, 0.9, 1.4], [2.6, 0, 0.2, 0.6, 1.0],
    ...[-0.94, 0.94, -2.06, 2.06, -3.18, 3.18, -3.44, 3.44].map((s): B => [0.56, s, 1.55, 1.12, 0.25]),
    [-0.9, 0, 0.4, 0.7, 1.3], [-1.55, 0, 0.5, 0.6, 0.7], [-2.15, 0, 0.5, 0.7, 1.7], [-2.8, 0, 0.5, 0.6, 1.7], [-2.8, -0.8, 0.85, 0.6, 0.2], [-2.8, 0.8, 0.85, 0.6, 0.2]],
  helikopter: [[1.05, 0, 0, 0.9, 1.75], [-1.0, 0, 0.9, 0.4, 0.35], [-1.6, 0, 0.9, 0.4, 0.35], [-2.2, 0, 0.9, 0.4, 0.35], [-2.8, 0, 0.9, 0.4, 0.35], [-3.35, 0, 0.9, 0.6, 1.0]],
};
const ENGINE = "minecraft:entity.minecart.riding";
// Per vehicle: driving model, camera, sound, lean. Speeds stay the project's (movementSpeed, flightSpeed, stallSpeed).
const PER: Record<string, Record<string, unknown>> = {
  araba: { acceleration: 2, braking: 1.5, reverseSpeed: 40, cameraDistance: 6 },
  motosiklet: { acceleration: 1.5, braking: 1.2, reverseSpeed: 30, cameraDistance: 5, bankAngle: 15 },
  traktor: { acceleration: 1.5, braking: 1, reverseSpeed: 60, cameraDistance: 7 },
  ekim_makinesi: { acceleration: 1.5, braking: 1, reverseSpeed: 60, cameraDistance: 7 },
  tekne: { vehicleMovement: "boat", waterSpeed: 7, acceleration: 2, braking: 2, reverseSpeed: 30, cameraDistance: 7, onMobTickUpdate: "" },
  bicerdover: { acceleration: 2, braking: 1.5, reverseSpeed: 50, cameraDistance: 10 },
  tir: { acceleration: 4, braking: 3, reverseSpeed: 30, cameraDistance: 13 },
  otobus: { acceleration: 4, braking: 3, reverseSpeed: 30, cameraDistance: 12 },
  ucak: { vehicleMovement: "plane", acceleration: 4, braking: 3, cameraDistance: 14, bankAngle: 30 },
  helikopter: { vehicleMovement: "plane", acceleration: 2, braking: 2, cameraDistance: 12, bankAngle: 15, hideRidersInFirstPerson: true },
};
for (const id of Object.keys(HULL)) {
  const e = JSON.parse(readFileSync(join(dir, "elements/living_entities", `${id}.json`), "utf8"));
  const values: Record<string, unknown> = {
    vehicleMovement: "land", steering: "look", turnRate: 10, breaksIntoItem: true, showVehicleHealth: false, engineSound: ENGINE,
    hullBoxes: HULL[id].map(([f, s, y, w, h]) => ({ x: s, y, z: f, width: w, height: h })),
    seats: e.seats.map((s: Record<string, unknown>) => ({ ...s, exit: "auto" })),
    ...(e.fuel?.length ? { fuelTank: 720 } : {}), // four fuel cans of 180 s (TasitVehicle.TANK)
    ...PER[id],
  };
  if ("flight" in e) values.flight = false; // superseded by vehicleMovement
  await call("update_element", { type: "living_entity", id, values });
}

// ---- 4b. Trailer (Q412 towing; G11): a farm trailer with a cargo box that the tractor and the truck tow. Its model is
// imported like the editor's Resources > Import entity model (design/413/romork.bbmodel, made by romork_model.py).
await call("import_resources", { kind: "model", entity: true, files: [resolve(import.meta.dirname, "../../design/413/romork.bbmodel")] });
await call("create_element", { type: "living_entity", id: "romork", values: {
  mobName: "Trailer", mobModelName: "romork", mobModelTexture: "textures/entity/romork.png", modelWidth: 2, modelHeight: 1.45, modelShadowSize: 1.2,
  hasSpawnEgg: true, spawnEggBaseColor: "#b5432a", spawnEggDotColor: "#f2c12e", creativeTabs: ["tasitlar"],
  animations: [{ animation: "wheels_spin", speed: 1, walking: true, amplitude: 1, condition: "", syncedDataCondition: "" }],
  mobDrop: "tasit:romork_spawn_egg", health: 40, armorBaseValue: 4, knockbackResistance: 1, stepHeight: 1, spawnThisMob: false, doesDespawnWhenIdle: false,
  hasAI: false, aiBase: "(none)", hurtSound: "minecraft:block.wood.hit", deathSound: "minecraft:block.wood.break",
  immuneToFallDamage: true, immuneToCactus: true, immuneToDrowning: true, breatheUnderwater: true, immuneToPotions: true,
  // A vehicle nobody rides or drives: no seats, no fuel; a cargo box (sneak click) like the truck's.
  ridable: true, vehicle: true, canControlForward: false, seats: [], breaksIntoItem: true, showVehicleHealth: false, engineSound: "",
  hullBoxes: [{ x: 0, y: 0, z: 0.6, width: 2, height: 1.45 }, { x: 0, y: 0, z: -0.6, width: 2, height: 1.45 }],
  guiBoundTo: "yuk_gui", inventorySize: 27,
  // The drawbar eye: 2.625 blocks in front of the feet, 0.5 up; the tripwire hook (default) hitches it by hand.
  canBeTowed: true, trailerHitchX: 0, trailerHitchY: 0.5, trailerHitchZ: 2.625, hitchReach: 3,
} });
await call("set_tag", { type: "entity_type", id: "tasit:romorklar", entries: ["romork"] });
// The tractor's hitch is its drawbar pin (model cube "hitch", 1.4 behind the feet); the truck's sits just past its hull.
await call("update_element", { type: "living_entity", id: "traktor", values: { canTow: true, towHitchX: 0, towHitchY: 0.5, towHitchZ: -1.45, towableEntities: [{ entity: "#tasit:romorklar" }] } });
await call("update_element", { type: "living_entity", id: "tir", values: { canTow: true, towHitchX: 0, towHitchY: 0.5, towHitchZ: 0, towableEntities: [{ entity: "#tasit:romorklar" }] } });
await call("create_element", { type: "key_binding", id: "romork_tusu", values: { triggerKey: "H", keyBindingName: "Hitch trailer", keyBindingCategoryKey: "misc", onKeyPressed: "romork_bagla", onKeyReleased: "" } });
const recipe = JSON.parse(readFileSync(join(dir, "elements/recipes/araba.json"), "utf8"));
await call("create_element", { type: "recipe", id: "romork", values: { ...recipe, id: "romork", name: "romork", unlockingItems: [{ item: "tasit:tekerlek" }],
  recipeSlots: ["minecraft:oak_planks", "minecraft:chest", "minecraft:oak_planks", "minecraft:iron_ingot", "minecraft:iron_ingot", "minecraft:iron_ingot", "tasit:tekerlek", "", "tasit:tekerlek"],
  recipeReturnStack: "tasit:romork_spawn_egg" } });

// ---- 5. What only the hand-written code used goes.
await call("delete_element", { type: "custom_element", id: "tasit_vehicle" });
for (const id of ["tekne_yuzdur", ...Array.from({ length: 11 }, (_, k) => `hud_yakit_${k}`)]) await call("delete_element", { type: "procedure", id });
// Texts: "Fuel %s" / "Seat %s" become labels the blocks join; flooded and tank-full come from MCEdge's own keys.
const text2 = { en_us: { yakit: "Fuel", koltuk: "Seat", flooded: "The engine is flooded: the water is too deep", full: "The tank is full",
  romork: "Trailer", key: "Hitch / unhitch trailer (vehicle)", hitched: "Trailer hitched", unhitched: "Trailer unhitched", noTower: "No vehicle to hitch to nearby", yok: "No free trailer nearby" },
  tr_tr: { yakit: "Yakıt", koltuk: "Koltuk", flooded: "Motor su aldı: su çok derin", full: "Depo dolu",
  romork: "Römork", key: "Römork bağla / çöz (taşıt)", hitched: "Römork bağlandı", unhitched: "Römork çözüldü", noTower: "Yakında bağlanacak taşıt yok", yok: "Yakında boş römork yok" } };
for (const [language, t] of Object.entries(text2)) {
  await call("set_translations", { language, entries: {
    "hud.tasit.yakit": t.yakit, "hud.tasit.koltuk": t.koltuk, "vehicle.tasit.flooded": t.flooded, "vehicle.tasit.tank_full": t.full,
    "hud.tasit.romork": t.romork, "key.tasit.romork_tusu": t.key, "vehicle.tasit.hitched": t.hitched, "vehicle.tasit.unhitched": t.unhitched,
    "vehicle.tasit.no_tower": t.noTower, "hud.tasit.romork_yok": t.yok, "entity.tasit.romork": t.romork, "item.tasit.romork_spawn_egg": t.romork,
    "hud.tasit.su": null, "hud.tasit.depo_dolu": null, "hud.tasit.dolu": null,
  } });
}

// ---- 6. Check: nothing hand-written left, no problems.
const problems = await call("validate_project", {});
const errors = (Array.isArray(problems) ? problems : problems.problems ?? []).filter((p: { severity: string }) => p.severity === "error");
await mcp.close();
assert.equal(errors.length, 0, `problems: ${JSON.stringify(errors)}`);
assert.ok(!existsSync(join(dir, "elements/custom_elements")) || readdirSync(join(dir, "elements/custom_elements")).length === 0, "no custom element");
const javaCode = readdirSync(join(dir, "elements/procedures")).filter((f) => readFileSync(join(dir, "elements/procedures", f), "utf8").includes("\"java_code\""));
assert.deepEqual(javaCode, [], "no java_code procedures");
console.log(`q413-tasit-convert OK: ${dir} (warnings ${JSON.stringify(Array.isArray(problems) ? problems.filter((p: { severity: string }) => p.severity !== "error").map((p: { path: string; message: string }) => `${p.path}: ${p.message}`) : problems)})`);
