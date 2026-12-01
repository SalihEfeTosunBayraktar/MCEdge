import { UserError } from "../userError.ts";
/**
 * The mod id rule of the loaders (Forge, NeoForge, Fabric): 2-64 characters, lowercase letters, digits and "_",
 * starting with a letter. One place for the new-project dialog, the identity change, the project validation
 * and the workspace import (Q325).
 */
export const MOD_ID_PATTERN = /^[a-z][a-z0-9_]{1,63}$/;

/** Ids the game or a loader owns: a mod with one of them fails to load. Dependencies may name them. */
export const RESERVED_MOD_IDS: ReadonlySet<string> = new Set(["minecraft", "forge", "neoforge", "fabric", "fabricloader", "java", "c", "mcp"]);

/** Why `id` cannot be a mod id, or undefined. */
export function modIdProblem(id: string): UserError | undefined {
  if (!MOD_ID_PATTERN.test(id)) return new UserError("error.modId.invalid", { id });
  if (RESERVED_MOD_IDS.has(id)) return new UserError("error.modId.reserved", { id });
  return undefined;
}
