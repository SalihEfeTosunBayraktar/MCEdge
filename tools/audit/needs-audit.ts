/**
 * Q376: does a change need a resource audit? The audits run when the structure of the app or of the generated content
 * changes, not on a timer. This reads the changed paths of a git range and prints which audit applies:
 *   app      app shell, layout, editors, state stores, IPC (app/main, app/preload, app/renderer/src outside the
 *            strings and styles), and the renderer's heavy libraries in package.json
 *   engines  what the generated mods are made of: src/generator, src/procedures, src/elements, src/ir, element-types,
 *            engines (templates), layers
 *   both / none
 *
 *   node tools/audit/needs-audit.ts [<base>..<head> | <base>]     (default main...HEAD; a single ref compares it to HEAD)
 *
 * Exit code 0 always; the last line is `audit: app|engines|both|none`. docs/audit/README.md has the rule: a structural
 * queue item does not close until an audit run is in its Evidence.
 */
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..", "..");

/** Path rules, first match wins; `null` means the path never needs an audit. */
const RULES: [RegExp, "app" | "engines" | null][] = [
  [/^(docs|design|tools|examples|spikes|schemas)\//, null],
  [/^config\/ui-strings\//, null],
  [/\.(md|png|jpg|svg)$/, null],
  [/^app\/renderer\/src\/.*\.css$/, null],
  [/^app\/(main|preload)\//, "app"],
  [/^app\/renderer\/(index\.html|src\/)/, "app"],
  [/^electron\.vite\.config\.ts$/, "app"],
  [/^src\/(generator|procedures|elements|ir)\//, "engines"],
  [/^(element-types|engines|layers)\//, "engines"],
];
/** package.json counts for the app when a dependency of the window changes (not scripts or metadata). */
const APP_DEPENDENCIES = /"(electron|react|react-dom|blockly|monaco-editor|three|immer|@tanstack\/react-virtual)"\s*:/;

export function classify(paths: string[], packageDiff = ""): { app: string[]; engines: string[] } {
  const out = { app: [] as string[], engines: [] as string[] };
  for (const path of paths) {
    const rule = RULES.find(([pattern]) => pattern.test(path));
    if (rule?.[1]) out[rule[1]].push(path);
  }
  if (paths.includes("package.json") && packageDiff.split("\n").some((line) => /^[+-]/.test(line) && APP_DEPENDENCIES.test(line))) out.app.push("package.json");
  return out;
}

if (import.meta.main) {
  const arg = process.argv[2] ?? "main...HEAD";
  const range = arg.includes("..") ? arg : `${arg}..HEAD`;
  const git = (...args: string[]) => {
    const r = spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout;
  };
  const paths = git("diff", "--name-only", range).split("\n").filter(Boolean);
  const result = classify(paths, paths.includes("package.json") ? git("diff", range, "--", "package.json") : "");
  for (const kind of ["app", "engines"] as const) {
    if (result[kind].length) console.log(`${kind}: ${result[kind].length} structural paths, e.g. ${result[kind].slice(0, 5).join(", ")}`);
  }
  const which = result.app.length && result.engines.length ? "both" : result.app.length ? "app" : result.engines.length ? "engines" : "none";
  const commands = { app: "npm run audit:resources", engines: "node tools/codegen-test/resource-audit.ts", both: "npm run audit:resources and node tools/codegen-test/resource-audit.ts", none: "" };
  if (which !== "none") console.log(`run: ${commands[which]}`);
  console.log(`audit: ${which}`);
}
