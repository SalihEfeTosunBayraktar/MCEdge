# MCP server

MCEdge is MCP-first: an AI agent connected over the Model Context Protocol can do everything the app can. The
server works on one project folder at a time, an MCEdge project or a plain Gradle mod (code project mode); `open_project`
moves it to another one the user allowed. It talks over stdio;
the AI client starts it.

**Installed app** (no Node.js or sources needed, Q201): the client runs the app's exe as Node, with the environment
variable `ELECTRON_RUN_AS_NODE=1`, on the server bundled in the app (`out/cli/index.js` in `resources/app.asar`, built
from `app/cli/index.ts` by `vite.cli.config.ts`):

```
"<install folder>\MCEdge.exe" "<install folder>\resources\app.asar\out\cli\index.js" mcp <project folder>
```

The default per-user install folder is `%LOCALAPPDATA%\Programs\MCEdge`. **Help > Connect an AI agent** (also
*Connect an agent* in the Agents panel) shows this command with the real paths and the open project, and the same as
setup for Claude Code (`claude mcp add --transport stdio --env ELECTRON_RUN_AS_NODE=1 mcedge -- ...`), Codex
(`[mcp_servers.mcedge]` in `~/.codex/config.toml`) and the clients that read an `mcpServers` JSON (Gemini CLI,
Cursor, Claude Desktop). In this mode the exe is plain Node: no window and no Chromium, and stdout carries only
JSON-RPC (logs go to stderr). The server reads the app's `resources/core` (element types, engines, layers, schemas)
and downloads JDKs and Gradle into the app's toolchains folder (`%APPDATA%\MCEdge\toolchains`), like the app. The
portable exe cannot serve agents: its launcher unpacks the app to a temporary folder deleted when it closes and does
not pass stdio through.

**Source checkout** (Node.js 24, `npm install`):

```
node src/cli.ts mcp <project folder>
```

**More than one project** (Q314): add `--allow-projects <folder>` (repeatable; a project, or a folder with projects in it)
after the project folder, and the agent can move the server with `open_project`. Without it the server stays on its own
project. Every tool is bound to the open project: a switch removes all tools and registers the new project's (the client
gets `tools/list_changed`), and a "for this session" run approval does not carry over. It is refused while another call, a
game or a Gradle task of the open project runs. Check: `node tools/mcp-test/open-project.ts`.

Every write goes to the same files the app reads (`mcedge.json`, `elements/<folder>/<id>.json`, `textures/`, ...),
through the same core functions the app uses. Tools answer with JSON text;
a tool that fails returns an error result with the reason. Paths are project-relative with forward slashes unless
a tool says "absolute" (files to import, export targets).

A call to a tool name that does not exist (Q403) keeps the SDK's `Tool X not found` error and its code, and the message adds the closest tools by name
and word overlap: `Tool list_procedures not found. Closest tools: read_procedure, write_procedure, procedure_blocks`. Tuning:
`config/mcp-tool-suggestions.json`. Check: `node tools/mcp-test/unknown-tool.ts`.

The server registers 187 distinct tools in `src/mcp/` (counted from the `registerTool` calls; `export_jar` is registered twice, once for MCEdge projects and once for Gradle mods, and `generate_texture` exists only while a healthy add-on provides it). The tables below describe them by area. Tools marked *MCEdge* exist only for MCEdge projects; the rest also work on Gradle mods. `tools/mcp-test/` holds
the tests (`surface.ts` walks every area below, `menu-commands.ts` covers resources and Gradle runs). They start the
source server; with `MCEDGE_MCP_EXE=<install folder>\MCEdge.exe` they start an installed or packaged app's instead, and
`installed.ts` checks that one end to end (clean stdout, tool list, reads and a write on a copy of examples/hello).

## Project and mod settings (Workspace settings)

