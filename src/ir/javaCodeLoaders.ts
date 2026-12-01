import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../paths.ts";
import type { Element, ProjectIssue } from "../elements/model.ts";
import { listEngines } from "../engines/registry.ts";
import { javaCodeLoader } from "../procedures/blockTypes.ts";
import { programOf } from "../procedures/project.ts";
import { mainStack, walkNodes } from "../procedures/model.ts";

/**
 * A java_code block written for one loader (its loader field, or the net.neoforged / net.minecraftforge / net.fabricmc
 * classes in its code and imports, Q305) is left out of every other loader's build. Reported before the build, for each
 * block, against the engines the project builds that have the block's Minecraft version.
 */
export function javaCodeLoaderIssues(elements: Record<string, Element[]>, targets: readonly string[] | undefined): ProjectIssue[] {
  const procedures = elements.procedure ?? [];
  if (!procedures.length) return [];
  const engines = listEngines().filter((e) => !targets?.length || targets.includes(e.id));
  const gen = (minecraft: string) => (minecraft === "1.16.5" ? "1.16.5" : minecraft.startsWith("1.21") ? "1.21.5" : "26.3");
  const messages = JSON.parse(readFileSync(join(ROOT, "config/messages.json"), "utf8")) as Record<string, string>;
  const issues: ProjectIssue[] = [];
  for (const procedure of procedures) {
    const program = programOf(procedure);
    const main = mainStack(program);
    if (!main) continue;
    for (const { node, path, stack } of walkNodes(program)) {
      if (node.block !== "java_code" || node.disabled || program.stacks[stack] !== main) continue;
      const loader = javaCodeLoader(node.fields);
      if (loader === "any") continue;
      const skipped = engines.filter((e) => gen(e.minecraft) === node.fields?.gen && e.loader !== loader).map((e) => e.id);
      if (!skipped.length) continue;
      const list = skipped.join(", ");
      issues.push({
        path: `procedure/${procedure.id}.program.${path}`,
        message: messages.javaCodeLoader.replace("{loader}", loader).replace("{engines}", list),
        code: "javaCodeLoader",
        values: { loader, engines: list },
      });
    }
  }
  return issues;
}
