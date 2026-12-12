import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "../fsAtomic.ts";
import { UserError } from "../userError.ts";
import { FONTS_FILE, fontKindOf, fontNameOf, fontSettingsOf, type FontKind, type FontSettings } from "./fontTypes.ts";
import { listResources } from "./files.ts";

/** Project fonts (Q359, src/resources/fontTypes.ts): the files of fonts/ and their settings in fonts.json. */

export interface ProjectFont {
  /** "fonts/pixel.ttf" */
  path: string;
  name: string;
  kind: FontKind;
  settings: FontSettings;
}

function readStored(dir: string): Record<string, unknown> {
  const file = join(dir, FONTS_FILE);
  if (!existsSync(file)) return {};
  const value: unknown = JSON.parse(readFileSync(file, "utf8"));
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** The project's fonts with their settings (defaults where fonts.json has none). */
export function projectFonts(dir: string): ProjectFont[] {
  const stored = readStored(dir);
  return listResources(dir, "font").map((path) => {
    const name = fontNameOf(path);
    return { path, name, kind: fontKindOf(path), settings: fontSettingsOf(stored[name]) };
  });
}

/** Writes one font's settings into fonts.json. */
export function saveFontSettings(dir: string, name: string, settings: Partial<FontSettings>): void {
  if (!projectFonts(dir).some((f) => f.name === name)) throw new UserError("error.resource.notOne", { path: `fonts/${name}` });
  const stored = readStored(dir);
  stored[name] = fontSettingsOf({ ...fontSettingsOf(stored[name]), ...settings });
  writeFileAtomic(join(dir, FONTS_FILE), `${JSON.stringify(stored, null, 2)}\n`);
}

/** Drops a deleted font's settings. */
export function forgetFontSettings(dir: string, name: string): void {
  const stored = readStored(dir);
  if (!(name in stored)) return;
  delete stored[name];
  writeFileAtomic(join(dir, FONTS_FILE), `${JSON.stringify(stored, null, 2)}\n`);
}
