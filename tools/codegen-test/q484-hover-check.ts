// Q484: `vehicleMovement: hover` flies without wings: jump rises, sneak sinks, without a key it keeps its height; in the
// air the sneak key does not let the driver out. Generated code on every engine (no Gradle); the server behaviour is in
// q486-q489-runtime-check.ts.
// usage: node tools/codegen-test/q484-hover-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement, typeFields, visibility } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { trackingRange } from "../../src/generator/mob/vehicle.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const dir = makeTempDir("mcedge-q484-");
const pkg = "dev.mcedge.drones";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "drones", name: "Drones", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q484", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const type = typeRegistry().byId.get("living_entity")!;
const vehicle = { mobModelTexture: "textures/mob.png", mobModelName: "Cow", spawnThisMob: false, ridable: true, vehicle: true, canControlForward: true, health: 40, seats: [{ x: 0, y: 0.8, z: 0, exit: "left" }] };
const write = (id: string, values: Record<string, unknown>) => {
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/mob.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
write("drone", { ...vehicle, mobName: "Drone", vehicleMovement: "hover", flightSpeed: 10, climbSpeed: 8, acceleration: 1, fuel: [{ item: "minecraft:coal", seconds: 60 }] });
write("car", { ...vehicle, mobName: "Car" });

assert.equal(trackingRange({ ...vehicle, vehicleMovement: "hover" } as never), 160, "seen from far away like a plane");
const visible = visibility({ fields: typeFields(type), values: { ...newElement(type, "x"), ...vehicle, vehicleMovement: "hover" } });
assert.deepEqual(["climbSpeed", "flightSpeed", "stallSpeed"].map(visible), [true, true, false]);

const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines()) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const read = (path: string) => readFileSync(join(dir, "out", e.id, base, path), "utf8");
  const drone = read("entity/DroneLivingEntity.java"), car = read("entity/CarLivingEntity.java"), shared = read("entity/DronesModVehicles.java");
  assert.match(drone, /DronesModVehicles\.Hovering/, `${e.id}: a hover vehicle`);
  assert.match(drone, /float lift = climb \* 0\.4F;/, `${e.id}: 8 blocks a second up and down`);
  assert.match(drone, e.id === "forge-1.16.5" ? /field_70703_bu[\s\S]*isShiftKeyDown/ : e.minecraft === "1.21.1" ? /player\)\.jumping \? 1 : 0\) - \(player\.isShiftKeyDown/ : /getLastClientInput\(\)\.jump\(\) \? 1 : 0\) - \(player\.getLastClientInput\(\)\.shift\(\)/, `${e.id}: jump and sneak`);
  assert.doesNotMatch(car, /Hovering|mcedgeClimb/, `${e.id}: a car does not fly`);
  assert.match(shared, /interface Hovering/, `${e.id}: the interface`);
  const all = read("DronesMod.java");
  if (e.loader === "fabric") assert.match(read("mixin/VehicleHoverMixin.java"), /wantsToStopRiding/, `${e.id}: sneak does not dismount`);
  else assert.match(all, /EntityMountEvent[\s\S]*Hovering/, `${e.id}: sneak does not dismount`);
  console.log(`${e.id}: generated code OK`);
}
console.log("q484 ok");
