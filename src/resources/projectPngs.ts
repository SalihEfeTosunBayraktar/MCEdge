import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** The project folders PNG textures live in: textures/ and models/ (where model textures are looked up too). */
export const TEXTURE_ROOTS = ["textures", "models"] as const;

/**
 * Every project PNG under textures/ and models/, project-relative with "/" and sorted (Q356). Nothing else in the project
 * root is scanned: docs/, tools/ and other folders hold screenshots and recipe images that are not mod textures.
 */
export function projectPngs(dir: string): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    const abs = join(dir, rel);
    if (!existsSync(abs)) return;
    // withFileTypes: the listing already says what is a folder, so only links are stat'ed, not 680 PNGs (Q280).
    for (const entry of readdirSync(abs, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const path = `${rel}/${entry.name}`;
      if (entry.isDirectory() || (entry.isSymbolicLink() && statSync(join(dir, path)).isDirectory())) walk(path);
      else if (entry.name.toLowerCase().endsWith(".png")) out.push(path);
    }
  };
  for (const root of TEXTURE_ROOTS) walk(root);
  return out.sort();
}
