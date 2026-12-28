# Project add-ons (v0)

Q454. A project add-on is an optional feature pack for one kind of mod (vehicles now, Create later). It is not core:
a project turns it on in Workspace settings > Add-ons (or with the MCP tool `set_project_addon`). While it is off, its
element types, fields and procedure blocks are hidden, elements that use them are validation errors, and the generator
leaves them out. Research and the reasoning behind this: [research/2026-12-13-create-addon.md](research/2026-12-13-create-addon.md).

Not the same thing as the app add-ons of `src/addons/` (separate programs installed once per computer, such as the AI
texture generator, `list_addons`): those never change element types or the build.

## Manifest

One JSON file per add-on. v0 ships them with MCEdge in `config/project-addons/<id>.json`
(loader: `src/elements/builtinAddons.ts`; shared logic, no file access: `src/elements/projectAddons.ts`).

| Key | Meaning |
| --- | --- |
| `id` | File name; what `mod.addons` lists |
| `name`, `description`, `tr` | Shown in the app and to agents; `tr` holds the Turkish name and description (as `config/integrations`) |
| `author`, `version` | Shown on the add-on's row; `version` is the add-on's own semver |
| `features`, `homepage`, `license`, `updated` | Optional, shown on its page (`tr.features` for Turkish) |
| `engines` | Engine ids it supports. A project that targets another engine gets an `addonEngine` error, and the generator leaves the add-on's uses out on that engine with the reason |
| `types` | Element type ids (in `element-types/`) the add-on owns: hidden in New element and `list_element_types` while off |
| `fields` | Fields on existing types: `{ type, page, group, after, fields }`. The registry puts them into that group after the field `after`, each marked `addon: <id>`, so an enabled project sees the type exactly as before |
| `blocks` | Procedure block ids it owns: left out of the toolbox, block search and `procedure_blocks` while off |

Reserved for downloadable add-ons (Q455), not read in v0: `mcedge` (supported MCEdge range), `requires` (other
add-ons), `layers` / `runtime` (generator templates per engine), `dependencies` (Gradle and mod metadata in the format
of `config/integrations`), `downloads`, `licenses`, `signature`. A built-in add-on keeps its generator code in the core
(TypeScript emitters in `src/generator`), and the manifest names what of the core it owns.

## Per project

`mcedge.json` `mod.addons: ["vehicles"]` (left out: none). `schemaVersion` stays 2; the key is additive.

| Part | Behaviour while an add-on is off |
| --- | --- |
| Editor | `typeForProject(type, mod)` drops its fields (and groups or pages left empty); New element hides its types; procedure workspaces hide its blocks (`addonBlockHidden`) |
| Validation | `addonIssues` (`src/ir/addons.ts`, from `validateProject`): each use is an `addonDisabled` error at the field or block path; an unknown id is an `unknownAddon` warning |
| Generator | `generatedElements` skips an element that uses it, with the reason (validation already stops the build) |
| MCP | `list_project_addons`, `set_project_addon`; `list_element_types`, `element_type_schema`, `procedure_blocks` filter; `create_element`/`update_element`/`validate_element` report `addonDisabled` |

A use is a field that is shown (its `showIf` holds) and differs from its default, a block anywhere in an element's
programs, or an element of an owned type. Turning an add-on off is refused while the project uses it (the app greys
the button and names a use; MCP lists the uses).

Auto-enable: when a project is opened (app, MCP server start, CLI `build`), add-ons it uses but has not turned on are
added to `mod.addons` (`enableUsedAddons`). A project made before a feature became an add-on keeps opening and
generating byte-identically.

## Vehicles (`config/project-addons/vehicles.json`)

Owns the 33 vehicle fields of `living_entity` (Behavior > Movement, from `vehicle` to `hitchReach`: movement modes,
fuel, hull boxes, towing, engine sound, camera, ...) and the blocks `entity_vehicle_fuel`, `entity_vehicle_fuel_step`,
`entity_vehicle_has_fuel`, `entity_speed_kmh`, `entity_hitch_trailer`, `entity_unhitch`, `entity_trailer_of`,
`entity_tower_of`. All engines.

Stays core: riding and seats (`ridable`, `seats` of mobs, block seats, the seat blocks `entity_seat_of`,
`entity_board_seat`, `entity_switch_seat`, `entity_vehicle_driver`, `entity_is_driver`), because ridable mobs and
chairs use them without being vehicles. The shared Java helper `<Mod>Vehicles` therefore stays in the core generator.
Field translations stay in `config/element-types/tr.json` under `living_entity`.

## Item transport (`config/project-addons/item_transport.json`)

Q472. Conveyor belts: owns the `transport...` fields of `block` (Block entity > Inventory). The shape of a belt is the connected
model `Path`, which is core, since gutters, rails and roads use it too. Belts hand their stacks to the next belt and into
inventories. Its procedure blocks are `transport_count`, `transport_stack`, `transport_put`, `transport_take`,
`transport_set_running` and `transport_running`. All engines. Generator: `src/generator/itemTransport.ts`, drawing `itemTransportRenderer.ts`;
field translations in `config/element-types/tr.json` under `block`; plan: [plans/2026-12-25-conveyors.md](plans/2026-12-25-conveyors.md).

