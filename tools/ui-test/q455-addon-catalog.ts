/**
 * Q455: the project add-on catalog in Workspace settings > Add-ons, against the local fixture catalog
 * (tools/codegen-test/q455-catalog-fixture.ts, 127.0.0.1). The Add-ons table keeps its State column clear of the details
 * drawer (Q454 leftover); Browse catalog lists the add-ons; an add-on's page shows author, features and the engine and
 * Minecraft version table; Install puts it into the user data and it appears among the project add-ons; Uninstall is
 * refused while the project has it on. Dark theme; screenshots go to design/455/. Install, update and remove rules are
 * checked by tools/codegen-test/q455-addon-catalog-check.ts.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { serveCatalog } from "../codegen-test/q455-catalog-fixture.ts";
import { makeTempDir } from "../test-temp.ts";
import { assert, evidence, exampleProject, openDetails, run } from "./cdp.ts";
import { listEngines } from "../../src/engines/registry.ts";

const fixture = await serveCatalog();
process.env.MCEDGE_PROJECT_ADDON_CATALOG = fixture.url;
const project = exampleProject();
const userData = makeTempDir("mcedge-q455-ui-");
const OUT = evidence("design/455");
const cell = (row: string, column: number) => `[...document.querySelectorAll(".view .grid tbody tr")].find((r) => r.textContent.includes(${JSON.stringify(row)}))?.children[${column}]`;

try {
  await run(async (app) => {
    await app.click(".rtab", "Workspace settings");
    await app.click(".view [role=tab]", "Add-ons");
    await app.click(".view .grid tbody tr", "Vehicles");
    await openDetails(app);
    const clear = await app.eval<boolean>(`(() => { const state = ${cell("Vehicles", 3)}.getBoundingClientRect(); return state.right <= document.querySelector(".view .griddrawer").getBoundingClientRect().left; })()`);
    assert(clear, "the State column ends left of the details drawer");
    await app.shot(`${OUT}/addons-tab-drawer-dark.png`);

    await app.click(".view .abtn", "Browse catalog");
    await app.waitFor(`${cell("Lucky items", 0)}`);
    assert(await app.eval<boolean>(`${cell("Vehicles", 3)}.textContent === "Built in"`), "Vehicles is listed as built in");
    assert(await app.eval<boolean>(`${cell("Future pack", 3)}.textContent === "Needs a newer MCEdge"`), "Future pack needs a newer MCEdge");
    const logo = (id: string) => `document.querySelector("[data-testid=logo-${id}]")?.dataset.state`;
    await app.waitFor(`${logo("lucky_items")} === "image" && ${logo("vehicles")} === "image"`);
    assert(await app.eval<string>(logo("broken_sum")) === "placeholder" && await app.eval<string>(logo("future_pack")) === "placeholder", "a refused or missing logo shows the placeholder");
    await app.shot(`${OUT}/catalog-list-dark.png`);

    await app.click(".view .grid tbody tr", "Vehicles");
    await app.waitFor(`document.querySelector("[data-testid=addon-page]")`);
    assert(/MCEdge.*Features.*Towing.*GPL-3.0-or-later/s.test(await app.eval<string>(`document.querySelector("[data-testid=addon-page]").textContent`)), "Vehicles has a complete page");
    await app.shot(`${OUT}/vehicles-page-dark.png`);
    await app.click(".view .abtn", "All add-ons");

    await app.click(".view .grid tbody tr", "Lucky items");
    await app.waitFor(`document.querySelector("[data-testid=addon-page]")`);
    const page = await app.eval<string>(`document.querySelector("[data-testid=addon-page]").textContent`);
    assert(page.includes("Test author") && page.includes("A Lucky charm switch on every item") && page.includes("MIT") && page.includes("example.com/lucky") && page.includes("to download"), "the page shows author, features, licence, website and size");
    assert(await app.eval<number>(`document.querySelectorAll("[data-testid=addon-engines] tbody tr").length`) === listEngines().length, "the engine table has a row per engine");
    await app.shot(`${OUT}/addon-page-dark.png`);

    await app.click(".view .abtn", "Install");
    await app.waitFor(`[...document.querySelectorAll(".view .abtn")].some((b) => b.textContent === "Uninstall")`, 15000);
    assert(existsSync(join(userData, "project-addons", "lucky_items", "addon.json")), "installed into the user data");
    await app.shot(`${OUT}/addon-installed-dark.png`);

    await app.click(".view .abtn", "All add-ons");
    await app.click(".view .abtn", "Project add-ons");
    await app.click(".view .grid tbody tr", "Lucky items");
    await openDetails(app);
    await app.setValue("select[aria-label='Lucky items']", "on");
    await app.sleep(800);
    await app.waitFor(`!document.querySelector(".smsg.saving")`);
    await app.click(".view .abtn", "Browse catalog");
    await app.click(".view .grid tbody tr", "Lucky items");
    await app.click(".view .abtn", "Uninstall");
    await app.waitFor(`document.querySelector("[data-testid=listing-error]")`, 10000);
    assert(/used by open projects/.test(await app.eval<string>(`document.querySelector("[data-testid=listing-error]").textContent`)), "Uninstall is refused while the project has it on");
    assert(existsSync(join(userData, "project-addons", "lucky_items", "addon.json")), "still installed");
    await app.shot(`${OUT}/addon-remove-refused-dark.png`);
    console.log("PASS q455 add-on catalog");
  }, { project, userData, theme: "dark" });
} finally {
  await fixture.close();
}