| Tool | Arguments | What it does |
| --- | --- | --- |
| `project_info` | - | Kind (mcedge or gradle), name, mod settings and engines, `activeEngine` (`id`, `selectedAt`, `lastRunAt`: the engine the user last selected and ran in the app, absent until they chose one; build and run that engine unless told otherwise instead of guessing from `out/`), or the Gradle mod's JDK, and `memory`: the limits light mode (Preferences > Performance) gives Gradle and jdtls (`mode` normal or low, `jdtlsMb`, `gradleMb`; absent leaves the project's own setting). Builds you start run with them, so a low heap can fail a big build: say so to the user instead of raising it yourself. |
| `open_project` | `dir` (absolute) | Opens another project in this server: every tool works on it from then on. Only in folders allowed with `--allow-projects`; refused while a call, game or Gradle task of the open project runs. Returns `dir`, `kind`, `name` |
| `create_project` | `parent` (absolute), `name`, `modId`, `package?`, `engines?`, `template?` (`empty`, `example`), `starter?` (`{ id, params }` of the gallery, added to an empty project), `folder?`, `author?` | File > New project (KUYRUK 126): makes `<parent>/<folder or modId>` (must not exist or be empty). `empty` has no elements; `example` is the bundled example (item, block, tool, recipes, creative tab) renamed to the new mod id and package, without its dependencies. The package defaults to `com.<author or example>.<modId>`; `engines` saves the target engines. This server stays on its project; run `mcedge mcp <new folder>` to work in the new one. |
| `get_mod` *MCEdge* | - | Mod settings: id, name, version, package, authors, description, license, website, credits, logo, dependencies. |
| `update_mod` *MCEdge* | `name`, `id`, `version`, `package`, `engines`, `authors`, `description`, `license`, `website`, `credits`, `logo`, `dependencies` | Changes only the given keys; `dependencies` replaces the list of `{ modId, version, required, side, source? }`; `source` says where dev runs get the jar: Modrinth by default (slug = modId, or `source.modrinth`; a mod Modrinth lacks is tried on CurseForge by `modId` when the computer has a CurseForge API key), `source.curseforge` (CurseForge project slug or numeric id; KUYRUK 173), or `source.maven` (`group:artifact:version`, `{loader}` and `{mc}` filled per engine) from `source.repository`. The CurseForge API key is set by the user in the app's Preferences (or `MCEDGE_CURSEFORGE_KEY`), never in the project. A new `id` or `package` goes through `change_mod_identity`, so ids and keys follow. Returns the settings and the problems about them. |
| `resolve_dependencies` *MCEdge* | `engines?`, `refresh?` | Downloads the jars of the dependencies for dev runs (KUYRUK 152): per engine the newest Modrinth (or CurseForge) version for its loader and Minecraft version that meets the dependency's version, plus the mods that version requires (or the Maven artifact). Each answer names its `source`; a CurseForge dependency without a key fails with a message saying where to set it, and a file its author keeps off third-party downloads fails too. Jars are cached once per machine as a local Maven repository under `<toolchains>/mods`; the generator adds them to the Gradle project (Fabric 1.21.5 `modImplementation`/`modRuntimeOnly`, Forge 1.16.5 `fg.deobf` copied into `run/mods` because FML 36 finds mods only there, NeoForge and Fabric 26.3 `implementation`/`runtimeOnly`; required dependencies also compile, optional ones are runtime only), so `runClient` and `runServer` load them. Builds, runs and exports resolve by themselves; a mod with no version for an engine is `unavailable` there, and a required one is also a generation warning. The generated metadata asks for the mod id the engine's jar really has (GeckoLib is `geckolib3` on 1.16.5). `refresh` looks for newer versions. |
| `list_dependency_jars` *MCEdge* | `engines?` | The same answer from the cache only (no network): per engine and dependency the status (`resolved`, `unavailable`, `failed`, `unresolved`), version, coordinates, jar file and `via` for a mod another one requires. The app reads it through `dependencyJars` (IPC `deps:jars`). |
| `change_mod_identity` *MCEdge* | `modId?`, `package?`, `dryRun?` | Changes the mod id and/or Java package and rewrites what names them: every `<old>:` id in elements, procedures, tags, variables, models and datapack files, the translation keys that carry the id (`item.<old>.ruby`), the `datapack/<old>` folder, and the package in element code. Checked first; a failed write leaves the project unchanged. Returns the files changed, keys renamed and values rewritten. |
| `validate_project` *MCEdge* | `include_ignored?` | Every problem the Problems panel shows, element tags included: `path`, `message`, `code` and `severity`. `error` blocks the CLI build (the generator, the compiler or the game would break: bad ids, missing texture files, broken references); `warning` (odd but builds and loads: a bad language code, a sound event's missing file, an unknown integration) and `info` (a legal but unusual value past a field's `warnAbove`/`warnBelow`, durability above 128000) do not. Problems the project ignores (`problems.json`) are left out; `include_ignored` lists them too, with `ignored: true` (KUYRUK 196). |
| `ignore_problem` *MCEdge* | `code`, `path?`, `undo?` | The Problems panel's Ignore: with `path` (as `validate_project` gives it) that one problem, without it every problem of check `code`; `undo` stops ignoring. Only warning and info checks; an error is refused (fix it). Writes `problems.json` (`{ ignore: [{ code, path }], ignoreChecks: [code], severity: { code: level } }`), committed with the project. Returns the settings. |
| `set_problem_severity` *MCEdge* | `code`, `severity` (`error`, `warning`, `info`, `default`) | Changes the severity of a warning or info check for this project (`problems.json`): `error` makes it block builds and keeps it from being ignored, `default` restores it. Error checks cannot be changed. |
| `list_integrations` | - | Optional mod integrations (config/integrations): name, the other mod per engine, `use` (off / optional / required) and the element fields each adds. |
| `set_integration` | `id`, `use` | Turns an integration off or on as an optional or required dependency: Gradle, mod metadata, generated code and the elements' fields (edited with `update_element`). |
| `list_project_addons` | - | Project add-ons ([addons.md](addons.md), e.g. Vehicles): author, version, engines, `enabled`, what each adds (element types, fields by type, procedure blocks) and, when on, where the project uses it. |
| `set_project_addon` | `id`, `enabled` | Turns a project add-on on or off (`mod.addons`). Off is refused while elements use it. While off, its types, fields and blocks are left out of `list_element_types`, `element_type_schema` and `procedure_blocks`, elements that use them are errors, and they are not generated. |
| `list_addon_catalog` | `refresh`, `language` (`en`, `tr`) | The project add-on catalog ([addons.md](addons.md#catalog-q455)): built-in, catalog and installed add-ons with author, version, description, features, engine ids, oldest MCEdge (`mcedge`), `homepage`, `license`, `updated`, `logo`, `downloadSize`, `diskSize`, `builtin`, `installed`, `update` and `tooOld`; `error` when the index could not be fetched (the cached copy is listed). |
| `install_addon` | `id` | Downloads a catalog add-on and installs it on this computer. Refused when its SHA-256 differs from the catalog's, it needs a newer MCEdge or its manifest does not fit. Then turn it on with `set_project_addon`. |
| `update_addon` | `id` | Installs the catalog's newer version of an installed add-on, with the same checks. |
| `remove_addon` | `id` | Removes an installed add-on. Refused while this project has it on or uses it; built-in add-ons cannot be removed. |
| `list_engines` | `language` (`en`, `tr`) | Every engine with its state on this computer ([engines.md](engines.md)): `description`, `features`, `author`, `project` (the mod loader: name, website, licence), `loaderVersion`, `java`, `logo`, `builtin`, `active`, `downloaded`, `size` (bytes `remove_engine` frees), `sharedSize` and `sharedWith` (files something else needs too), `userGradleHome`. |
| `activate_engine` | `id`, `download?` (default true) | Turns an engine on and downloads what its builds and test runs need; `download: false` leaves that to the first build. |
| `deactivate_engine` | `id` | Turns an engine off; its files and the projects that target it stay. The last active engine is kept. |
| `remove_engine` | `id` | Turns an engine off and deletes what MCEdge downloaded only for it: `removed`, `freed` (bytes), `kept`. Refused while its files are in use. |

## Element types and elements (Mod elements)

| Tool | Arguments | What it does |
| --- | --- | --- |
| `list_element_types` | - | Id, name, folder and description of the 41 element types. |
| `element_type_schema` | `type`, `compact`, `page`, `group`, `fields`, `jsonSchema` | The type's pages, groups and fields (key, type, label, help, default, options, limits, showIf) and the JSON schema of its elements. The full form of `block` is about 198 KB (`plant`, `living_entity` 83 KB): `compact` returns key, type, required, default, option values, limits and showIf as text (block 25 KB), `page` (id or title), `group` (title text) and `fields` (keys) narrow it to that part (a filtered result leaves out the JSON schema unless `jsonSchema` is true). With only `type` the full form is returned. Field formats: [ELEMENT-TYPES.md](ELEMENT-TYPES.md). |
| `list_elements` | `type?`, `query?`, `folder?`, `withProblems?`, `notGeneratedOn?`, `limit?`, `offset?` | Type, id, display name and folder of the elements, paged: `{ total, offset, limit, next, elements }`. The default page is 100 elements (about 11 KB), at most 500. `query` matches the id or display name, `folder` is a folder and everything below it (`""`: elements in no folder). `withProblems` keeps elements with validation problems (with their `problems` count), `notGeneratedOn` (an engine id) those whose type that engine does not generate, as the element list's filters. |
| `read_element` | `type`, `id` | The stored values. |
| `create_element` | `type`, `id`, `values?` | Type defaults plus `values`; ids are lower_snake_case and unique (recipes have their own namespace). Returns the element and its validation problems; it is saved either way, as the editor saves drafts. |
| `update_element` | `type`, `id`, `values` | The given top-level keys replace their values; returns the element and its problems. `title` names an element of a type without a name field (procedure, GUI, overlay, ...; for a GUI and a projectile also in game); `clone_elements` copies it as it is. |
| `delete_element` | `type`, `id`, `dryRun?`, `cascade?`, `engine?` | Deletes the element file and its folder entry. The answer (and `dryRun`, which deletes nothing) lists what only this element used, the way the app's delete dialog does: procedures nobody else calls and GUIs nobody else opens that it reaches, recipes that make it, textures and models no other element names, translation keys no other element uses (what the generator of `engine` writes for it counts), each with its folder. What another element, tag or datapack file still uses is never listed. `cascade` deletes some of it too: `"all"` or `{elements: ["procedure/give_reward"], textures: [...], models: [...], langKeys: [...]}`; a name that is not in the list is refused and nothing is deleted. The folder entries of everything deleted (`folders.json`, `texture-folders.json` incl. `resources.models`) go with it. |
| `find_references` | `type`, `id`, `limit?` | Where the element is used and what it uses: elements, tags and datapack files naming it, by form (procedure field, element field, item/block field, procedure block, block id field, `java_code` class name or quoted id, any `"modid:id"` text, tag entry, datapack file) with the place inside each. Also its folder and, for procedures, its global trigger. The app's *Usages* button shows the same. |
| `unused_elements` | `types?`, `transitive?`, `limit?`, `offset?` | Elements nothing uses: no element, tag or datapack file names them and no global trigger runs them. Default types are `procedure` and `gui` (they do nothing until something points at them); other types are only listed when asked for. `transitive` also lists elements used only by unused ones. Per-type totals come with it. Nothing is deleted. The app's *Unused* button filters the element list the same way. |
| `find_broken_references` *MCEdge* | `kind?`, `limit?`, `offset?` | References that point at something the project does not have, each with `source` (element, tag or file), `field` (the field or procedure block place, e.g. `program.stacks[0].blocks[2].fields.gui`), `kind`, the missing `value`, the check `code` and `severity`: procedures, GUIs, items, blocks, entities, effects, particles and fluids (bare or `modid:id`, in fields, recipe slots, GUI widgets, creative tab orders and procedure blocks), texture files, sound events, model files, structure templates, tag entries, fonts, game rules and translation keys a procedure uses (key of the mod that no language file or element provides). `kind` narrows it; per-kind totals come with it. Fields the form hides are not checked; registries a data pack may fill (biomes, dimensions, enchantments...) are checked only for bare ids; raw `datapack/` files are not read. The same entries are in `validate_project` and the Problems panel. |
| `rename_element` | `type`, `id`, `newId`, `dryRun?` | Renames an element and updates everything that names it: fields and procedure blocks, `java_code` class names (`<Id>Procedure`, `<Id>Block`, ...) and quoted `"modid:id"`, tags, datapack files, translation keys, `folders.json`, and texture files named after the element when nothing else uses them. Everything is computed and checked first (no reference may be lost, no derived-id collision) and a failed write puts the files back. `dryRun` reports the changes only; plain words in `java_code` are reported as notes, not changed. The app's *Rename* does the same. |
| `validate_element` | `type`, `id`, `include_ignored?` | Validation problems of one element with their `severity`; ignored ones are left out unless `include_ignored` (see `validate_project`). |
| `quick_search` | `query`, `kinds?`, `limit?` | One search over the whole project, like the app's Ctrl+K: elements (display name or id), textures, sounds, models, structures, lang keys (with their English text), variables and tags, best match first. Each hit has `kind`, `target` (`item/ruby`, a project path, a lang key, a variable name, `item:mymod:gems` for a tag), `label` and `detail`. |
| `list_registry_entries` | `kind` (`item`, `block`, `entity`), `query?`, `minecraft?`, `language?`, `limit?` | What the app's item/block/entity picker offers: this mod's elements (bare id and name), vanilla ids with their in-game names (the full list of that Minecraft version, read from a client jar an engine's Gradle downloaded; a short bundled list before any engine ran) and tags. Write any of these, or another namespaced id, into item/block/entity fields and recipe slots. |

All element tools are *MCEdge* only.

## Whole jobs (KUYRUK 145)

Tools that do a whole job in one call, so an agent does not loop over the element tools. Writes are atomic: every op is
checked against the project as the earlier ops leave it, then the resulting project is validated; nothing is written
when an op cannot run, or when the result has problems the project did not have (`allowProblems` writes anyway).
`dryRun` only reports. The answer lists `errors` by op index, `newProblems`, `fixedProblems` and the changes.
`tools/mcp-test/agent-tools.ts` tests them.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `project_summary` *MCEdge* | `engines?` | Element counts per type, problems (total, per element, the first ones), per engine what it leaves out of this project (skipped elements, fields set away from their default that it does not generate, procedure blocks and triggers it does not generate; counts plus examples) and the biggest procedures. Nothing is generated on disk. |
| `find_elements` *MCEdge* | `type?`, `where`, `select?`, `limit?`, `offset?` | Elements whose fields pass every condition `{ field, op, value? }`; `op` is `equals`, `not_equals`, `contains` (case-insensitive substring or list entry), `empty`, `not_empty` or `matches` (case-insensitive regex). `field` is a dot path; lists on the way are entered row by row (`drops.item`). Returns the values of the condition and `select` fields (long values by size only). |
| `batch_elements` *MCEdge* | `ops`, `dryRun?`, `allowProblems?` | Up to 500 ops `{ op: "create", type, id, values?, folder? }`, `{ op: "update", type, id, values }`, `{ op: "delete", type, id }` as one change. |
| `clone_elements` *MCEdge* | `elements` (`type`, `id`, `newId`, `values?`), `replace?`, `dryRun?`, `allowProblems?` | Copies a set of elements; a reference from one copy to another element of the set points at that copy (the rename scanner finds them), references outside the set stay. `replace` swaps text in every string of the copies (`Ruby` -> `Sapphire`). Copies go into their source's folder and share its textures. |
| `save_template` *MCEdge* | `name`, `description?`, `params`, `elements` | Saves elements to `templates/<name>.json`; each parameter's value becomes a placeholder in ids and strings, in four spellings (`name`=`ruby_gem`: `{{name}}` ruby_gem, `{{Name}}` RubyGem, `{{Name Words}}` Ruby Gem, `{{NAME}}` RUBY_GEM). |
| `list_templates` *MCEdge* | - | Templates with their parameters (and the example value each replaced) and elements. |
| `create_from_template` *MCEdge* | `name`, `params`, `folder?`, `dryRun?`, `allowProblems?` | Creates a template's elements with the parameters filled in; references between them follow the ids. |
| `list_starters` *MCEdge* | - | The template gallery (Q252, [STARTERS.md](STARTERS.md)): the starters that built and passed a dedicated-server smoke test on every target engine. Each has `id`, `name`, `description`, `params` (with the example value), `elements` and `verifiedOn` (engines). |
| `create_from_starter` *MCEdge* | `id`, `params`, `folder?`, `dryRun?`, `allowProblems?` | Adds a starter and its textures to the project as one atomic change checked like `batch_elements`. `params` gives each parameter of the starter (lowercase letters, digits, `_`), e.g. `{ "name": "ruby" }` makes `ruby_sword`. A texture file that already exists is never replaced; the call is refused. |

## Locked generated code (KUYRUK 131)

Locking an element keeps the files the generator makes for it alone (its classes, models, loot table...; a file
another element also needs, such as a registry class or the lang file, is never locked) in
`locked-code/<type>/<id>/<engine>/`, versioned with the project. Edit them there; every generation writes them instead
of fresh ones while the element exists and the engine generates it, and the source map marks them `locked`. A
locked element cannot be renamed. The app locks and unlocks from the element menu, shows a lock on the tile and has
Build & run > Regenerate code. `tools/mcp-test/locked-code.ts` (with `--build`: all 5 engines build with a hand-edited
locked class) and `tools/ui-test/locked-code.ts` test it.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `lock_element_code` *MCEdge* | `type`, `id` | Locks: for every engine, the files the element owns (generated with it, absent without it) are written once into `locked-code/`. Returns them per engine. |
| `unlock_element_code` *MCEdge* | `type`, `id`, `force?` | Unlocks. When a locked file differs from what the generator makes now, it stays locked and returns per file the lines only the locked file has (`lost`) and the lines fresh code brings (`added`); `force` unlocks anyway. |
| `list_locked_code` *MCEdge* | `changes?` | Locked elements with their files per engine and whether the element still exists; `changes` adds how each file differs (`edited`, `gone`). |
| `regenerate_code` *MCEdge* | `engines?` | Build & run > Regenerate code: generates `out/<engine>` without building; returns skipped elements, warnings (a code edit conflict is one), the number of locked files written and `codeEdits` (`applied`, `conflicts`) when the project has code edits. |

### Code edits (Q411)

A full lock keeps whole files and stops them following the generator. To change a few lines or add members, give the
element **code edits** instead: `code-edits/<type>/<id>.json` holds `{ "edits": [...] }`, re-applied to the freshly
generated files on every generation (build, run, export, Regenerate code, `mcedge build`). Each edit names a generated
`file` (relative to `out/<engine>`), optionally the `engines` it applies on (every engine that makes the file when
omitted), and is one of:

- **replace**: `find` is generated text that must occur exactly `count` times (default 1); every occurrence becomes
  `replace` (`""` removes it). The find text is the anchor; the rest of the file keeps following the generator.
- **append**: `append` is code put before the file's last closing brace: new methods and fields at the end of the class
  (the hook point every generated class has; it never moves when the generator changes the class body).

Every edit is matched against the fresh file. When an anchor is no longer generated (`notFound`), occurs a different
number of times (`count`), overlaps another edit (`overlap`), the file has no closing brace (`noClassEnd`) or an engine
named in `engines` no longer makes the file (`missing`), that edit is a **conflict** and none of the element's edits to
that file are applied (the others report `withheld`): the file stays exactly as generated and generation warns
(`code edit <n> of <type>/<id> in <file> not applied: ...`). For a vanished anchor, `near` gives the generated lines most
like it, as a diff (`lost`: the anchor, `added`: what is generated there now, with line numbers). Files that come from
`locked-code/` report `locked` and are not edited. The source map marks an edited file `edited`. An element with code
edits cannot be renamed. In the app: element menu > *Edit generated code...* edits a generated file as text and saves
the changed lines as edits (anchored with as many context lines as make them unique; lines added before the class's
closing brace become an append); the dialog lists the engine's edits with their status, the conflict diff and Remove,
and the tile shows an edit mark. `tools/codegen-test/q411-code-edits-check.ts` (the episode-3 vehicle edits of
`kilitle.py`, conflicts, every element type on 5 engines), `tools/mcp-test/code-edits.ts` and
`tools/ui-test/code-edits.ts` test it.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `set_code_edits` *MCEdge* | `type`, `id`, `edits` (`{ file, engines?, find?, replace?, count?, append?, note? }[]`), `check?` | Replaces the element's code edits (an empty list removes them). A malformed edit (no file, a path leaving `out/<engine>`, both or neither of find/append, find without replace, an unknown engine) is refused and nothing is written. With `check` (default) it generates the engines involved and returns `results` per edit and engine (`applied`, `conflict` + `reason`, `locked`, `absent`) and `conflicts` as text; a conflict makes the call an error, but the edits are saved. |
| `list_code_edits` *MCEdge* | `type?`, `id?`, `status?`, `engines?` | Elements with code edits, whether each still exists, and their edits; `status` adds `results` from fresh generation (nothing written), with `near` for vanished anchors. |

## Procedures and mob AI

| Tool | Arguments | What it does |
| --- | --- | --- |
| `procedure_blocks` | `category?`, `query?` | Blocks with their inputs, fields, sides and per-engine generation. |
| `procedure_triggers` | - | Global triggers and the dependencies they provide. |
| `read_procedure` | `id`, `engine?`, `java?` | Settings, block program (IR JSON), needed dependencies, trigger dependencies, engine warnings, generated Java. |
| `write_procedure` | `id`, `program`, `title?`, `globalTrigger?`, `returnType?` | Creates or replaces a procedure from IR JSON (`{ format: 1, variables, stacks: [{ x, y, blocks }] }`); returns its warnings. `java_code` blocks take `gen` (Minecraft version) and an optional `loader` (`any` default, `neoforge`, `forge`, `fabric`): the block is emitted only where both match, otherwise it is skipped with a "not generated" warning. A procedure whose `java_code` blocks have no block for the Minecraft version (`gen`) of an engine the project builds is reported by `validate_element` / `validate_project` as `javaCodeGen` (warning, adjustable like `javaCodeLoader`; `validate_element` of a procedure now also lists its `javaCodeLoader` problems), and in a `run_scenario` probe build such a procedure throws, so a step calling it fails (`ok: false`, listed in `failures`). Use `loader` for Java that imports one loader's classes. `returnType: "vector"` makes a procedure return a vector (blocks `vector_create`, `vector_component`, `return_vector`): a particle's `rotationProvider` calls it for the rotation in degrees around x, y and z. The dependencies a `java_code` block lists in `deps` are parameters by name, also inside a `run_on_server` or `run_on_client` body (they travel in the packet). A procedure that runs on the server and has server-only blocks (a tick procedure of an entity, which the game also runs on the client world) returns at once on a client world. Farming blocks for vehicles: `entity_harvest_crops` (fields `replant`, `collect` = `rider` / `inventory` / `ground`, `tag` default `minecraft:crops`, `property` default `age`; inputs `entity`, `forward`, `width`, `depth`) breaks every ripe crop (the property at its highest value) in a rectangle in front of the entity, turned by its yaw; `entity_plant_seeds` (fields `from` = `rider` / `inventory`, `item`, empty = any crop seed; same area inputs, a negative `forward` is behind the entity) sows seeds on free farmland. The area is at the height of the entity's feet; `forward` is the distance of the first row, `depth` rows go on from there, `width` cells are centred on the entity. |
| `write_ai_goals` | `entity`, `program` | A living entity's AI goals from IR JSON (goal blocks of category "ai"). |
| `inspect_model` | `name` | What the 3D model preview draws for a project block model (`models/<name>.json`): the project parent chain, cube and rotated cube counts, bounds in 0-16 units, every texture variable and face texture with the project PNG it resolves to (or why it shows as missing), and the display contexts it defines. |
| `entity_models` | - | Project entity models with their parts, texture size and animations. |

Damage blocks (`procedure_blocks` `category: "damage"`): `damage_deal_as` (inputs `entity`, `amount`, `attacker`, optional `direct`; field `type`, a damage type id, also of a `damage_type` element) deals damage that counts as the attacker's, `damage_end_cooldown` (`entity`) lets the next hit count within the half second after one (Q513). `damage_set_amount` (`amount`) changes the hit a procedure runs for: global triggers `entity_attacked` (before armor on every engine) and `entity_pre_hurt` (before armor on Forge and Fabric, after it on NeoForge), and a living entity's `whenMobIsHurt`; `read_procedure` and `write_procedure` warn (`no_damage`) when another runner makes it do nothing (Q514). Attribute blocks (`category: "entity"`, Q515): `entity_attribute` (fields `which` = `value` / `base`, `attribute`), `entity_attribute_set_base` (`value`), `entity_attribute_modify` (inputs `name`, `amount`; field `op` = `add` / `multiply_base` / `multiply_total`; the same name replaces) and `entity_attribute_unmodify` (`name`). `attribute` takes the names of the newest version (`minecraft:max_health`) or an `attribute` element; the generator maps them for 1.16.5 and 1.21.1 and reports one the engine does not have.

Bubbles (Q216) are ordinary elements of type `bubble`: `create_element` / `update_element` / `read_element` with the
fields of `element_type_schema` `bubble` (see docs/ELEMENT-TYPES.md); `procedure_blocks` `category: "bubbles"` lists
`bubble_show` (field `bubble`, registry `bubble_element`) and the other bubble blocks; `find_references` lists the
procedures showing a bubble. Show / hide timing (Q228) is the general element fields `appear`, `disappear` (lists of
`fade`, `scale`, `slide_up`, `slide_down`), `appearTicks`, `disappearTicks`, `appearEasing`, `disappearEasing` (`linear`,
`ease_out`, `ease_in_out`, `back`) and, for bubbles, `duration` (the active time): `update_element` sets them like any
field, and `element_type_schema` lists them (`bubble`, `radial_menu` with the opening transition only). The old
`animation` / `animationTicks` fields are gone; saved values load as the new ones. Check: `node tools/codegen-test/bubble-mcp-check.ts`.

Holograms (Q288) are ordinary elements of type `hologram`: `create_element` / `update_element` / `read_element` with the
fields of `element_type_schema` `hologram`: `lines` (rows `kind` `text` / `icon` / `item`, `text`, `icon` project PNG,
`item` id, `size` pixels), `textColor`, `textShadow`, `textBackground`, `scale`, `facing` (`billboard`, `vertical`,
`fixed` with `rotation`), `offset`, `viewDistance` and the Q228 timing fields with `duration` (the active time).
`procedure_blocks` `category: "holograms"` lists `hologram_place`, `hologram_attach` (field `hologram`, registry
`hologram_element`), `hologram_set_line` and `hologram_remove`; `find_references` lists the procedures placing a
hologram. Check: `node tools/codegen-test/hologram-mcp-check.ts`.

Toasts (Q289) are ordinary elements of type `toast`: `create_element` / `update_element` / `read_element` with the fields
of `element_type_schema` `toast`: `title`, `text`, `icon`, `iconSize`, `titleColor`, `textColor`, `backgroundColor`,
`backgroundOpacity`, `borderColor`, `width`, `corner`, `margin`, the Q228 timing fields with `duration` (the active time)
and `sound`. `procedure_blocks` `category: "toasts"` lists `toast_show` and `toast_show_all` (field `toast`, registry
`toast_element`; `title` and `text` fill the designed `{title}` / `{text}`); `find_references` lists the procedures
showing a toast. Check: `node tools/codegen-test/toast-mcp-check.ts`.

World map (Q518): one element of type `world_map` per project (a second is the error `worldMapTwice`), with the fields of
`element_type_schema` `world_map`: `minimap`, `anchor`, `offsetX`, `offsetY`, `size`, `zoom` (blocks a pixel), `frameColor`,
`showCoordinates`, `openKey`, `toggleKey` (`NONE` for no key), `displayCondition` (a client-side logic procedure),
`revealRadius` (chunks), `playerWaypoints`, `deathPoint`. `procedure_blocks` `category: "map"` lists `waypoint_set`,
`waypoint_set_all`, `waypoint_remove`, `waypoint_remove_all`, `waypoint_show`, `waypoint_exists` and `map_open` (server side;
`waypoint` is the id, `color` a `#rrggbb` text, field `icon` one of dot, flag, star, skull, chest, exclamation). The global trigger
`map_waypoint_clicked` gives `entity`, `waypoint` (`dep_text`), `x`, `y`, `z`. Checks: `node tools/codegen-test/world-map-mcp-check.ts`,
`node tools/codegen-test/q518-world-map-check.ts [--run engine...]`.

Inventory automation (Q436): `procedure_blocks` `category: "blocks"` lists `block_insert_item` (x, y, z, `side`, `itemstack`; gives back the remainder, an empty stack when all fit) and `block_extract_item` (x, y, z, `side`, `slot` -1 for any, `filter` empty, an item id or `#tag`, `count`; gives the stack taken). They go through the engine's item capability (NeoForge item handler / 26.3 `Capabilities.Item`, Forge 1.16.5 `ITEM_HANDLER_CAPABILITY`, Fabric `ItemStorage.SIDED`), so the `side` face rules of an MCEdge block's `inventoryInSlotIDs` / `inventoryOutSlotIDs` hold and vanilla chests, hoppers and other mods' inventories answer. Server side only. Check: `node tools/codegen-test/q436-item-transfer-check.ts [--run engine...]`.

Comparator output from stored energy (Q439): the block field `energyComparatorPower` (on a block with `hasEnergyStorage`) makes comparators read the stored energy: 0 when empty, 15 when full, otherwise 1 + floor(fill * 14) like a container. It works with or without items; a block that has both items (`inventoryComparatorPower`) and this field gives the energy signal, the item fill level is then not used. The signal is sent to neighbouring comparators whenever the stored energy changes, with no tick procedure. `procedure_blocks` `category: "blocks"` also lists `block_analog_output` (x, y, z; gives the 0-15 signal a comparator would read from that block, a container's fill level too; on 26.x the block is asked for its north side). Check: `node tools/codegen-test/q439-comparator-glow-check.ts [--run engine...]`.

Glow per block state (Q440): a `states` row of a block has `emissive` (`inherit` default, `on`, `off`). The block's `emissiveRendering` is then a per-state test: the first row matching the state decides (`on`: drawn at full brightness, `off`: not, `inherit`: the block's own `emissiveRendering`), so a machine glows only while its `lit` property is true. Rows also give the state its own model and textures as before. The check asks the game's own emissive test for each state on a headless server; that a client draws it at full brightness is not verified.

Java model block animations (Q478): each row of a block's `animations` (block `renderType` 4) has `trigger`: `condition` (default) starts the row when its `condition` procedure turns true and stops it when it turns false, timed from that start, so an animation that does not loop plays once (Blockbench `hold` keeps its last pose); a row with no condition always plays on world time as before. `procedure` rows start only from the procedure block `block_play_animation` (`procedure_blocks` `category: "blocks"`; field `animation` is the row's animation name, inputs x, y, z; server side): a block event the server passes to the block entity and to every client watching the block (a client that comes near later does not see it start). A `states` row with `renderType` 4 on such a block draws the Java model with that row's `texture` while the row matches (for example an opened gift). Check: `node tools/codegen-test/q478-block-animation-check.ts [--run engine...]`.

Entity animations from procedures (Q517, `category: "entity"`), for living entities whose `mobModelName` is a project model: `entity_animation_play` (inputs `entity`, `animation` as in `list_animations` or `entity_models`, `speed`, `blend_in`, `blend_out` in seconds; field `mode` = `over`: the bones it moves leave the other animations, or `add`), `entity_animation_stop`, `entity_animation_playing` (`animation`, empty for any; both sides) and `entity_animation_at` (`second` of the animation's own time, `do`), which runs its blocks on the server at that moment: play, then `entity_animation_at` with the damage inside. The build warns about a written name no such entity's model has. A row of the entity's `animations` takes `blendTime` (seconds, 0 = at once) and `takesOver` (its bones leave the rows above); without them a row plays as before. Check: `node tools/codegen-test/q517-entity-animation-check.ts [--run engine...]`.

Head bone (Q479): a living entity with a project model (`mobModelName` naming models/<name>.java or .bbmodel) takes `headBone`, a part name from `entity_models`; that part turns with the mob's look (yaw and pitch relative to the body) on top of its `animations`. Built-in models turn their own head; a `headBone` on one, or a name the model lacks, is a build warning. Check: `node tools/codegen-test/q479-head-bone-check.ts [--run engine...]`.

Particle blocks (Q480): `particle_server`, `particle_spawn` and `particle_burst` take the inputs `color` (`#RRGGBB`), `size` and `option` (block or item id for block and item particles, end colour for `minecraft:dust_color_transition`) for the particle types that need them (`dust`, `entity_effect`, `block`, `item`, ...; on 26.3 also `effect`, `instant_effect`, `dragon_breath`, `flash`), and the field `far`: visible beyond 32 blocks (the server then reaches players within 512). On 1.16.5 `entity_effect` takes no colour and there is no dust transition. Check: `node tools/codegen-test/q480-particles-check.ts [--run engine...]`.

`particle_pattern` (Q482) draws with one particle per dot: inputs `content`, `x`, `y`, `z` (the centre), `yaw` (where it faces, 0 south, 90 west), `scale` (blocks between dots), `color`, `size`, `option`; fields `particle` (default `minecraft:dust`), `mode` (`text`: capitals, digits, punctuation, `♥`, `★` and Turkish capitals, `|` starts a line; `bitmap`: rows split by `/`, every character except space, `.`, `0`, `_` is a dot) and `far` (default true). Dust fades in about a second, so repeat the block with `wait` to keep the drawing up. Check: `node tools/codegen-test/q482-particle-pattern-check.ts [--run engine...]`.

Multiblock structures (Q441): `update_element` a plain block (no `blockBase`) with `structureController: true` and `structurePattern` `{ "layers": [["ccc","cCc","ccc"], ...], "legend": [{ "key": "c", "block": "<mod>:casing" }, { "key": "C", "block": "controller" }, { "key": "g", "block": "#minecraft:logs" }] }`: layers bottom to top, rows north to south, characters west to east; a legend `block` is a block id, a `#tag`, `controller` (exactly one cell) or `any`, and a space is any block. `element_type_schema` gives the JSON schema; `validate_element` reports `patternShape`, `patternLegendKey`, `patternKey`, `patternController` and `patternEmpty`. The structure forms in any of the four horizontal turns; the controller and the mod blocks the legend names get the `formed` block-state property (use it in a `states` row for the formed look), and those members forward right-clicks (GUI), items, fluids and energy to the controller. `procedure_blocks` `category: "blocks"` lists `structure_formed` (x, y, z of a controller or a member; logic) and `structure_members` (x, y, z; number of member cells, 0 unformed). Check: `node tools/codegen-test/q441-multiblock-check.ts [--run engine...]`; `run_scenario` reads the state with `read` `what: "block"`.

Seatable blocks (Q225) are block fields: `update_element` a block with `seatable: true` and `seats` (rows `x`, `y`, `z` in
block pixels for the block facing north, `yaw` from its front, `pose` `sit` or `lie`), `seatHeightMode` (`auto` from the boxes, `manual` uses
`y`), `seatEmptyHand`, `seatDismount` (`top`, `front`, `back`); `element_type_schema` `block` lists them on the `extra`
page, group Seat (see docs/ELEMENT-TYPES.md). `procedure_blocks` `category: "entity"` lists `entity_sit_on_block`,
`entity_is_sitting` and `entity_stand_up`. Multi-blocks (Q226): `multiBlock: true` on a plain block lets its
`boundingBoxes` reach past 0..16; every covered cell becomes a part of the block (`element_type_schema` `block`,
`extra` page, group Spans several blocks). Check: `node tools/codegen-test/seat-mcp-check.ts`.
Block scale (Q297) is block fields too: `update_element` a block with `scaleX`, `scaleY`, `scaleZ` (0.0625 to 8, default 1;
`scaleLinked` is the editor's lock) scales its project model, bounding boxes, seats and multi-block cells together
(see docs/ELEMENT-TYPES.md).
Items and tools that store energy (Q434) are fields too: `update_element` an `item` or `tool` with `hasEnergyStorage: true`,
`energyCapacity`, `energyMaxReceive`, `energyMaxExtract`, `energyShowBar` (charge bar and tooltip line) and `energyBarColor`;
a block with `hasEnergyStorage` and `hasInventory` charges the item in a slot with `energyChargeSlot` and `energyChargeRate`
(`element_type_schema` `item`, `tool`, `block`; see docs/ELEMENT-TYPES.md). `procedure_blocks` `category: "items"` lists
`item_energy`, `item_energy_receive` and `item_energy_extract`. Check: `node tools/codegen-test/q434-item-energy-check.ts`.

Paths (Q472: belts, gutters, rails) are block fields: `update_element` a plain `block` with `connectedPattern: "Path"`. It
flows the way the player looks (`facing`), curves and goes one block up or down by itself (`shape`);
`connectedLeftCurveModel`, `connectedRightCurveModel`, `connectedUpModel`, `connectedDownModel` and `connectedPaths` are optional (docs/ELEMENT-TYPES.md). In a scenario, `setblock` with
`[facing=east]` and `read` `block` to see the shape. Check: `node tools/codegen-test/q472-path-check.ts [--run <engine>...]`.

Conveyor belts (Q472): `set_project_addon` `item_transport`, then `transportItems: true` on a `Path` block, with
`transportSpeed`, `transportCapacity`, `transportStackSize` and `transportItemScale` (how large the items are drawn) (`element_type_schema` `block` lists them once the add-on is on).
Belts feed the next belt and the inventory in front; what does not fit waits. `transportOutputs` `All` or `Sides` splits,
`transportFilter` (a logic procedure with `itemstack` and `direction`) sorts, `transportEnd` `Drop` lets stacks fall off, and
`transportRedstone` `Stop` or `Run` switches it (`transportStoppedTexture`: its look while stopped). `transportPickup` and `transportEntities` (both on by default) take in dropped
items and carry creatures. Procedure blocks for stations, counters and switches (`procedure_blocks` lists them with the add-on):
`transport_count`, `transport_stack`, `transport_put`, `transport_take`, `transport_set_running`, `transport_running`.
In a scenario, `data get block <pos> transport[0]` is the first stack's progress in millionths times four, plus its side.
Checks: `node tools/codegen-test/q472-transport-check.ts [--run <engine>...]`, `node tools/codegen-test/q472-belt-sync-check.ts`.

Vehicles (Q369, Q406) are living entity fields: `update_element` a `living_entity` with `ridable: true`, `vehicle: true`
and `seats` (rows `x`, `y`, `z` in blocks from the feet, `exit` `auto`, `left`, `right`, `front` or `back`), the hull as
`modelLength` (boxes of the hitbox's size along that length) or `hullBoxes` (rows `x`, `y` bottom, `z`, `width`,
`height`), `showVehicleHealth`, `breaksIntoItem` (with `hasSpawnEgg`), `hideRidersInFirstPerson`; `element_type_schema`
`living_entity` lists them with the other vehicle fields (see docs/ELEMENT-TYPES.md). No `java_code` is needed for
the hull, seat slots, boarding or the exit sides. `procedure_blocks` `category: "entity"` lists `entity_seat_of`,
`entity_vehicle_driver`, `entity_switch_seat` and `entity_board_seat` (seat numbers from 1, the driver's seat). In a
scenario, `useEntity` with `at` clicks a point of the vehicle (it boards the seat nearest it). Check:
`node tools/codegen-test/q406-vehicle-hull-check.ts [--run <engine>...]`.

Going to another dimension (Q520) needs no `java_code`: `entity_to_dimension` moves `entity` to `x`, `y`, `z` in `dimension` (a
text: put `dimension_id` in for a picker, or any text block; `yourmod:moon`, a bare `moon` is your own, empty is the same
dimension), field `who` `riders` (they arrive seated), `alone` or `all` (its vehicle and everyone on it). It may run from the
entity's own tick. An entity that is not a player is made anew there: put a `local_entity_get` or `dep_entity` in and the
blocks after it hold the new one; `entity_current` answers the present form of any other kept entity. Check:
`node tools/codegen-test/q520-dimension-move-check.ts [--run <engine>...]`.

Lifting a ridden mob whose AI is off (`hasAI: false`, a cutscene rocket; Q523): in its `onMobTickUpdate` use `entity_teleport`
to its own place plus the step; riders go along in their seats. `entity_set_velocity` does nothing on such a mob. While it
flies, `entity_lock_riders` with `value` true keeps riders on when they sneak (`entity_dismount` still lets them off; a rider
of the mob is reached through `entity_vehicle`). Check: `node tools/codegen-test/q523-ridden-lift-check.ts [--run <engine>...]`.

Camera effects (Q521): `procedure_blocks` `category: "camera"` lists `camera_shake` (`strength` in degrees, `seconds`, `fade`: the
last seconds in which it calms down), `screen_flash` (`color` `#rrggbb`, `opacity` in percent, `seconds`) and `screen_fade`
(`color`, `in`, `hold`, `out` in seconds) for one player, and each with `_near` for everyone within `radius` of `x`, `y`, `z`
(`camera_shake_near` has the field `weaker`: weaker with distance). They run on the server. A shake follows the player's
Distortion Effects and Damage Tilt settings, a flash Hide Lightning Flashes. A scenario can call them but not see them. Check:
`node tools/codegen-test/q521-camera-effects-check.ts [--run <engine>...]`.

Terrain shapes (Q522) are a `feature` element with `shape` `crater`, `spike`, `blob` or `scatter` (empty: the imported
`featurexml`). `shapeRadius` `{min,max}` (craters to 64, the others to 16), `craterDepth`, `craterRim`, `shapeHeight`, `spikeTip`
(`pointed`, `flat`), `blobFlat`, `blobSink`, `scatterPieces`, `shapeBlock`, `rimBlock`, `floorBlock`; how often: one chunk in
`shapeChunks`, `shapeCount` each; where: `shapeWhere` (`surface`, `sea_floor`, `underground`), `shapeY`, `shapeGround`,
`restrictionBiomes`. On 1.21.1 and later `/place feature yourmod:id x y z` puts one at a place at once: the quickest look. A
`dimension` with `worldGenType` `Normal world gen` and `terrainShape` `hills` has its ground at `terrainHeight`, `terrainHills`
blocks up and down (0: flat), `terrainHillWidth` from hill to hill. Both act on chunks that generate after the change. Check:
`node tools/codegen-test/q522-terrain-shapes-check.ts [--run <engine>...]`.

Driving (Q409) is fields too: `vehicleMovement` (`land`, `boat`, `plane`, `hover` with `climbSpeed`: jump rises, sneak sinks, Q484; an old `flight: true` loads as `plane`),
`steering` (`look` or `keys`), `turnRate` (degrees a tick at full speed), `acceleration` and `braking` (seconds),
`reverseSpeed` (% of top speed), `waterSpeed` (a boat's blocks a second), `maxWaterDepth` (deeper water floods the
engine), `flightSpeed` and `stallSpeed` (plane), `bankAngle` (lean into turns, degrees). `element_type_schema` marks
`movementSpeed`, `waterSpeed` and `flightSpeed` with `kmh` (the editor shows km/h). In a scenario, `player` with
`rider: true` makes a player that can ride on Fabric too (the Fabric API fake player refuses to), and `input` holds the
driver's keys. Check: `node tools/codegen-test/q409-vehicle-drive-check.ts [--run <engine>...]`.

Fuel and HUD (Q410) are fields and blocks too: `fuelTank` (seconds; a right click loads fuel also with a bound GUI, a
full tank refuses), `cameraDistance` (riders' third-person camera, blocks), `engineSound` (a sound id looped while
driven, pitched by speed); a plane's default `trackingRange` 64 becomes 160. `procedure_blocks` `category: "entity"`
lists `entity_vehicle_fuel` (`unit` percent/seconds/ticks), `entity_vehicle_fuel_step`, `entity_vehicle_has_fuel`,
`entity_speed_kmh` and `entity_is_driver` (both sides: use them in overlay text and condition procedures with the
player as entity). Check: `node tools/codegen-test/q410-vehicle-hud-check.ts [--run <engine>...]`.

Towing (Q412) is fields and blocks too: `canTow` with `towHitchX/Y/Z` and `towableEntities` (types or #tags; empty: any
towable vehicle), `canBeTowed` with `trailerHitchX/Y/Z`, `hitchItem` (a click on the trailer hitches it to the nearest
free hitch in reach, again lets go) and `hitchReach`; a hitch Z of 0 is just past the hull's end. `procedure_blocks`
`category: "entity"` lists `entity_hitch_trailer` (entity = trailer, tower), `entity_unhitch`, `entity_trailer_of` and
`entity_tower_of`. Check: `node tools/codegen-test/q412-vehicle-tow-check.ts [--run <engine>...]`.

Dropped items and block drops (Q435, Q437) are procedure blocks, the same on every engine, for conveyors, vacuums, miners
and quarries: `procedure_blocks` `category: "entity"` lists `entity_is_item`, `entity_item_stack` (a copy of the stack a
dropped item holds; empty for any other entity) and `entity_discard` (removes the entity at once, no death, no drops;
players are never removed, server only), `category: "blocks"` lists `block_drops` (x, y, z and a tool stack, an empty
tool is bare hands: a list of the stacks the block would drop now, tool enchantments such as Silk Touch included; read
the list with `list_get_itemstack`) and `block_break_to_inventory` (x, y, z of the block, tx, ty, tz of the target block
and the `side` of the target the stacks enter through: it breaks the block, air and bedrock stay, inserts the drops
through the engine's item capability so the face rules of that side and any mod's inventory apply, and drops what does not
fit where the block stood). Check: `node tools/codegen-test/q435-item-entity-drops-check.ts [--run <engine>...]`.

Writing a remainder back onto a dropped item (Q443): `category: "entity"` also lists `entity_item_set_stack` (entity, item
stack: writes the stack onto the same item entity, so a conveyor whose next machine took only part of it leaves the rest
on that entity and loses nothing; an empty stack discards the entity) and `entity_item_set_count` (entity, count: keeps
the stack, changes its count up to the item's stack size; 0 discards the entity). Other entities are ignored, server
only. The same check covers it: a stack of 10 inserted with `block_insert_item` into a chest with room for 4 returns 6,
which `entity_item_set_stack` writes back onto the same entity.

Radial menus (Q227) are ordinary elements of type `radial_menu`: `create_element` / `update_element` / `read_element` with
the fields of `element_type_schema` `radial_menu` (tabs with slices, see docs/ELEMENT-TYPES.md). `procedure_blocks`
`category: "gui"` lists `radial_open`, `radial_close` and `radial_set_slice` (field `menu`, registry
`radial_menu_element`), `category: "bubbles"` `runtime_image_bubble`; `procedure_triggers` lists `radial_slice_chosen`;
`find_references` lists the procedures opening a menu. Runtime image folders are server files
(`config/<modid>/<folder>/`), not project files. Check: `node tools/codegen-test/radial-mcp-check.ts`.

## Variables and localization

| Tool | Arguments | What it does |
| --- | --- | --- |
| `get_variables` | - | Global variables: name, type, scope, initial value. |
| `import_texture` | `file` (absolute), `to`, `overwrite?` | Copies a PNG from this computer into the project as a texture, with its `.mcmeta` animation file when one sits beside it. Refuses to replace an existing texture unless `overwrite` is true. |
| `copy_texture` | `path`, `to`, `overwrite?` | Save as for textures: copies a project PNG (and its `.mcmeta`) to another name or folder, for example to edit a copy. Refuses to replace an existing texture unless `overwrite` is true. |
| `flip_texture` | `path`, `axis` (`horizontal`, `vertical`) | Mirrors a whole texture left-right or top-bottom, like the editor's Flip buttons. |
| `export_texture` | `path`, `target` | Copies a project texture, with its `.mcmeta`, to an absolute path outside the project. |
| `set_variables` | `variables` | Replaces the list; names are Java identifiers, unique. |

| `list_folders` (`path?`, `full?`), `edit_folder`, `move_to_folder` (`folder`, then `elements` or a selector `pattern`/`type`/`query`/`from`, `dryRun?`) | Folders of the element list (folders.json); they organise the project and change nothing in the mod. `list_folders` summarises by default (per folder: direct elements, elements below, subfolders, plus the count of unfiled elements); `full` gives every placement. `edit_folder create` makes missing parents and answers with what changed; `edit_folder color` sets a tile colour (`#rrggbb`) and `edit_folder icon` a tile icon drawn in it (chest, book, sword, hammer, gem, gear, box, tag, star, potion, leaf, heart; `""` is the folder icon; KUYRUK 178). `move_to_folder` selects by glob on the id, type, text and current folder, or takes an explicit list; the app moves a Ctrl/Shift multi-selection the same way |
| `get_localization` | `language?` | Lang key -> text for one language code (`en_us`) or all. |
| `set_translations` | `language`, `entries` | Sets keys of one language; `null` removes a key; a new code adds the language. New keys that are not lower case dot-separated parts or have no mod id part are saved and listed under `warnings`. |
| `list_translation_keys` | `filter?`, `query?`, `prefix?`, `limit?`, `offset?`, `engine?` | The Localization screen's list: typed keys plus every key elements create (names, and what the generator of `engine` writes: GUI titles and labels, tooltips, advancement texts...), with texts per language, the element, missing languages and placeholder mismatches. `filter`: `all`, `missing:<lang>`, `missingAny`, `sourceEmpty`, `placeholder`, `edited`, `elements`. |
| `list_languages` | `available?` | The project's languages with their name, texts and key count; `available` adds Minecraft's languages the project lacks. |
| `add_language` | `code`, `copyFrom?` | Adds a language, empty or starting with another language's texts (from `en_us` including element names). |
| `rename_language` | `from`, `to` | Moves a language to another code; the file is renamed. `en_us` stays. |
| `remove_language` | `code` | Removes a language and deletes its file. `en_us` stays. |
| `unused_translation_keys` | `languages?`, `remove?`, `engine?`, `limit?` | Translation keys with text in a language file that nothing uses, per language: no element creates them (its name, what the generator of `engine` writes, or `<mod id>.<element id>` in the key), no element, procedure or GUI names them as a string, and the engine does not need them by name (sound subtitles, key binding categories, overrides of vanilla texts with `minecraft` in the key). A key a program builds from pieces is not seen and is listed. Nothing changes unless `remove` is true, which deletes the listed keys from the language files (`languages` limits it). The app's Problems tab shows the same keys, one info entry per language, with a Remove button. |
| `export_translations` | `path`, `format`, `languages?`, `language?`, `filter?`, `query?` | Writes translations to an absolute path: `csv` (key + one column per language, UTF-8 with BOM, CRLF; en_us includes element names) or `json` (one language as a Minecraft lang file). Rows can be narrowed like `list_translation_keys`. |
| `import_translations` | `path`, `language?`, `apply?`, `addUnknown?` | Reads a CSV or lang JSON file and reports per language what is added, changed and unchanged, and keys the project lacks. Writes only with `apply`; unknown keys only with `addUnknown`; empty cells never clear a text. |

## Element tags

Tag lists in `tags.json`, generated as `data/<ns>/tags/<registry>/<path>.json` on every engine (1.16.5: item, block, entity_type,
fluid and function tags only; the others are skipped with a warning).

| Tool | Arguments | What it does |
| --- | --- | --- |
| `list_tags` | - | Every tag: type, id, entries. |
| `set_tag` | `type`, `id`, `entries` | Creates or replaces a tag. Types: item, block, entity_type, fluid, biome, function, damage_type, enchantment, game_event. A `<modid>:` id defines the mod's own tag, another namespace (`minecraft:logs`) adds entries to it. Entries: a mod element id, a vanilla id or `#ns:tag`. Returns the tag's problems. |
| `delete_tag` | `type`, `id` | Deletes a tag. |

## Textures (texture editor)

Colours are `#rrggbb`, `#rrggbbaa` or `transparent`; reads return `#rrggbbaa`.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `list_textures` | - | Project PNGs with their size. |
| `create_texture` | `path`, `width`, `height`, `fill?` | New PNG under `textures/`, transparent or filled; never overwrites. |
| `read_texture` | `path`, `x?`, `y?`, `width?`, `height?`, `frame?` | Pixels as rows of colours, top row first; `frame` reads one frame of an animated strip (Q271). |
| `texture_uv_maps` | `path` | Q391: the named UV regions of the models that draw a texture (the texture editor's reference layer): per user (entity, block, item) its model, texture size and regions `part`/`face` (head front, right_leg left, block north/up, ...) with x, y, width, height, mirror, rotation. The first map is the one the editor shows; no maps when no element draws the texture. |
| `write_texture_pixels` | `path`, `pixels?`, `rects?`, `rows?`, `frame?` | Single pixels, filled rectangles and whole rows, applied in that order; with `frame`, coordinates are inside that frame (also on `draw_texture_shapes`). |
| `resize_texture` | `path`, `width`, `height` | Nearest-neighbour scale (16 to 32 doubles every pixel). |
| `edit_texture_region` | `path`, `action` (`copy`, `move`, `clear`), `rect` {x, y, width, height}, `to?` {x, y}, `toPath?` | The texture editor's selection: copy a rectangle to another place (or into another texture), move it (the old place becomes transparent) or clear it. |
| `resize_texture_canvas` | `path`, `width`, `height`, `anchor` (default `center`) | Resize canvas without scaling: the picture keeps its pixels at the anchor, new space is transparent. |
| `trim_texture_canvas` | `path` | Q274: cuts the fully transparent margins around the drawing away (the editor's Trim to drawing); pixels are not scaled. An animated texture uses one square box for all frames so they stay square and aligned. Returns the new size, frame count and removed margins; refuses an empty texture. |
| `adjust_texture` | `path`, `hue?` (-180 to 180), `desaturate?` (0 to 1), `rect?` | Adjust colours: shift the hue, take out colour; the whole texture or a rectangle. |
| `delete_texture` | `path` | Refused while an element or the mod logo uses it. |
| `set_texture_animation` | `path`, `frametime?`, `interpolate?`, `frames?`, `mode?`, `still?` | The texture editor's Animation panel: a vertical strip of square frames with `<png>.mcmeta`. `mode` (Q229): `loop` (default), `hold_last` (play once, stay on the last frame), `hold_first` (play once, then show the first frame), `ping_pong` (forwards, then backwards); stored in the .mcmeta's own `"mcedge"` section, which the game ignores, and generated as the vanilla frame list that plays it. Blocks and items start a once mode when the player enters a world (and after a resource reload); GUI images when their `animationStart` says (`open`, `always`, `procedure`: the `gui_image_restart` block). `still: true` deletes the .mcmeta. |

## App add-ons (Q291)

Add-ons are installed in the app (Settings > Add-ons), once per user; agents cannot install them. A slot's tool exists
only while an installed add-on that provides the slot passed its last `health` check (docs/MODULES.md 13); the tool list
changes while connected (`tools/list_changed`). The MCP server starts its own add-on process on the first call and stops
it after the idle time of `config/addons.json`.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `list_addons` | - | Add-ons in the catalogue and installed ones: version, healthy, folder, running process, available update, and the slots provided now. |
| `generate_texture` | `prompt`, `language?` (`en`, `tr`), `size?` (8, 16, 32, 64), `count?` (1-4), `seed?`, `path` | Slot `texture.generate`: the add-on draws the images, MCEdge checks each is a `size` x `size` PNG and saves it (`<name>_2.png` ... for more); never overwrites. |

## Machine recipes (Q438)

`create_element` with type `machine_recipe` (fields in `element_type_schema`) makes one recipe of a machine: `machine`, `inputs`, `outputs`, `time`, `usesEnergy`, `energy`. The procedure blocks `recipe_find`, `recipe_find_output`, `recipe_find_number`, `smelting_result` and `item_burn_time` (category Items, server) read them; `procedure_blocks` lists them. `tools/codegen-test/q438-machine-recipe-check.ts` checks the generated recipe type and serializer on all engines; with `--run <engine...>` it also runs a headless dedicated server per engine and calls `run_scenario` before and after `/reload`.

## Pixel art (Q271)

Tools for drawing good pixel art, on the same project PNGs. `pixel_art_guide` is the guidance (config/pixel-art-guide.json): read its workflow before drawing. Every drawing tool takes `frame?` for one frame of an animated strip and `rect?` {x, y, width, height} to limit the area.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `pixel_art_guide` | `topic?` | The workflow and topic list, or the rules of one topic: palette, shading, lines, clusters, outlines, anti_aliasing, dithering, minecraft, animation, atlas. |
| `preview_texture` | `path`, `scale?`, `grid?`, `tile?`, `frames?` | The texture as an image the agent can look at: enlarged without blurring on a checkerboard, a pixel grid when large enough, `tile` 3x3 to check seams, an animated strip's frames side by side. |
| `texture_palette` | `path`, `rect?` | Colours in use, most used first, with counts. |
| `color_ramp` | `base`, `steps?`, `hueShift?`, `contrast?` | A hue-shifted shading ramp, darkest first (shadows towards blue, highlights towards yellow). Draws nothing. |
| `snap_texture_to_palette` | `path`, `palette?`, `fromTexture?`, `dither?`, `rect?`, `frame?` | Every drawn pixel takes its nearest palette colour (alpha kept); `fromTexture` uses another texture's colours. |
| `fill_texture` | `path`, `x`, `y`, `color`, `mode?` (`flood`, `replace`), `diagonal?`, `rect?`, `frame?` | Paint bucket, or replace one colour everywhere. |
| `gradient_texture` | `path`, `colors`, `direction?`, `dither?`, `mask?` (`all`, `opaque`), `rect?`, `frame?` | A gradient through colour stops (horizontal, vertical, diagonal, diagonal_up, radial); `dither` blends stops with an ordered pattern; `mask: opaque` shades only drawn pixels. |
| `outline_texture` | `path`, `mode?` (`outer`, `inner`), `color?`, `diagonal?`, `rect?`, `frame?` | Outline around drawn pixels; without `color` a selective outline (a darker shade of the colour it borders; close shades merged). |
| `edit_texture_frames` | `path`, `action` (`add`, `duplicate`, `delete`, `move`), `index`, `to?` | Frames of an animated strip; the .mcmeta frame order follows. |
| `pack_texture_atlas` | `path`, `textures` [{name, path}], `padding?`, `powerOfTwo?`, `overwrite?` | Packs textures into one sheet; returns each one's rectangle by name. |
| `slice_texture_atlas` | `path`, `folder`, `grid?` {width, height, prefix}, `rects?`, `overwrite?` | Cuts a sheet into textures by a grid (empty cells skipped) or by named rects. |
| `check_pixel_art` | `path`, `maxColors?`, `tileable?` | Common mistakes with positions: too many colours, near-duplicate colours, stray pixels, doubled corners, pillow shading, low contrast, half-transparent pixels, tiling seams; animated textures frame by frame. |

## GUI and overlay layouts (layout editor)

| Tool | Arguments | What it does |
| --- | --- | --- |
| `read_gui_layout` | `type` (`gui` or `overlay`), `id` | Widgets, canvas size (overlays 427x240), the player inventory frame of GUIs with slots, grid settings. |
| `write_gui_layout` | `type`, `id`, `widgets` | Replaces the widgets (format: ELEMENT-TYPES.md "GUI widgets"). Overlays take labels, images, state images and bars (`bar`, Q516: a value of a maximum as a filled part) only; slot indexes are unique; images (a state image's states too) and procedures must exist (a slot's `lockCondition` and `filterCondition` too; `filterCondition`, Q447, is a logic procedure with `itemstack`, `world`, `x`, `y`, `z` that the slot asks before accepting an item: players and hoppers, see ELEMENT-TYPES.md). `opacity`, `tint` and `tintStrength` (Q273) only on images, image buttons, toggle buttons and state images. |
| `overlay_layout` | `id`, `screens` (window sizes, optional), `guiScale` (0 auto) | Where an overlay's widgets land on players' screens: the GUI scale the game picks, the screen in canvas pixels, window pixels per canvas pixel, each widget's anchor and top left, flagged `outside` when it reaches past the screen. The overlay's `anchor`, `scaleMode`, `fixedScale` are fields (`update_element`). |
| `read_tab_order` | `tab` | A mod creative tab's contents in order: elements (`type`, `id`) whose `creativeTabs` name it, titled sections, section ends and spacers; elements not ordered yet come last. |
| `write_tab_order` | `tab`, `order` | Sets the order (entries `{kind: "element", type, id}`, `{kind: "section", title}`, `{kind: "spacer", slots?}`, `{kind: "end"}`: the rows after it stand outside sections, an end closing no section is dropped); elements must be in the tab, members left out are appended. Sections and section ends start a new row and spacers leave empty slots on 1.16.5; from 1.20 only the order shows. |

The screen settings of a GUI (size, slots, background, triggers) are ordinary fields: `update_element`.

## GUI design (Q272)

Design help on top of the layout tools. `gui_design_guide` is the guidance (config/gui-design-guide.json); `preview_gui` draws without the app, text in an original pixel font with Minecraft-like widths (config/gui-font.json, built by `tools/gui-font.py`).

| Tool | Arguments | What it does |
| --- | --- | --- |
| `gui_design_guide` | `topic?` | The workflow and topic list, or the rules of one topic: layout, slots, text, buttons, colour, overlays, art. |
| `preview_gui` | `type?`, `id`, `scale?`, `numbers?`, `highlight?` | The GUI or overlay as an image, drawn in the generated screen's order (panel, slot frames, player inventory, images, buttons, text fields, checkboxes, labels); overlays on 427x240 with the hotbar, health and hunger area marked. `numbers` tags widgets with their index, `highlight` outlines widgets by index or name. |
| `check_gui_layout` | `type?`, `id` | Findings with widget indexes: `outside`, `overlap`, `overlaps_inventory`, `text_too_wide`, `text_overlap`, `low_contrast`, `empty_button`, `almost_aligned` (edges 1-2 px apart in one row or column), `slot_pitch`, `tight_margin`, `under_hud`. |
| `arrange_gui_widgets` | `type?`, `id`, `steps`, `dryRun?` | Steps in order, then saved: `slot_grid` {x, y, rows, columns, firstId?, spacing?}, `align` {widgets, to: left/right/top/bottom/center_x/center_y}, `distribute` {widgets, axis, gap?}, `center` {widgets, axis}, `move` {widgets, dx?, dy?}; widgets by index or name. Returns the positions and the check's findings. |
| `create_panel_texture` | `path`, `width`, `height`, `style?` (`vanilla`, `inset`, `dark`, `slot`), `overwrite?` | A vanilla-look panel PNG at an exact size for GUI images and backgrounds. |

## Resources (Resources > Import, File > Export workspace)

| Tool | Arguments | What it does |
| --- | --- | --- |
| `list_resources` | - | Sounds, models, structures and fonts (with their fonts.json settings, Q359) with the id elements use (`<modid>:<name>` or the model name); models also give their kind (`json`, `obj`, `java`, `bbmodel`) and the element fields using them (`block/ruby_lamp.customModelName`). Assign a model with `update_element` on a `model` field whose `modelKinds` lists that kind; `coverage` shows what each engine generates. Every project structure is packed into the mod, and procedures read its blocks one by one with the `structure_*` blocks (`procedure_blocks` with query `structure_`). |
| `import_resources` | `kind` (`sound`, `model`, `structure`, `font`), `files` (absolute), `entity` (optional, kind `model`) | Copies .ogg / .json .java .obj .mtl / .nbt / .ttf .otf .png (bitmap font, 16 x 16 cells) files; a Blockbench `.bbmodel` becomes a JSON block model with its textures in `textures/block`. `entity: true` keeps a `.bbmodel` as an entity model instead (`models/<name>.bbmodel`, textures in `textures/entity`, the first as `<name>.png`; same as Resources > Import entity model). Structure files saved in any version work on every engine: the generated copy names the palette's blocks as that Minecraft reads them. |
| `minecraft_ids` | `kind?`, `query?` | Tools > Minecraft data lists: the game ids the editor knows by kind; without kind the kinds and counts. |
| `list_common_tags` | - | Tags > Common tags: common tags with the elements of this mod each suggests; add one with `set_tag`. |
| `clear_gradle_caches` | - | Build & run > Clear Gradle caches: removes out/<engine>/build and .gradle. |
| `import_workspace_zip` | `zip`, `parent` (absolute) | File > Import project from ZIP: extracts a workspace export into a new folder under parent. |
| `import_mcreator_workspace` | `file`, `parent` (absolute), `language?` | File > Import MCreator workspace: items, blocks, recipes, tools, armor, plants, fluids and loot tables of a workspace (.mcreator file), plus its tags, sounds and global variables, as a new project in `<parent>/<mod id>`; procedures are not imported; returns the app's report (`dir`, `imported` per type with `tags`, `sounds` and `variables`, `textures`, `procedures` (names), `leftOut` per element, `report`: mcreator-import.md in the project). The workspace is only read. |
| `create_pack` | `kind` (`ore`, `tool`, `armor`, `wood`, `material`), `name`, `id?`, `color` (#rrggbb), `look?` (`ingot`, `gem`), `preview?` | Tools > Create pack: elements with tinted textures and recipes from one name and colour; existing ones are kept; `preview` only lists them. |
| `list_sound_events` | - | Sound events (Resources > Sounds): one per `sounds/<name>.ogg`, or as `sound_events.json` lists them, with category, subtitle (lang key `subtitles.<modid>.<name>`) and files. |
| `set_sound_event` | `name`, `category`, `subtitle`, `files`, `previous?` | Create, change or rename a sound event; the subtitle text goes to the base language, translate the key with `set_translations`. Generated as sounds.json entries on all 5 engines. |
| `delete_sound_event` | `name` | Remove a listed event and its subtitle; its files become events of their own names. |
| `list_animations` | - | Model animations in models/ (Resources > Animations), with length and loop mode. |
| `model_textures` | `block`, `set?` | Texture slots of a block's custom model (JSON variables without `particle`, OBJ materials), what the model names for each and the project texture the block maps it to (`customModelTextures`). `set` maps slots (`{"0": "textures/blocks/x.png"}`, `""` removes one) and saves the block; generated on all engines as the block model's own textures over the model's. A Java model (renderType 4) draws with the main texture. |
| `edit_in_blockbench` | `model`, `action?` (open, sync, stop), `block?`, `launch?`, `program?` | Edit in Blockbench (KUYRUK 171): copies the JSON model and the project textures it names (with `block`, that block's `customModelTextures`) to a work folder (`assets/<ns>/models`, `assets/<ns>/textures`), starts Blockbench on it and copies its saves back (the model with the block's own slots put back, changed textures to their files, new ones to `textures/<path>.png`). `sync` copies back now, `stop` ends the watch. |
| `texture_folders` | `kind?` (textures, sounds, models, structures, fonts), `action?` (list, create, rename, remove, move, move_folder, color, icon), `path?`, `name?`, `items?` (or `textures?`), `folder?`, `color?`, `icon?`, `deleteContents?`, `dryRun?`, `full?` | Folders of the Resources lists (KUYRUK 177, Q211; texture-folders.json: the Textures list at the top level as always, the other lists under `resources.<kind>`; they only organise a list, files, element fields and the mod do not change, so references stay valid). Items are texture paths, sound event names (as `list_sound_events`), or model and structure paths. Folders nest ("Gems/Red"). `list` gives counts, colour and icon; `create` (with parents), `rename`, `move_folder` (`path` into `folder`, "" = top), `color` ("#rrggbb", "" clears) and `icon` change a folder; `move` puts many `items` into `folder` at once ("" takes them out). `remove` deletes a folder: its items and subfolders go up to the parent, or with `deleteContents` its subfolders go and so do the items in it (items an element uses, and the logo for textures, are kept, moved up and reported as `kept`; a listed sound event is removed but its sound files stay; `dryRun` lists what would go). |
| `delete_resource` | `path` | Refused while an element names it. |
| `export_workspace` | `file` (absolute .zip) | Zips the project without `out/`, `build/`, `run/`, `.gradle`, `.git`. |
| `coverage` | `type?` | Fields each engine does not generate (the "not generated" badges). An entry reads "not in this version" (or "type not in this version") when the game version itself lacks the field or type (added in a later update, `config/version-unavailable.json`, Q392); "not generated" is a real generator gap. |

## Build, run, logs (Build & run, Tools)

`engine` is an engine id (`fabric-1.21.5`, `fabric-26.3`, `neoforge-1.21.1`, `neoforge-1.21.5`, `neoforge-26.3`,
`forge-1.16.5`) for
MCEdge projects and is ignored for Gradle mods. Long runs are non-blocking: start them, then poll their log.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `build` | `engine` | Generates and builds; returns success, the jar and compiler errors or the log tail. The full log is `out/<engine>/build/mcedge-build.log` (`read_file`). |
| `build_errors` *MCEdge* | `engine`, `warnings?` | The compile errors of the last build, each pointed back at its source: the element whose class it is, for procedures the block (IR path as `read_procedure` gives it, block id and fields), and `fields` whose value is on the failing Java line. A failed `build` returns the same list as `sources`. Q246: each error also has `explain` `{ id, params, fix }`: the id of its plain-language explanation (`config/build-explanations.json` maps what the compiler printed to an id; the app shows the texts `buildError.<id>.*` in `config/ui-strings`), the values the rule found (`symbol`, `package`, ...) and the fix hint in English. `failures` lists Gradle's own failures the rules recognise (a dependency that cannot be resolved, no matching Java, out of memory, no network), each as `{ message, explain }`; `build` returns them too. An error no rule knows has no `explain` and only its raw lines, so check `explain` before relying on it. |
| `export_jar` | MCEdge: `engines`, `folder` (absolute), `pattern?`; Gradle mod: `folder` | File > Export mod jar: builds each engine and copies its jar under the name pattern (`{modid}-{modversion}-{loader}-{mc}.jar`); a Gradle mod is built with its own wrapper and its jar copied. An MCEdge export in which every engine builds is remembered for `changelog`. |
| `publish_mod` | `engines`, `folder` (absolute), `pattern?`, `platforms` (modrinth, curseforge), `release_type?` (release, beta, alpha), `changelog?`, `dry_run?` | File > Export with publishing (Q238): checks the projects in `mod.publish`, this computer's tokens ($MCEDGE_MODRINTH_TOKEN / $MCEDGE_CURSEFORGE_TOKEN or Preferences) and that `v<version>` is not tagged; exports every engine; each engine's dedicated server must start with the mod; then tags `v<version>` (own git repo only) and uploads each jar as version `<version>+<loader>-<mc>`. A failed step uploads nothing. `dry_run` runs builds and server tests only. |
| `changelog` | - | The Export dialog's changelog draft (KUYRUK 168): commits since the last export in which every engine built (`.mcedge/last-export.json`), with `since`, `sinceMissing`, `truncated`, `uncommitted` and Markdown `text`. |
| `run_client` / `client_log` / `stop_client` | `engine`, `username?`, `join_server?`, `profile?` / `username?`, `lines?`, `filter?` / `username?` | Minecraft client with the mod. Several clients run at once with different player names (`username`, default `Dev`; 3-16 letters, digits or `_`), each with its own log (`build/mcedge-run.log` for Dev, `build/mcedge-run-<name>.log` for the others) and stopped on its own (`stop_client` without `username` stops all). They share the engine's Gradle project and `run/` folder; only the first client of an engine regenerates the project. `join_server` connects straight to the test server of `run/server.properties` on this machine (quick play on 1.21.1 and later, `--server`/`--port` on 1.16.5). On forge-1.16.5 the client's authlib services point at an address that refuses connections, so the game falls back to offline social interactions and its Multiplayer button works (the fake dev token otherwise gets no multiplayer privilege). Clients an agent starts (this, `debug_client`, `observe_run`) are silent: master volume 0 in `run/options.txt`, other options kept; `MCEDGE_TEST_SOUND=1` keeps the sound. The app's own runs are not muted. `profile` prepares the run for `profile_run`: exact stack samples and the frame counter (below). |
| `debug_client` / `debug_log` / `stop_debug_client` | `engine` / `lines?`, `filter?` / - | Client with a JDWP agent on localhost:5005. |
| `run_server` / `server_log` / `stop_server` | `engine`, `profile?`, `debug?` / `lines?`, `filter?` / - | Dedicated server (the local test server's EULA is accepted, `online-mode=false` is set so dev clients without a Mojang session can join, RCON is turned on in `run/server.properties` with a fresh port and password for `server_command`); ready when the log shows `Done (`. `debug` adds a JDWP agent on localhost:5006 (the debug client has 5005; both listen on 127.0.0.1 only), `profile` exact stack samples for `profile_run`. |
| `server_command` | `commands` | Runs commands on the server `run_server` started, over RCON as the console, and returns each reply. |
| `log_problems` | `source` (`client`, `server`, `debug`), `username?` (client of that player, default Dev), `warnings?`, `modOnly?`, `limit?` | Errors and warnings of the running or last run, grouped: log4j ERROR/WARN/FATAL lines (Forge, NeoForge and Fabric formats), uncaught exceptions with their first stack lines, Gradle failures; repeats (same text once numbers are masked) count once, errors first. A stack frame in the mod's own code is pointed at its element and procedure block through the source map (`origin`). `modOnly` keeps problems that mention the mod id or package. |
| `game_screenshot` | `username?` | The game window of the client `run_client` (of `username`; else Dev's or the first running) or `debug_client` started, as an image plus the saved PNG path (the window's own image, even behind other windows; Windows only). |
| `editor_screenshot` | `screen?` | The running MCEdge editor window, plus what the user has open (as `collaborators`). With `screen` the app switches there first (KUYRUK 153): a section (`tags`), a resources tab (`resources/models`), an element editor (`item/ruby`), a dialog (`dialog/preferences`, `dialog/about`, `dialog/docs` (the user guide), `dialog/shortcuts`) or a panel (`panel/problems`, `panel/build`, `panel/gradle` at the bottom; `panel/agents` the Agents side panel at the right edge, Q428; `panel/activity` and `panel/tasks` open it at the latest session or the tasks). The server writes `.mcedge/live/show.json`, the app switches and confirms in `presence-app.json`; an unknown screen or a missing element is an error. |
| `observe_run` | `side`, `engine`, `commands?`, `waitSeconds?`, `timeoutSeconds?`, `screenshot?`, `username?`, `joinServer?`, `keepRunning?`, `warnings?`, `modOnly?`, `limit?` | A whole test run: starts the client or server unless it runs, waits for ready (server `Done (`, client title screen) or a crash, runs the server `commands`, waits, returns the replies, the grouped problems (as `log_problems`), a client screenshot if asked, and stops the run unless `keepRunning`. `tools/mcp-test/observe.ts` tests these. |
| `gradle_task` | `engine`, `tasks`, `lines?` | Any Gradle tasks (Tools > Gradle console); `["help"]` is Reload Gradle project. Waits and returns the exit code and log tail. |

### Scenarios and tick profile (Q218, Q219)

Two tools run the project on a dedicated server of one engine with a test probe, wait for the answer and stop the
server. The probe is generated into that run's `out/<engine>` only (`<package>.probe.<Mod>ModProbe`, plus `...ProbeGame`
for the vanilla calls): never by `build`, `run_server`, `run_client` or `export_jar`, so an exported jar has none (the CLI
has `build <dir> --target <engine> --probe` or `--profile` for a check build, `--frames` for the frame counter). A later normal run regenerates the sources
without it. The scenario goes to `out/<engine>/run/mcedge-probe/scenario.json`, the probe answers in `result.json`. A
running `run_server` must be stopped first.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `run_scenario` | `engine`, `scenario` or `file` (absolute or project-relative JSON), `timeoutSeconds?` | Runs the scenario and returns `{ ok, passed, failed, errors, failures, steps }`: per step its `value`, `pass` and `expected` when it has `expect`, an `error` (a step that throws also fails its `expect`, never passes it; `ok` is false for any thrown step or `fatal`, and `failures` lists one line per failed or throwing step with the exception text; Q444), the `messages` the fake players received during it (chat and action bar, every engine; Q423), the server `tick` and `ms`. A malformed scenario is refused before any build. A run never uses an old jar: it generates the project again and Gradle compiles it before the server starts (an unchanged project is not compiled again), so a change made after `build` is in the run. (Q400) The server listens on a free loopback port for the run and run/server.properties is put back afterwards, so parallel runs and a server already on 25565 do not clash. (Q427) |
| `tick_profile` | `engine`, `seconds?` (30), `warmupSeconds?` (5), `players?` (1), `top?` (10), `all?`, `timeoutSeconds?` | A profile build (every procedure times its calls) runs `players` ticking fake players for `seconds`; the answer lists the tick-triggered procedures (global player, world and server ticks, and element fields with a server tick trigger: block, item inventory and effect ticks) by `usPerTick`, with `calls`, `callsPerTick`, `usPerCall`, `totalMs` and the `triggers` that run each. Times include procedures a procedure calls; `all` also lists procedures no tick trigger runs. |
| `list_scenarios` | none | The project's scenario files, `scenarios/*.json` (the folder the app's Scenarios panel uses): `{ file, name, steps, problems }` each, `problems` from the same check `run_scenario` makes. Run one with `run_scenario` `file`. (Q241) |
| `reload_data` | `engine` | Reload without a restart on the server started by `run_server`: generates the project again into the engine's folder, copies its data and assets into the server's resources and runs `/reload` over RCON. Returns the server's reply. Java code (procedures) still needs a restart; a client's integrated server has no command channel (restart it), assets of a running client reload with F3+T in the game. (Q241) |

### Profiler and debugging (Q384)

These measure a client or server `run_client` / `run_server` started, without adding anything to the mod: Java Flight
Recorder is attached to the running game with the `jcmd` of the game's own JDK, and its stack samples are pointed at
elements and procedure blocks through the engine's source map. Tick times come over RCON (`tick query` on 1.20.3+, the
loader's `tps` command on Forge 1.16.5). Frame times need a client started with `profile: true`: its dev build gets a
small frame counter (`<Mod>FrameProbe`, never in an exported jar) that writes `run/mcedge-probe/frames-<player>.txt`;
NeoForge and Forge count every frame, Fabric only frames with the in-game HUD (none on menus). GPU time is not measured. Stack samples see Java code only: on a menu a client mostly waits for the next frame in native code and gives few samples, so measure a client in a world.
Reports are saved in `out/profiles/` (the newest 30 are kept, `config/profile.json`), so `compare_profiles` can show
what a change did. The app's Profiler panel (bottom panel, Advanced mode) does the same for the app's own runs.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `profile_run` | `side` (`client`, `server`), `seconds?` (30), `username?`, `keepRecording?` | Measures for `seconds` and returns the report: `samples` of the main thread (Server thread / Render thread), `modPct` (share of them with the mod on the stack), `elements` (`pct`, `selfPct`), `blocks`, `methods`, `calls` (game methods the mod calls into), `hot`, `threads`, `gc`, `heapMb`, `allocation` (MB/s, by element and class), `cpu`, `waits` (lock contention), `ticks` (mspt, tps, worst, p95/p99) on a server, `frames` (fps, 1 % low, p99, stutters) on a profile client, and `hints`. `keepRecording` keeps the `.jfr` for JDK Mission Control. JDK 17+ samples every millisecond; Java 8 (Forge 1.16.5) gives far fewer samples. |
| `thread_dump` | `side`, `username?` | What a running game does now, for a hang or a stutter: a deadlock if any, the main thread's stack and every thread inside the mod's code, each with the element and block it is in (`origin`). |
| `profile_reports` / `read_profile` | - / `file` | The saved reports, newest first, and one in full. |
| `compare_profiles` | `before`, `after` | Tick and frame times, mod share, allocation, GC, heap and CPU of both, and each element's share in both, biggest change first. |
| `optimization_hints` | none | Hints from the project's files alone: procedures that search for entities or run commands every tick or frame (with the trigger and block), very large tick procedures, oversized textures and the textures' memory. Thresholds in `config/profile.json`. |

Each hint has an `id` (the app's text is `profile.hint.<id>`), a `level` (`high`, `medium`, `low`), the element to open
(`target`) and block, and its `values`.

A scenario is `{ "name"?, "freshWorld"?, "steps": [ ... ] }`. The dev world (`out/<engine>/run/world`) stays from run to run, so a scenario can check what survives a restart; `freshWorld: true` (in the file, or the `freshWorld` argument of `run_scenario`) deletes it first, so blocks and entities of earlier runs do not count.
 Every step has an `op` and may have a `label` and an `expect`: a plain value
(numbers compare as numbers) or `{ "contains": "x" }`, `{ "matches": "regex" }`, `{ "min": 1, "max": 5 }`, `{ "not": ... }`.
Steps run in order, each on the server thread; a failing step does not stop the rest. `pos` is `[x, y, z]`, `dimension` is
`overworld` (default), `nether`, `end` or `namespace:path`, `player` names a fake player (the only one when omitted).

| `op` | Keys | Value |
| --- | --- | --- |
| `player` | `name`, `pos?`, `dimension?`, `ticking?`, `rider?`, `damageable?` | Creates a fake player. `ticking` makes it run its player tick once per server tick during `wait` steps (tick events and tick procedures). `rider` (Fabric) makes a plain server player on the Fabric API's fake connection, which can ride and drive vehicles; elsewhere fake players ride anyway. `damageable` (Q489) makes a survival player that is part of the level: projectiles, attacks and damage hit it (a plain fake player is not in the level and cannot be hurt); the step waits 65 ticks for the spawn protection to end. |
| `removePlayer` | `name` | |
| `setblock` | `pos`, `block` (`id[state]`) | The block there afterwards (the chunk is loaded and kept loaded, and the next step runs once entities there can be found). |
| `command` | `command`, `player?` | The command's result (for `execute as` over several targets how many succeeded); as the player when given. It runs the way the game runs a typed command, so `function` and `return` work too (Q512). Also the way to `summon`, `fill`, set a game rule... |
| `give` | `item`, `count?`, `name?`, `hold?`, `player?` | How many of the item the player has. `hold` puts it in the main hand. |
| `setSlot` / `closeMenu` | `slot`, `item?` (empty clears), `count?`, `player?` / `player?` | Sets a slot of the player's open menu / closes it. |
| `useBlock` / `useItem` / `useEntity` | `pos`, `face?`, `hit?`, `hand?`, `sneak?` / `hand?` / `target`, `hand?`, `sneak?`, `at?` | Right-click as the fake player through the game's interaction path (loader events fire). `hit` is the clicked point inside the block (default `[0.5, 0.5, 0.5]`). `target` is another fake player's name or `{ type, pos, radius? }` for the nearest entity. `at` is the clicked point in the world, `[x, y, z]` (a vehicle boards the seat nearest it); the entity gets it relative to itself as a client sends it. The result name (SUCCESS, PASS, ...). |
| `input` | `forward?`, `backward?`, `left?`, `right?`, `jump?`, `sneak?`, `yaw?`, `pitch?`, `player?` | The movement keys the player holds from now on and where it looks (drives a ridden entity). |
| `call` | `procedure`, `args?`, `pos?`, `dimension?`, `player?` | Calls a procedure by element id. `args` are by dependency name: `world` (dimension), `x`, `y`, `z` (default the player's or `pos`), `entity`, `sourceentity` (fake player names; the single player by default), numbers, text, `logic`. The procedure's return value. |
| `set` | `name`, `value`, `player?`, `dimension?` | Writes a project variable (player, world or global). Needs a project with procedures (the variables class is generated with them). |
| `setBlockData` | `pos`, `key`, `value`, `type?` | Writes a value a procedure keeps at a block position. |
| `read` | `what`, ... | `var` (`name`), `block` (`pos`: `id[state]`), `blockdata` (`pos`, `key`, `type?`: number, text, logic), `count` (`item?`), `inventory` (item -> count), `position`, `health` (the player's hearts in half hearts), `menu` (menu class and slot count), `slot` (`slot`: `5 x id`), `mayPlace` (`slot`, `item`, `count?`: whether the open menu's slot accepts the item, Slot.mayPlace on the server; Q447), `bubble` (icon or bubble id, caption, ticks left), `world` (entities, ticking block entities, loaded chunks and players summed over the dimensions, mean tick time `mspt`, `tick`; Q376 resource audit). |
| `wait` | `ticks` | Waits for server ticks. |
| `profile` | `action` (`reset`, `report`), `all?` | Only in profile builds (what `tick_profile` runs). |

`docs/scenarios/` has examples: `hello.json` (the example project: block, item, inventory) and the ETR probes as scenarios,
`etr-takas.json` (trade offer, pairing, third player, shared slots, swap, status bubbles), `etr-upvend.json` (the upgraded
vending machine: lock, open and close, sale) and `etr-jobslot.json` (builder slot items). Menus open for NeoForge and
Forge 1.16.5 fake players; `messages` holds the chat and action-bar messages on every engine (Q423). `tools/mcp-test/scenario.ts`
and `tick-profile.ts` run both tools end to end, `scenario-run.ts <project> <engine> <file>` runs one file.

Seeing another player (KUYRUK 221): a player's own name tag never shows, so anything drawn over a player's head (a bubble
over the name tag) needs a second player in view. No extra option is needed: `run_server`, then `run_client` with
`username: "Dev2"` and `join_server: true`, then `run_client` (Dev, `join_server: true`), and when both joined,
`server_command` `["execute as Dev2 at Dev2 run tp Dev ^ ^ ^3 facing entity Dev2 feet"]` puts Dev 3 blocks in front of Dev2
looking level at it (`feet` is the anchor the look is measured from; `eyes` would tilt Dev's view up), then `game_screenshot`
with `username: "Dev"`. For something in the air, build a stone platform first with `fill` so no world blocks are in the
picture. `tools/codegen-test/bubble-other-check.ts <engine>` does this for the designed bubble of the test project and saves
`design/221/bubble-other-<engine>.png` (usage in its header).

Source map: generating an engine also writes `out/<engine>/mcedge-sourcemap.json` (the Java is unchanged). It maps each
generated `.java` file to the element that made it (procedure classes by name, other classes by the element's PascalCase
id prefix) and, for procedure classes, line ranges to blocks: the procedure is compiled once more with a marker before
every statement and the marker lines give the ranges; if the markers changed the code, that procedure has no line map.

## Files (code project mode and anything else)

| Tool | Arguments | What it does |
| --- | --- | --- |
| `list_files` | `path?`, `extension?` | Project files, without build output and caches. |
| `read_file` | `path`, `startLine?`, `endLine?` | Numbered lines. |
| `write_file` | `path`, `content` | Creates or overwrites. |
| `edit_file` | `path`, `oldText`, `newText`, `replaceAll?` | Exact replacement; fails when the text is missing or not unique. |
| `search` | `pattern`, `path?`, `extension?` | Regex search; `path:line: text`. |

## Git (Git panel)

Runs the git CLI on PATH with the user's own config and credentials.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `git_status` | - | Branch, upstream, ahead/behind, remotes, changed files (`index`/`worktree` state; `?` untracked). |
| `git_init` | - | Creates a repository in the project folder. |
| `git_diff` | `path`, `staged?` | Unstaged or staged diff of one file; an untracked file shows whole. |
| `git_stage` / `git_unstage` | `paths` | Stage or unstage files. |
| `git_discard` | `paths` | Drops working-tree changes; untracked files are deleted. |
| `git_commit` | `message`, `all?`, `branch?` | Commits the staged changes, or everything; with `branch`, on that new branch (created from the current commit and switched to first). Returns the short hash and the branch. |
| `git_branches` | - | Local branches: `name`, `current`, `upstream`. |
| `git_create_branch` | `name`, `checkout?`, `from?` | Creates a branch from the current commit (or `from`) and switches to it unless `checkout=false`; uncommitted changes go along. |
| `git_switch_branch` | `name` | Switches branch; git refuses when uncommitted changes would be overwritten. |
| `git_log` / `git_show` | `limit?`, `all?` / `hash` | History, newest first with children before parents: `hash`, `short`, `author`, `date`, `subject`, plus `parents` (full hashes, first parent first; none for a root, two or more for a merge) and `refs` (git's decorations: `"HEAD -> main"`, `"origin/main"`, `"tag: v1.0"`). `all=true` lists every branch, remote branch and tag (not the stash), enough to draw the branch graph; the default stays the current branch. `git_show`: one commit with its patch. |
| `git_revert` | `hash` | A new commit undoing one. |
| `git_pull` / `git_push` | - | Fast-forward pull; push (sets the upstream on origin the first time). |

## Runs need the app and the user (Q255)

An agent must not start builds or the game behind the user's back. The tools listed in `config/agent-execution.json`
(`build`, `export_jar`, `publish_mod`, `run_client`, `run_server`, `debug_client`, `gradle_task`, `run_scenario`,
`tick_profile`, `observe_run`, `clear_gradle_caches`, `server_command`; their descriptions say so) are gated in the
MCP server before they run. Everything else (reading, editing, git, logs, screenshots) is not.

- **App closed** (no `presence-app.json` heartbeat younger than `presenceFreshSeconds`, or its process is gone): the tool is
  refused with an error result: `[MCEdge] <tool> was not run. The MCEdge app is not open with this project ...`. Ask the
  user to open MCEdge with this project, then call the tool again. The refusal is a red entry in the agent timeline.
- **App open, "Ask me every time"** (Preferences > AI agent runs, the default): the server writes
  `.mcedge/live/approval-<id>.json` (tool, shortened arguments, client name, session) and waits up to
  `approvalTimeoutSeconds` for the app's answer (`approval-<id>.answer.json`). The app flashes its taskbar button and
  shows a dialog with Allow once, Allow for this agent session (this MCP server run, until it ends or the app closes)
  and Deny. Deny gives `The user denied it ...` (do not retry, ask the user); no answer gives `The user did not answer ...`.
- **App open, "Allow without asking"**: the tool runs. The app publishes the choice as `agentRuns` in `presence-app.json`.
- **Unattended runs** (the user wants an agent to work while the app is closed): start the server with
  `mcedge mcp <project> --allow-headless-runs` or with `MCEDGE_ALLOW_HEADLESS_RUNS=1` in its environment. This is not an app
  preference, because the app is not running then. With the app open the question is still asked.

`MCEDGE_APPROVAL_TIMEOUT_S` overrides the timeout (tests). `tools/mcp-test/agent-run-gate.ts` and
`tools/ui-test/agent-run-approval.ts` test the gate and the dialog.

## Live co-editing

The user in the app and an agent over MCP can change the same project at the same time; there is no approve or
reject step.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `collaborators` | - | What the user has open in the app (`item/ruby`, `resources`, ...) while it runs, the latest agent changes and how many notes of the user wait. Once the user answered the first-run setup (Q244), `app.level` (`new`, `some`, `java`), `app.mode` (`simple`, `advanced`) and `app.hint`, how to explain things to them (`config/experience.json`). |
| `begin_step` | `title`, `model?` | Starts a named step of the agent's work; the app groups the following calls under it and can undo it in one click. `model` names the model the agent runs on (`claude-opus-4-5`, `gpt-5-codex`, `gemini-2.5-pro`, `deepseek-chat`); it is kept for the rest of the session and files the session in the app's Agents panel (KUYRUK 195). The result text is unchanged. |
| `read_notes` | `all?` | Notes the user left for the agent in the app (id, time, text, target such as `item/ruby` or `item/ruby#stackSize`), unacknowledged ones unless `all`. |
| `ack_note` | `id`, `reply?` | Marks a note handled, with an optional reply the app shows under it. |

How it works:

- The project files stay the single source of truth. The app watches the project folder; a change it did not
  write itself (recognised by content) reloads the project.
- An element open in the editor is merged three ways, field by field: the version the editor last loaded or saved
  (base), the user's draft, and the file on disk. A field only one side changed takes that side; a field both
  changed keeps the user's value, which is then saved. Block programs reload in place when the agent changed
  them. The MCP element tools only replace the keys they are given, so the merge holds in that direction too.
- Code project mode reloads open files the agent changes, and so does the texture editor (Undo brings the previous
  pixels back); a file with unsaved edits keeps them, pauses saving and offers Reload from disk (texture editor: or
  Keep my strokes).
- Every tool call is logged to `.mcedge/live/activity.jsonl` (time, session, step, tool, target, the fields it worked
  on, the MCP client's name and version from `initialize` as `client` and `clientVersion`, and the model the agent
  named in `begin_step` as `model`; the last two only when known, older lines lack them) and refreshes `.mcedge/live/presence-agent.json`; the app writes `presence-app.json` (also `agentRuns`, see "Runs need the app and the user"). The folder ignores itself
  in git.
- Agent timeline (KUYRUK 144). Around every changing call the server compares the project files before and after
  (build output, `schemas` and `.mcedge` aside; long runs such as `build` are not compared) and logs a field-level
  diff: for a JSON file the top-level keys with their old and new value, for other files created, changed or deleted.
  The before/after itself goes to `.mcedge/live/changes.jsonl` (files up to 256 KB, a call up to 2 MB, the store keeps
  its newer half past 8 MB; a change beyond that is shown but cannot be undone).
- Manual path (Q251). For a call that changed something, the timeline and the AI panel's tool row show how to do it by hand (`By hand: Mod elements > ruby > Properties > Max stack size`), in the UI language, built from the tool name, the target and the changed fields by `config/manual-paths.json` (`src/live/manualPath.ts`). A new tool gets a path by adding one rule there; a tool without a rule shows none. Agents need do nothing; they may point the user to the timeline when teaching.
- Calls form steps: a `begin_step` names one, which lasts until the next `begin_step` or five idle minutes; otherwise a
  step ends when the agent moves from a change to another target or pauses for 30 seconds. One MCP server run is one
  session.
- The app shows it in the Agents panel (KUYRUK 195; it replaced the Agent activity and Agent tasks panels, and
  `panel/activity` and `panel/tasks` still open it at the latest session or the tasks). Since Q428 it is a side panel
  docked at the right edge (the status bar's agent item, Window > Agents or the close button toggle it; it takes width,
  never the workspace's height) with the tabs Activity, Tasks and the AI assistant. A call the server has started and
  not finished is written to `.mcedge/live/running-<session>.json` (removed when it returns; a line older than 15
  minutes is a dead server and ignored) and shows as a turning indicator; finished calls show a check, a cross (failed)
  or an eye (read), and what a call touched as a chip with picture, name and type that opens the element or texture.
  Activity has a session bar that drops down a folder per agent, by how the agent introduced itself: the client name first, else the model it named (Claude for
  `claude-code`/`claude-ai`/Claude models, OpenAI Codex for `codex`/OpenAI/GPT, Gemini, Antigravity, DeepSeek, Cursor,
  Kiro, everything else under Other agents). In a folder the sessions are grouped by their last call: Today,
  Yesterday, This week (from Monday), then by month; folders stay open or closed per project. Below it is the
  selected session: the tasks it held, its steps and calls (reads too, with Show reads), and for the selected step each
  change with its fields' before and after. The element the agent works on is marked in the element list ("Agent
  here") and the fields it works on in the open editor. Undo step and Undo session take the selected step or the whole
  session back, newest call first, all or nothing: when a field the agent wrote holds another value now (the user, or
  anything else, changed it since), nothing is written and the conflicts are listed (file, field, what the agent
  wrote, what is there now). Fields the agent did not touch are never compared or overwritten.
- Notes: the user writes a note for the agent in the same panel (about the selected step's element by default). The
  next tool result of the agent ends with the new notes; `read_notes` lists them, `ack_note` answers them and the app
  shows the reply.

## Tasks for the agent

The user gives the agent tasks in the app (KUYRUK 146): right-click an element tile, a field of the open editor, a
problem row or a line of the build output and choose New task for the agent, or use New task under Tasks in the
Agents panel. Each task is one file in `.mcedge/tasks/<id>.json` (versioned with the project) with its title, details, what
it is about, status, owner, progress, result and the user's review.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `list_tasks` | `status?` | Tasks, oldest first; by default the ones to work on (open and claimed). A reopened task carries the user's reason in `review.comment`. |
| `claim_task` | `id`, `takeOver?` | Takes a task (status claimed, owner = this session). One another session holds needs `takeOver`. |
| `update_task` | `id`, `progress` | Adds a progress line to a task this session claimed. |
| `complete_task` | `id`, `result` | Finishes it with a result; the user then accepts it or reopens it with a reason (it is open again, without owner). |

Every tool result tells the agent about open tasks it has not seen yet. While a task is claimed, the agent's calls are
marked with it in the timeline, and the task links to those steps in the app.

Why not a CRDT (Loro): both writers would need to share one CRDT document, but the agent edits through MCP tools
and plain file tools in a separate process, git and other editors write the same JSON files, and a project must
stay readable as plain files. Element JSON is small and structured, so a field-level three-way merge at the moment
a change arrives gives the same result for the cases that occur (different fields, different elements) without a
sync server, a binary document store or a second source of truth. A same-field clash resolves to the person
typing, deterministically.