## Catalog (Q455)

Add-ons are browsed, installed, updated and removed from inside MCEdge: Workspace settings > Add-ons > Browse catalog (a
list, and a page per add-on with author, features, the engine and Minecraft version table, and Install / Update /
Uninstall), and the MCP tools `list_addon_catalog`, `install_addon`, `update_addon`, `remove_addon`. Code:
`src/ir/addonCatalog.ts` (shared by the app's main process and the MCP server), `app/renderer/src/components/AddonCatalog.tsx`.

**Index.** One JSON file, fetched from `url` in `config/project-addon-catalog.json` (a raw GitHub URL of the MCEdge
repository's `catalog/project-addons.json`; it is live and lists no add-on yet). `MCEDGE_PROJECT_ADDON_CATALOG` replaces the
URL (tests serve a fixture on 127.0.0.1). Only https, or http on this computer, since the index carries the checksums.
The index is cached in `<userData>/project-addon-catalog.json` for `cacheMinutes` (60); Refresh and every install or
update fetch it again, and an unreachable catalog falls back to the cached copy and says why.

```json
{ "format": 1, "addons": [ {
  "id": "lucky_items", "name": "Lucky items", "author": "Someone", "version": "1.1.0",
  "description": "Adds a lucky charm switch to items.", "features": ["A Lucky charm switch on every item"],
  "tr": { "name": "Şanslı eşyalar", "description": "...", "features": ["..."] },
  "engines": ["forge-1.16.5", "neoforge-1.21.1", "neoforge-1.21.5", "neoforge-26.3", "fabric-1.21.5", "fabric-26.3"],
  "mcedge": ">=0.1.5",
  "url": "https://.../lucky_items-1.1.0.json", "sha256": "<64 hex digits of the file at url>",
  "logo": { "url": "https://.../lucky_items.png", "sha256": "<64 hex digits of the logo>" },
  "homepage": "https://...", "license": "MIT", "updated": "2026-12-01", "size": 1834
} ] }
```

`logo`, `homepage`, `license` (SPDX identifier), `updated` (YYYY-MM-DD) and `size` (bytes of the file at `url`) are optional.
One that is not usable is left out and reported, and the entry stays. MCEdge 0.1.6 and older ignore them, so the
format stays 1.

`engines` are engine ids, so each names a loader and a Minecraft version; the page shows them against this MCEdge's
engines. An entry with a bad id (snake_case, also the folder name), version (x.y.z), checksum or `mcedge` is left out and
reported; built-in add-ons are listed from their manifests (no install or remove).

**Logos.** A catalog logo is untrusted: `src/logo.ts` takes only a still, square PNG of 32 to 512 pixels and at most
256 KB, fetched over https (each redirect is checked too), whose SHA-256 is the entry's. It is kept in
`<userData>/addon-logos/<sha256>.png`, checked again when read, and leaves when the catalog no longer names it. The page
gets it as a PNG data URL for an `<img>`, never as markup; a missing or refused logo shows a neutral placeholder. The logos of the
built-in add-ons and the engines are original MCEdge art, `config/logos/{addons,engines}/<id>.png`, drawn by
`tools/logos/draw.ts`.

**Page.** Add-ons and engines share one list and page (`app/renderer/src/components/Listing.tsx`). A built-in add-on takes
`features`, `homepage`, `license` and `updated` from its manifest.

**Install.** Downloads `url` (at most 4 MB) and refuses it unless its SHA-256 equals the entry's, its manifest has the
entry's id and version, and its fields fit this MCEdge's element types (the same `withAddonFields` check as at start).
Refused too when `mcedge` is newer than this MCEdge (`MCEDGE_VERSION`, set by the app and the bundled CLI, else
package.json) or a built-in add-on has the id. v0 downloads are a manifest only, so a catalog add-on may add fields but
not own element types or procedure blocks (those need generator code: the reserved `layers` / `runtime`). It goes to
`<userData>/project-addons/<id>/addon.json` (written next to it, then renamed into place), for every project of this
computer; a project still turns it on in Add-ons or with `set_project_addon`.

**Second source.** `loadProjectAddons()` (`src/elements/builtinAddons.ts`) is the built-in manifests plus the installed
ones (an installed id a built-in add-on has is left out with a problem); the registry, validation, generator and MCP use
it. Install, update and remove call `resetTypeRegistry()`; the app then reloads the element types. Another process that
is already running (an MCP server next to the app) sees the change when it starts again.

**Update** is offered when the catalog's version is newer than the installed one and installs it with the same checks.

**Remove** deletes the add-on's folder. It is refused while an open project has the add-on turned on or has elements that
use it (`projectAddonUses`, the check that refuses turning it off): the app checks every project a window has open, the
MCP server its own project. Turning it off first is itself refused while elements use it.
