// Q455: the project add-on catalog with a local fixture (tools/codegen-test/q455-catalog-fixture.ts, 127.0.0.1 only).
// Listing (built-in, catalog, too-old), a wrong SHA-256 and a too-new add-on refused, install over MCP: the add-on is
// listed and its field shows once the project turns it on; remove refused while the project has it on, allowed after;
// update to a newer catalog version. Codegen only (no Gradle, no app).
// usage: node tools/codegen-test/q455-addon-catalog-check.ts
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { typeFields, typeForProject } from "../../src/elements/model.ts";
import { resetTypeRegistry, typeRegistry } from "../../src/elements/registry.ts";
import { addonLogo, catalogState, installCatalogAddon } from "../../src/ir/addonCatalog.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { validateProject } from "../../src/ir/validate.ts";
import { connect } from "../mcp-test/client.ts";
import { makeTempDir } from "../test-temp.ts";
import { logoProblem } from "../../src/logo.ts";
import { LOGOS, LUCKY_FIELD, serveCatalog } from "./q455-catalog-fixture.ts";

let failed = false;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed = true;
};
const refused = async (work: () => Promise<unknown>) => {
  try {
    await work();
    return "";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};

const fixture = await serveCatalog();
const userData = makeTempDir("mcedge-q455-data-");
Object.assign(process.env, { MCEDGE_USER_DATA: userData, MCEDGE_PROJECT_ADDON_CATALOG: fixture.url });
const env = { MCEDGE_USER_DATA: userData, MCEDGE_PROJECT_ADDON_CATALOG: fixture.url };
const installed = join(userData, "project-addons", "lucky_items", "addon.json");

try {
  // ---- listing and refusals (in process)
  const state = await catalogState();
  const byId = (id: string) => state.addons.find((a) => a.id === id);
  check(!state.error && byId("vehicles")?.builtin === true, `catalog: fetched, Vehicles listed as built in (${state.error ?? "no error"})`);
  check(byId("lucky_items")?.installed === undefined && byId("lucky_items")?.features.length === 2 && byId("lucky_items")?.engines.length === 5, "catalog: lucky_items not installed, features and engines listed");
  check(byId("future_pack")?.tooOld === true, "catalog: future_pack needs a newer MCEdge");
  check((await catalogState("tr")).addons.find((a) => a.id === "lucky_items")?.name === "Şanslı eşyalar", "catalog: Turkish name");
  const badSum = await refused(() => installCatalogAddon("broken_sum"));
  check(/SHA-256/.test(badSum) && !existsSync(join(userData, "project-addons", "broken_sum")), `install refused on a wrong SHA-256: ${badSum.slice(0, 90)}`);
  const tooNew = await refused(() => installCatalogAddon("future_pack"));
  check(/needs MCEdge 99\.0\.0/.test(tooNew), `install refused for a newer MCEdge: ${tooNew}`);
  check(/built into MCEdge/.test(await refused(() => installCatalogAddon("vehicles"))), "install refused for a built-in add-on");

  // ---- optional fields and logos
  const lucky = byId("lucky_items")!;
  check(lucky.homepage === "https://example.com/lucky" && lucky.license === "MIT" && lucky.updated === "2026-12-01" && lucky.downloadSize! > 100 && lucky.logo?.startsWith("http") === true, "catalog: homepage, licence, date, size and logo listed");
  const vehicles = byId("vehicles")!;
  check(vehicles.features.length === 5 && !!vehicles.homepage && !!vehicles.license && vehicles.logo === "config/logos/addons/vehicles.png", "built-in Vehicles: features, website, licence and logo");
  check((await catalogState("tr")).addons.find((a) => a.id === "vehicles")!.features[0].startsWith("Hız"), "built-in Vehicles: Turkish features");
  check(logoProblem((await addonLogo("vehicles"))!) === undefined, "logo: the built-in one meets the catalog's own rules");
  check((await addonLogo("lucky_items"))!.equals(LOGOS.good) && (await addonLogo("future_pack")) === undefined, "logo: fetched; none without the field");
  const asked = fixture.logoRequests();
  await addonLogo("lucky_items");
  check(fixture.logoRequests() === asked, "logo: the second time from the cache");
  check(/SHA-256/.test(await refused(() => addonLogo("broken_sum"))), "logo: wrong checksum refused");
  const cached = () => readdirSync(join(userData, "addon-logos"));
  check(cached().length === 1, "logo: a refused one is not kept");
  writeFileSync(join(userData, "addon-logos", cached()[0]), "changed");
  check((await addonLogo("lucky_items"))!.equals(LOGOS.good), "logo: a changed cache file is fetched again");
  const withLogo = async (logo: object) => {
    fixture.setExtra({ logo });
    await catalogState("en", true);
    return refused(() => addonLogo("lucky_items"));
  };
  for (const [name, why] of [["svg", "not a PNG"], ["html", "damaged"], ["wide", "square"], ["huge", "square"], ["animated", "still image"], ["cut", "damaged"], ["heavy", "larger than 256 KB"]] as const) {
    const reason = await withLogo(fixture.logo(name));
    check(reason.includes(why), `logo ${name} refused: ${reason}`);
  }
  check(cached().length === 0, "logo: ones the catalog no longer names leave the cache");
  const good = fixture.logo("good");
  check((await withLogo({ ...good, url: good.url.replace("good", "moved") })) === "", "logo: a redirect is followed");
  check(/only https/.test(await withLogo({ ...fixture.logo("wide"), url: good.url.replace("good", "insecure") })), "logo: a redirect to plain http on another computer refused");
  check(/only https/.test(await withLogo({ ...fixture.logo("wide"), url: "http://logos.invalid/x.png" })), "logo: plain http refused");
  fixture.setExtra({ logo: "x.png", homepage: "javascript:alert(1)", license: "<b>", updated: "yesterday", size: -1 });
  const bad = await catalogState("en", true);
  const kept = bad.addons.find((a) => a.id === "lucky_items")!;
  check(bad.problems.length === 5 && !kept.logo && !kept.homepage && !kept.license && !kept.updated && !kept.downloadSize, `unusable optional fields are left out, the entry stays: ${bad.problems.join("; ")}`);

  // ---- MCP: install, turn on, field shows, remove refused while on, allowed after
  const project = makeTempDir("mcedge-q455-");
  writeFileSync(join(project, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "catalog", name: "Catalog", version: "0.1.0", package: "dev.mcedge.catalog", authors: ["MCEdge"], description: "Q455", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
  const mcp = await connect(project, env);
  try {
    check(["list_addon_catalog", "install_addon", "update_addon", "remove_addon"].every((tool) => mcp.tools.includes(tool)), "MCP: the four catalog tools exist");
    const listed = await mcp.call("list_addon_catalog");
    check(listed.addons.some((a: { id: string }) => a.id === "lucky_items"), "MCP list_addon_catalog: lucky_items listed");
    check(String(await mcp.call("install_addon", { id: "broken_sum" }, true)).includes("SHA-256"), "MCP install_addon: wrong SHA-256 refused");
    const done = await mcp.call("install_addon", { id: "lucky_items" });
    check(done.installed?.version === "1.0.0" && existsSync(installed), "MCP install_addon: installed into <userData>/project-addons/lucky_items");
    const addons = await mcp.call("list_project_addons");
    check(addons.some((a: { id: string; enabled: boolean }) => a.id === "lucky_items" && !a.enabled), "MCP list_project_addons: the installed add-on is offered, off");
    const hasField = async () => JSON.stringify(await mcp.call("element_type_schema", { type: "item", compact: true, page: "properties" })).includes(LUCKY_FIELD.key);
    check(!(await hasField()), "MCP off: the add-on's field is hidden");
    await mcp.call("set_project_addon", { id: "lucky_items", enabled: true });
    check(await hasField(), "MCP on: element_type_schema shows the add-on's field");
    resetTypeRegistry();
    const item = typeRegistry().byId.get("item")!;
    const keys = (mod: { addons?: string[] }) => typeFields(typeForProject(item, mod)).map((f) => f.key);
    check(keys({ addons: ["lucky_items"] }).includes(LUCKY_FIELD.key) && !keys({}).includes(LUCKY_FIELD.key), "registry: the field shows only with the add-on on");
    check(keys({ addons: ["lucky_items"] }).indexOf(LUCKY_FIELD.key) === keys({ addons: ["lucky_items"] }).indexOf("rarity") + 1, "registry: the field sits after rarity");
    check(validateProject(loadProject(project), project).every((i) => i.code !== "unknownAddon"), "validation: the installed add-on is known");
    const blocked = String(await mcp.call("remove_addon", { id: "lucky_items" }, true));
    check(/used by open projects/.test(blocked) && existsSync(installed), `MCP remove_addon refused while on: ${blocked.slice(0, 90)}`);
    await mcp.call("set_project_addon", { id: "lucky_items", enabled: false });
    check((await mcp.call("remove_addon", { id: "lucky_items" })).removed === "lucky_items" && !existsSync(installed), "MCP remove_addon: allowed once off, folder gone");
    check(!(await mcp.call("list_project_addons")).some((a: { id: string }) => a.id === "lucky_items"), "MCP: removed add-on no longer offered");

    // ---- update
    await mcp.call("install_addon", { id: "lucky_items" });
    check(String(await mcp.call("update_addon", { id: "lucky_items" }, true)).includes("up to date"), "MCP update_addon: refused while up to date");
    fixture.setLuckyVersion("1.1.0");
    const fresh = await mcp.call("list_addon_catalog", { refresh: true });
    check(fresh.addons.find((a: { id: string }) => a.id === "lucky_items")?.update === "1.1.0", "MCP list_addon_catalog refresh: update 1.1.0 offered");
    check((await mcp.call("update_addon", { id: "lucky_items" })).updated?.version === "1.1.0" && JSON.parse(readFileSync(installed, "utf8")).version === "1.1.0", "MCP update_addon: 1.1.0 installed");
  } finally {
    await mcp.close();
  }
} finally {
  await fixture.close();
}
console.log(failed ? "FAILED" : "PASS");
process.exit(failed ? 1 : 0);
