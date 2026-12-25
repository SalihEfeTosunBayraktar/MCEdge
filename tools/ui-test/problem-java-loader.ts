/**
 * Q305: a java_code block with no loader tag whose code imports net.neoforged is treated as NeoForge, and the Problems
 * panel warns before the build that the other loaders leave it out. A block tagged "any" with neutral code gives no loader
 * warning. Both blocks are for 26.3, so each procedure also gets the one warning about the engines of other versions (Q445).
 *   node tools/ui-test/problem-java-loader.ts
 */
import { assert, exampleProject, run, evidence } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = evidence("design/305");
const stack = (code: string) => ({ format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, { block: "java_code", fields: { code, deps: "", imports: "", gen: "26.3", loader: "any" } }] }] });

const project = exampleProject();
addElement(project, "procedure", "neo_only", { title: "neo_only", returnType: "none", program: stack("net.neoforged.neoforge.common.NeoForge.EVENT_BUS.hashCode();") });
addElement(project, "procedure", "neutral", { title: "neutral", returnType: "none", program: stack("int x = 1;") });

await run(async (app) => {
  await app.waitFor(`document.querySelector(".tile")`);
  await app.waitFor(`document.querySelector(".sitem.warn")`, 30000);
  await app.eval(`document.querySelector(".sitem.warn").click()`);
  await app.waitFor(`document.querySelector(".problems li[data-severity]")`, 20000);
  const rows = await app.eval<{ path: string; severity: string; text: string }[]>(`[...document.querySelectorAll(".problems li[data-severity]")].map((li) => ({ path: li.querySelector("code").textContent, severity: li.dataset.severity, text: li.textContent }))`);
  const mine = rows.filter((r) => r.path.includes("procedure/"));
  assert(mine.every((r) => r.severity === "warning"), `only warnings: ${JSON.stringify(rows)}`);
  const version = mine.filter((r) => r.text.includes("has no block for the Minecraft version of"));
  assert(version.length === 2 && ["neo_only", "neutral"].every((id) => version.some((r) => r.path.startsWith(`procedure/${id}.`))), `one version warning per procedure: ${JSON.stringify(rows)}`);
  assert(version.every((r) => r.text.includes("fabric-1.21.5") && !r.text.includes("26.3")), `the version warning leaves out the 26.3 engines: ${JSON.stringify(version)}`);
  const loader = mine.filter((r) => !version.includes(r));
  assert(loader.length === 1 && loader[0].path.startsWith("procedure/neo_only."), `one loader warning, for neo_only: ${JSON.stringify(rows)}`);
  assert(loader[0].text.includes("neoforge") && loader[0].text.includes("fabric-26.3"), `message names the loader and engines: ${loader[0].text}`);
  await app.shot(`${OUT}/problems-java-loader.png`);
}, { project, language: "en", theme: "dark" });
console.log("problem-java-loader UI OK");
