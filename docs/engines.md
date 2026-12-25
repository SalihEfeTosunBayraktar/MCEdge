# Engines

An engine builds a mod for one mod loader and one Minecraft version. The engine code ships with MCEdge and is small; the
JDKs, Gradle, Minecraft and the loader's libraries are large, so they are downloaded only for the engines you use.

Manage engines in the app (Build > Engines), on the command line (`mcedge engines [activate|deactivate|remove <id>]`) or
with the MCP tools `list_engines`, `activate_engine`, `deactivate_engine` and `remove_engine`.

| State | Meaning |
| --- | --- |
| Active | Offered for new projects and as a target; builds and runs |
| Not active | Not offered and does not build. Projects that target it keep that setting; the app offers to activate it |
| Downloaded | Nothing is left to download for a build or a test run |

The page of an engine shows its logo, who provides the MCEdge engine, what it generates, its size, and the loader project
it builds for with that project's version, licence and website. Texts: `config/engines.json`; logos: original MCEdge art in
`config/logos/engines` ([addons.md](addons.md#catalog-q455), "Logos").

- A fresh install starts with NeoForge 26.3. After an update, every engine you had downloaded or used in a recent project is
  active.
- **Download** (or **Activate**) fetches the JDKs and Gradle (SHA-256 checked), Minecraft, the loader and the game's files
  (sounds, languages, textures), so neither the first build nor the first run downloads anything. The page shows about how
  much it is before you start. **Cancel download** stops it; the next download goes on with what is there. An engine that is
  active but not downloaded gets the same files with its first build. **Deactivate** keeps them.
- **Remove** deletes what MCEdge downloaded only for that engine. A JDK or Gradle version that another engine or the Java
  editor needs stays; the page shows both sizes. The game's files are kept per engine, so removing one never takes them
  from another engine or program.
- The last active engine cannot be turned off.

## Where the files are

| Files | Folder |
| --- | --- |
| JDKs and Gradle | `%APPDATA%/MCEdge/toolchains` (`$MCEDGE_TOOLCHAINS`; `.toolchains` in a checkout) |
| Minecraft, the loader, libraries, the game's files | `gradle-home/<engine>` in that folder |
| The state | `engines.json` in that folder |

Engines used before MCEdge managed them keep Minecraft and the loader in your own Gradle folder (`~/.gradle`). Other
programs use that folder too, so MCEdge neither counts nor deletes it. After Remove and Activate the engine has a folder of
its own.

Only proxy settings are taken over from your `~/.gradle/gradle.properties` into an engine's own folder.

`MCEDGE_ACTIVE_ENGINES` (`all`, or ids with commas) replaces the state, for tests and CI. Code: `src/engines/manager.ts`,
`src/build/prepareEngine.ts`; checks: `tools/codegen-test/engine-manager-check.ts` and, with real downloads and a server
(heavy), `tools/engine-download.ts`, which also prints the sizes for `homeMb` in `config/engines.json`.

## NeoForge 1.21.1

Everything the other engines generate is generated here too; what the loader has no hook for, MCEdge writes itself (falling
leaves with a chosen particle, for example). Only what Minecraft got after 1.21.1 is missing, and the editor marks it:

- Dry foliage: the biome colour and the tint of blocks and plants (a fluid with that tint gets its fixed colour).
- Leaves without a chosen particle do not drop tinted leaves.
- Step sounds `LEAF_LITTER`, `CACTUS_FLOWER`, `IRON`, `SPAWNER`, `CREAKING_HEART`, `RESIN` and `RESIN_BRICKS`.
- The use animation `bundle`, attribute modifiers for the `saddle` slot, overlays on the test block screens.
- Attributes and the resin trim material the game got later (left out, attributes with a warning).

A painting's title and author show through its language keys. `java_code` blocks have a Java version of their own for 1.21.1:
code written for 1.21.5 does not run here.
