import { dirname, join } from "node:path";
import CONFIG from "../../config/engines.json" with { type: "json" };
import { typeRegistry } from "../elements/registry.ts";
import { builtinLogo } from "../logo.ts";
import { ROOT } from "../paths.ts";
import { engineCoverage } from "./coverage.ts";
import type { Engine } from "./registry.ts";

/** What the Engines page and list_engines say about an engine besides its state; the texts are in config/engines.json. */
export interface EngineAbout {
  /** Who provides the MCEdge engine; an engine from the user's engines folder does not say. */
  author?: string;
  /** Ships with MCEdge, so it always fits this MCEdge. */
  builtin: boolean;
  description: string;
  features: string[];
  /** The mod loader the engine builds for: another project's work. */
  project?: { name: string; homepage: string; license: string };
  /** The loader version it builds with. */
  loaderVersion?: string;
  /** Java version of the game. */
  java: number;
  /** Repository path of its logo (config/logos/engines). */
  logo?: string;
}

const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]));

export const isBuiltinEngine = (engine: Engine): boolean => dirname(engine.dir) === join(ROOT, "engines");

export function engineAbout(engine: Engine, language = "en"): EngineAbout {
  const texts = CONFIG.about[language.startsWith("tr") ? "tr" : "en"];
  const project = (CONFIG.loaders as Record<string, { name: string; homepage: string; license: string; version: string }>)[engine.loader];
  const builtin = isBuiltinEngine(engine);
  const coverage = engineCoverage(engine);
  const types = [...typeRegistry().byId.keys()];
  const values = { loader: project?.name ?? engine.loader, minecraft: engine.minecraft, java: engine.java, types: types.filter((id) => coverage[id]).length, total: types.length };
  return {
    ...(builtin ? { author: CONFIG.author, logo: builtinLogo("engines", engine.id) } : {}),
    builtin,
    description: fill(texts.description, values),
    features: texts.features.map((line) => fill(line, values)),
    ...(project ? { project: { name: project.name, homepage: project.homepage, license: project.license }, loaderVersion: engine.versions[project.version] } : {}),
    java: engine.java,
  };
}
