import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { isInside } from "../fsSafe.ts";
import { UserError } from "../userError.ts";

/** Copies a project texture to any file, with its animation (.mcmeta) when it has one. Returns the files written. */
export function exportTexture(projectDir: string, path: string, target: string): string[] {
  const source = join(projectDir, path);
  if (!isInside(projectDir, source, false) || !/\.png$/i.test(path) || !existsSync(source)) throw new UserError("error.texture.missing", { path });
  if (!isAbsolute(target)) throw new UserError("error.texture.targetRelative", { path: target });
  const file = /\.png$/i.test(target) ? target : `${target}.png`;
  mkdirSync(dirname(file), { recursive: true });
  copyFileSync(source, file);
  if (!existsSync(`${source}.mcmeta`)) return [file];
  copyFileSync(`${source}.mcmeta`, `${file}.mcmeta`);
  return [file, `${file}.mcmeta`];
}
