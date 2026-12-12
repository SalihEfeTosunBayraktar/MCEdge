/**
 * Q387: the toolchains folder tests use. JDKs, Gradle and the Java language server are downloaded once per machine into
 * $MCEDGE_TOOLCHAINS, else <root>/.toolchains (src/engines/toolchains.ts). A git worktree has an empty .toolchains of its
 * own, so a test that starts the CLI or the MCP server there would download them all (and time out): it uses the main
 * checkout's folder instead. The installed app and CLI always set MCEDGE_TOOLCHAINS (userData), so only tests need this.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO = resolve(import.meta.dirname, "..");

/** $MCEDGE_TOOLCHAINS, else the main checkout's .toolchains when it exists; undefined leaves the default. */
export function sharedToolchains(): string | undefined {
  if (process.env.MCEDGE_TOOLCHAINS) return process.env.MCEDGE_TOOLCHAINS;
  const common = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: REPO, encoding: "utf8" }).stdout.trim();
  const shared = common ? join(common, "..", ".toolchains") : "";
  return shared && existsSync(shared) ? shared : undefined;
}
