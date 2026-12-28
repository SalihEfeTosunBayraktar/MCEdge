# Element type definitions

Every mod element type (Block, Item, Armor, Procedure, ...) is described by data, not code:
`element-types/<id>/type.json`. The editor builds its forms from it, the core validates and stores
elements with it, and engines generate code from the stored values. Adding a field means editing
JSON plus the engine templates that use it.

## type.json

| key | meaning |
| --- | --- |
| `id` | Type id, singular snake_case (`block`, `living_entity`). |
| `folder` | Folder under `elements/` holding one JSON file per element (`blocks`). |
| `name`, `description` | Shown in the type picker and on tiles. Our own wording. |
| `icon`, `shortcut` | Icon id and the single letter used in the New element popup. |
| (folder) | The New element popup groups types in folders (`CATALOG_GROUPS`, `group` in `app/renderer/src/catalog.ts`); a new type not listed there shows in the Other folder until it is added. |
| `langKey` | Lang key prefix for the element's display name (`block`, `item`, `entity`, ...) or `null`. |
| `mcreator` | Name of the matching MCreator element type, for importing workspaces. |
| `pages` | Ordered editor pages: `{ id, title, groups: [{ title, fields: [...] }] }`. A group may set `collapsed` (collapsible, starts collapsed) and `section` (groups side by side with the same section title sit under one collapsible heading that starts collapsed). A page with `integrations: true` takes the type's optional-integration groups, collapsed, at its end instead of an Integrations page. |

## Fields

Common keys: `key` (property name in the element JSON), `type`, `label`, `help`, `default`,
`required`, `showIf` (see below), `mcreator` (the MCreator field name, for import; `luminance.fixedValue` is a part of a value, `trees[1]` an entry of a list). A type's own `mcreator` is the workspace's element type name.

| type | stored value | extra keys |
| --- | --- | --- |
| `text`, `multiline` | string | `maxLength`, `pattern` |
| `integer`, `number` | number | `min`, `max`, `step`, `warnAbove`, `warnBelow` |
| `boolean` | boolean | |
| `select` | the chosen option's `value` (string or number, stored exactly as written) | `options: [{ value, label }]`, `elementTypes` |
| `multiselect` | array of option values | `options`, `elementTypes` |
| `texture` | project PNG path | `textureKind`: block, item, entity, armor, screen, particle, effect, painting, other |
| `model` | model id or path | `modelKinds` |
| `sound` | sound id (`minecraft:...` or mod) | |
| `color` | `#rrggbb`, or `""` for the vanilla default | |
| `font` | a project font's name (Resources > Fonts), a game font id (`minecraft:alt`), or `""` for the default font (Q359) | |
| `item`, `block`, `entity`, `biome`, `effect`, `enchantment`, `potion`, `particle`, `dimension`, `damage_type`, `villager_profession`, `structure`, `attribute`, `sound` | registry id (vanilla or this mod) | `allowTags` |
| `tag` | tag id (`#minecraft:logs`) | `tagKind` |
| `element` | id of an element of this mod (`""` for none); string[] with `multiple` | `elementTypes`, `multiple`, `options`, `allowCustom` |
| `procedure` | procedure element id (or empty) | `trigger`: what calls it, `dependencies`: values it receives, `returns` |
| `range` | `{ min, max }` | `min`, `max`, `step` |
| `vector` | `{ x, y, z }` | |
| `list` | array of objects | `fields`: sub-field definitions, `minItems`, `maxItems` |
| `map` | object of key to value | `keyField`, `valueField`; `modelField` (a sibling `model` field) makes it the texture slots of that model, listed by the editor, e.g. the block's `customModelTextures` |
| `recipe_grid` | 3x3 or 2x2 slots of item refs | `size` |
| `structure_pattern` | `{ layers: string[][], legend: { key, block }[] }`, a multiblock shape (dedicated editor), see Multiblock structures | |
| `gui_layout` | GUI widgets (dedicated editor): array of `{ kind, name?, x, y, ... }`, see below | |
| `blockly` | procedure block tree (dedicated editor) | |

Selects store integers when MCreator does (`renderType`, `rotationMode`, silk touch mode): give the options
numeric `value`s and a numeric `default`; the editor and validator compare values by type, so `10` and `"10"`
differ.

`min` and `max` are hard limits: a value outside them is an error and blocks the build. `warnAbove` and `warnBelow`
are soft limits for values that are legal but unusual (durability above MCreator's 128000 cap): such a value is an
info problem the user can ignore (see Problems in docs/MCP.md, `src/ir/problems.ts`).

### References to this mod's elements

`element` picks elements of this mod by type: `"elementTypes": ["gui"]` lists the project's GUI elements.
`options` adds fixed choices next to them (`"No parent: root"`, `minecraft:water`); `allowCustom: true` also
accepts any typed resource location (vanilla advancements). A `select` or `multiselect` with `elementTypes` offers its
options plus those elements, which is how creative tab pickers list vanilla tabs and the mod's `creative_tab` elements.
Registry fields (`item`, `block`, `entity`, ...) already accept this mod's elements and need no `elementTypes`.

### GUI widgets

A `gui_layout` value lists widgets with positions relative to the GUI's top left corner. `name` (optional) names the
widget's lang key `gui.<modid>.<gui>.<name>`.

| kind | keys |
| --- | --- |
| `label` | `text`, `color` (`#rrggbb`), `textProcedure` (text shown instead, read every frame on the client; a procedure with a server-side block runs on the server, the menu sends the text when it changes), `condition`, `textScale` (text size, 1 = normal; scaled around x, y), `z`, `background` (`#rrggbb`: a box behind the text, the text's width and 8 pixels high, scaled with it; KUYRUK 182), `backgroundOpacity` (0-100, default 50), `backgroundPadding` (0-8 pixels around the text, default 1), `align` (`left` default, `center`, `right`: x is the text's left edge, centre or right edge, kept as the text changes; KUYRUK 183) |
| `button` | `width`, `height`, `text`, `procedure` (runs on the server with x, y, z, world, entity), `condition`, `textScale` (text size, scaled around the button's centre) |
| `image_button` | `width`, `height`, `image` (normal state), `hoverImage` (hover state), `procedure`, `condition`; without `hoverImage` (or with `hoverImage` naming the same file) the old layout: `image` holds the normal state above the hover state, twice the height. The editor canvas shows the hover state under the mouse, and plays a `.mcmeta` animation of the two textures |
| `toggle_button` | `width`, `height`, `image` (off), `hoverImage` (off, mouse over it), `onImage` (on), `onHoverImage` (on, mouse over it), `stateProcedure` (logic, read every frame on the client: on while true), `procedure` (click, on the server; usually flips what `stateProcedure` reads), `condition`. A missing texture falls back to the nearest one set; a texture with a `.mcmeta` animation plays |
| `text_field` | `width`, `height`, `text` (hint) |
| `checkbox` | `text`, `checked` |
| `image` | `image` (project PNG), `width`, `height` (default: the image size, one frame of an animation), `condition`, `z`. A vertical strip with a `.mcmeta` animation (or `animated`, with `frameTime` ticks per frame and `frameCount` frames) plays one frame at a time, in the game and on the editor canvas |
| `state_image` | KUYRUK 186: `width`, `height` (default 16), `states` (one or more `{ image, frame, condition }`: each state its own picture, a `.mcmeta` animation playing; `frame` shows only that square frame of a vertical strip, still), `stateProcedure` (number, read on the client: the state's index from 0, kept inside the list; with `stateValue` `percent` 0-100 spread evenly over the states), without it the first state whose `condition` (logic) holds, a state without one always qualifies, none: nothing drawn; `updateTicks` (read once every N ticks, default 0: every frame), `restartAnimation` (an animated state starts from its first frame when it becomes the shown one), `condition`, `z`; overlays too (a gauge of N pictures is one widget with a number `stateProcedure`, e.g. a fuel percentage with `stateValue` `percent`; the procedure may read the player, the world and its position). The editor lists the states with their previews, shows the chosen one (`previewState`, editor only) on the canvas and splits a strip into one state per frame |
| `bar` | Q516, GUI and overlays: `width` (default 80), `height` (default 8), `valueProcedure` (number; without one `value`, which the editor and `preview_gui` draw) and `maxProcedure` (number; without one `maximum`, default 100), `direction` it grows (`right` default, `left`, `up`, `down`), `color` of the filled part (default `#4caf50`) or `image` (project PNG of the full bar, cropped to the filled part, not squeezed; a `.mcmeta` animation plays), `background` and `backgroundOpacity` (the track over the whole bar, as a label's), `smooth` (glides to a new value in about a quarter of a second), `condition`, `z`. The value is kept between 0 and the maximum. The procedures are read every frame on the client; in a GUI one with a server-side block is computed by the menu every tick and sent only when it changes. An overlay has nothing sent by the server: such a procedure gives a build warning and the fixed number is shown (keep the number in a synced variable). In an overlay above entities the procedures get the entity it stands over and `smooth` is kept per entity. The recipe viewer's background leaves bars out |
| `slot` | `id` (inventory slot), `output` (no placing), `limit` (only this item), `allowed` (place filter: rows `{ "item": "etreco:ticket" }` or `{ "item": "#forge:battery" }`, an item id or an item tag, `#forge:` tags become `#c:` from 1.21; any row matches, with `limit` too; none: anything; it adds to `locked`/`lockCondition`: a locked slot takes nothing, and shift click only moves a stack into a slot that accepts it), `locked` (no placing or taking), `lockCondition` (logic procedure: locked while it is true), `filterCondition` (Q447: logic procedure with `itemstack`, `world`, `x`, `y`, `z`: the slot accepts an item only while it returns true, e.g. `item_burn_time > 0` for a fuel slot or `recipe_find` not empty for an input slot; it adds to `limit`/`allowed`, applies to players, shift click and, in a block's bound GUI, to hoppers and pipes through the block's insert rules; the client does not ask it, the server decides); x, y is the 18x18 frame |

`z` (image, state_image, bar, label; integer -99 to 99, default 0) is the drawing order: higher draws on top, list order among equal
ones. Above 0 draws over slots, items and buttons; 0 and below keeps the normal place (images under buttons and items,
labels under items). Overlays (HUD) draw in z order too; a `state_image` and a `bar` take part like an image.
`opacity` (0-100, default 100), `tint` (`#rrggbb`, `""` none) and `tintStrength` (0-100, default 100) on `image`,
`image_button`, `toggle_button` and `state_image` (Q273) fade or colour the picture: opacity scales the alpha of its
visible pixels, the tint is multiplied into their colour (shading kept, white changes nothing). Fully transparent
pixels stay empty. The filter is baked into the generated texture; 1.16.5 turns blending on for a see-through image.
Q275: on 1.21.1 and later an `image_button` looks hovered only under the mouse or with keyboard focus (vanilla also
lit it after a click, which leaves the button focused). `pressedImage` (`image_button`, `toggle_button` off) and
`onPressedImage` (`toggle_button` on, default `pressedImage`) show for 120 ms after a click; 1.16.5 ignores them. The
Problems panel warns when an image is drawn at a size that is not 1:1 or a whole multiple of one frame
(`guiImageScale`) and when a GUI image is larger than the GUI (`guiImageTooBig`).
Animated textures (Q229) play in the playback mode set in the texture editor (or `set_texture_animation mode`), stored
in the `.mcmeta`'s own `"mcedge": { "playback": ... }` section: `loop` (default), `hold_last`, `hold_first`,
`ping_pong`. A GUI `image` starts its animation as `animationStart` says: `open` (default, when the screen opens),
`always` (the game clock) or `procedure` (the `gui_image_restart` block, by the image's `name` or number; the first
frame until then). Toggle buttons play on the game clock, state images as `restartAnimation` says.
The overlay editor draws the game's own HUD (hotbar, XP bar, health, armor, hunger, crosshair) under the widgets at
vanilla's places on the 427x240 screen, as a guide only (Game HUD box in the side panel); it is not part of the element.
An old image with `overlay: true` and no `z` counts as 1.

Overlay widgets sit on a 427x240 canvas (`src/elements/overlayLayout.ts`, KUYRUK 170). On a screen of another size each
keeps its distance to the canvas point its `anchor` names (`top_left`, `top`, `top_right`, `left`, `center`, `right`,
`bottom_left`, `bottom`, `bottom_right`; unset: the overlay's `anchor` field, default `center`, the old placement). The
overlay's `scaleMode` sets how big a canvas pixel is: `gui` one GUI pixel (the player's GUI scale), `fixed` the GUI
scale in `fixedScale` whatever the player's setting, `fit` the canvas scaled to fill the screen by its narrower side.
The editor's Screen preview and the MCP tool `overlay_layout` place the widgets with the same rule.

Every GUI is a container menu with a screen (`src/generator/types/gui.ts`). Its slots use the inventory of the block
entity at the position it was opened for, the opening item's inventory, or a temporary container whose items go back
to the player on close. Buttons reach the server through vanilla's container button packet.

Session GUIs (Q205): `inventorySource: "session"` (default `block`) takes the slots from a shared server-side inventory
named by a text id instead (`inventorySize` slots, at least one past the highest slot id; extra slots are for
procedures). The procedure block `gui_open_session` opens the GUI for a player on a session id at the player's
position; players with the same id see and edit the same slots live, with no block (<Mod>GuiSessions,
`src/generator/guiSessions.ts`). Where block GUIs use x, y, z, procedures use `gui_session_id` (the session of the GUI
an entity has open) with the session blocks: `session_slot_item`, `session_set_slot_item`, `session_data_*` and
`session_set_data_*` (values kept with the session, like block data; the menu sends them to its player when they
change, so slot lock conditions and labels read them on the client too), `session_viewer_count` and
`gui_close_session` (closes it for everyone). A session menu runs `onOpen` on its first tick, once the player has it
open. When the last viewer closes, the session ends: `keepOnClose` slots are emptied and every other item goes to the
player who last added to its slot when online, else to the player closing it. A session GUI opened by a block or
`gui_open` works as an ordinary GUI.

Status bubbles (Q206, Q214, Q216, `src/generator/bubbles.ts`): a bubble is a `bubble` element designed like a small
overlay (guide: [Add a bubble](guide/en/05-bubbles.md)); its layout rules are `src/elements/bubbleLayout.ts`, shared by
the generator and the editor canvas. Fields: `background` (project PNG, "" = the built-in speech bubble),
`backgroundMode` (`plain` stretched, `nine_slice` with `sliceBorder` pixels kept at each edge), `icon` (any project
PNG), `iconSize`, `layout` (`center`: centred across, and between `padding` at the top and `tail` + `padding` at the
bottom; `free`: `iconX`, `iconY`), `caption` (`{text}` is replaced by the caption a procedure passes; without it a passed
caption replaces this one), `captionColor`, `captionShadow`, `captionScale` (1 = name-tag size), `width`, `height`
(bubble pixels; 32 pixels are 0.6 blocks at `scale` 1), `scale`, `offset` (extra blocks above the head), the show / hide
timing (Q228, below): `appear` / `disappear` with `appearTicks` / `disappearTicks` and `appearEasing` /
`disappearEasing`, `duration` (the active time) and `sound`. Images taller than wide whose height is a multiple of the
width are strips of square frames; the `<file>.png.mcmeta` gives the ticks per frame, its own frame list and times, and
its playback mode (Q229: `loop`, `hold_last`, `hold_first`, `ping_pong`, from the texture editor's Animation panel),
which the background and the icon play, in the game and in the editor (`interpolate` is ignored). A once mode counts
from when the bubble appeared.

Show / hide timing (Q228) is one general model, `src/elements/transitions.ts`, not bubble-only: an element has an
appear and a disappear transition and an active time. A transition has `effects` (any combination of `fade`, `scale`,
`slide_up`, `slide_down`; none = instant), a length in ticks (1-200) and an `easing` (`linear`, `ease_out`,
`ease_in_out`, `back` = overshoot and settle). Disappearing runs the appear curve backwards; `slide_up` moves up into
place when appearing and up and away when disappearing (`slide_down` the opposite), by half the bubble's height. The
active time (`duration`) is the ticks from showing until the disappear transition starts (the appear time counts);
0 = until cleared. The `bubble_show` block's duration overrides it (-1 = the bubble's own, 0 = until cleared), and
clearing a bubble (the clear block, a new bubble, the time running out) plays the disappear transition instead of
popping it out. Bubbles saved before Q228 (one `animation` of `pop` / `fade` / `none` over `animationTicks`) load as
the same look for appear and disappear. The build writes the timing into `bubbles.json` (`timing`) and one Java
helper, `<Mod>Transitions` (generated once per mod, with the frame lists of animated images), evaluates it for the
bubble renderer and the radial menu screen; the editor previews run the same rule.

The build writes no Java per bubble: every bubble element and the built-in bubble (`default`; a bubble element with
that id replaces it) become an entry of `assets/<modid>/bubbles.json` (`styles`), with their images copied to
`textures/bubble/<id>_background.png` and `<id>_icon.png`. Procedure blocks, all server side: `bubble_show` (field
`bubble` = bubble element id, "" the default; inputs `entity`, `caption`, `duration`: below 0 the bubble's own),
`player_bubble_clear` (`entity`), `player_bubble_icon` (`entity`; the icon id, or the bubble id for a bubble element,
"" none), and the older icon blocks `player_bubble_show` (`entity`, `icon`, `duration`, 0 or less = until cleared) and
`player_bubble_show_text` (plus `text`), which show the default bubble with `textures/bubbles/<icon>.png` as its icon
(file name = icon id, `[a-z0-9_]`; copied to the mod as it is, animated ones listed in `bubbles.json` `icons`).

<Mod>Bubbles reads `bubbles.json` from the mod jar on both sides, keeps one bubble per player (bubble, icon, caption) and
drops it when its time runs out, it is cleared, the player logs out or dies; each dimension's clients get the bubbles
of its players when they change and once a second. <Mod>BubbleRender draws any bubble from that data on every
engine: a camera-facing background (one quad or nine), icon and caption, the bubble's bottom 0.47 blocks over the
player's height when the name tag shows, else 0.05 (Q217), plus `offset`; hidden while the player sneaks or is
invisible; show and hide animations by client game time. Hooks: forge-1.16.5 RenderNameplateEvent, NeoForge
RenderLivingEvent.Post, Fabric a client mixin at the end of LivingEntityRenderer.render (1.21.5) / submit (26.3).

Holograms (Q288, `src/generator/holograms.ts`): a `hologram` element is lines of text, icons and item models floating
at a block or above an entity, designed with a live preview like a bubble; its layout rules are
`src/elements/hologramLayout.ts`, shared by the generator and the editor canvas. Fields: `lines` (rows: `kind` `text`,
`icon` or `item`; `text`; `icon`, a project PNG, a strip of square frames with a `.png.mcmeta` animates; `item`, an item
id drawn as its model like in an inventory slot; `size` in pixels for icons and items, a text line is 10), `textColor`,
`textShadow`, `textBackground` (a dim box like a name tag), `scale` (1: a pixel is a name tag's font pixel, 0.025
blocks), `facing` (`billboard` faces the camera, `vertical` turns toward it upright, `fixed` at `rotation` degrees, 0 read
from the south), `offset` (blocks of the bottom over the block's top or the entity's head), `viewDistance` (blocks), the
Q228 show / hide fields and `duration` (active time, 0 = until removed). Lines stack top to bottom, centred, 2 pixels
apart. Text lines get lang keys `hologram.<modid>.<id>.<line number>` so they can be translated. Items do not fade: they
show while the hologram is more than half visible.

The build writes no Java per hologram: every element becomes an entry of `assets/<modid>/holograms.json`, icons copied
to `textures/hologram/<id>_<line>.png`. Procedure blocks (category Holograms, all server side): `hologram_place` (field
`hologram`, registry `hologram_element`; inputs `name`, `x`, `y`, `z`, `duration`: -1 the hologram's own, 0 until
removed), `hologram_attach` (`name`, `entity`, `duration`; follows the entity and goes when it dies or leaves the
world), `hologram_set_line` (`name`, `line` 1 = top, `text`; a lang key shows its translation; any line becomes text)
and `hologram_remove` (`name`; plays the disappear transition). An empty name is the hologram's id; placing a name
again replaces it. <Mod>Holograms keeps the placed holograms by name on the server and sends each dimension's clients
its holograms when they change and once a second; <Mod>HologramRender draws them after the entities: forge-1.16.5
RenderWorldLastEvent, NeoForge 1.21.5 RenderLevelStageEvent (AFTER_ENTITIES), NeoForge 26.3 SubmitCustomGeometryEvent,
Fabric 1.21.5 WorldRenderEvents.AFTER_ENTITIES, Fabric 26.3 LevelRenderEvents.COLLECT_SUBMITS.

Terrain shapes (Q522, `src/generator/shapes.ts`): a `feature` element with a `shape` is a registered Feature of the mod,
not a definition: craters, spikes, blobs and scattered blocks with the curves of `src/elements/featureShape.ts`, which the
editor's cross-section draws too. The game lets a feature write one chunk around its own, so the feature runs once in every
chunk and paints only that chunk's part of every shape in reach; the shapes of a chunk come from the world seed, the chunk
and the element's id, their height from the generator's noise column. For that reason it is added to every biome and asks
the biome itself. A feature without a `shape` is generated from `featurexml` as before.

Ground of a dimension (Q522, `src/generator/hills.ts`): `terrainShape` `hills` (normal world type) replaces the overworld's
density by a plain or hilly ground at `terrainHeight`, without caves and aquifers. 1.21.1 and later get density functions
in the noise settings, 1.16.5 a chunk generator `<modid>:hills`. Empty: the overworld's shape, as before.

Toasts (Q289, `src/generator/toasts.ts`): a `toast` element is a small notification in a corner of the screen, designed
with a live preview like a bubble; its box rule is `src/elements/toastLayout.ts`, shared by the generator and the editor
canvas. Fields: `title`, `text` (multiline, one row per line), `icon` (a project PNG, a strip of square frames with a
`.png.mcmeta` animates) and `iconSize`, `titleColor`, `textColor`, `backgroundColor`, `backgroundOpacity` (%),
`borderColor`, `width` (the least width in GUI pixels; a longer line widens the box), `corner` (`top_left`, `top_right`,
`bottom_left`, `bottom_right`), `margin` (pixels from the edges), the Q228 show / hide fields, `duration` (active time in
ticks) and `sound` (played to the player, a UI sound). The icon sits left, the title and text rows beside it, both
centred in the box's height, 6 pixels padding; toasts shown at once stack away from their corner, 2 pixels apart. The
title and text get lang keys `toast.<modid>.<id>.title` / `.text`.

The build writes no Java per toast: every element becomes an entry of `assets/<modid>/toasts.json`, its icon copied to
`textures/toast/<id>_icon.png`. Procedure blocks (category Toasts, server side): `toast_show` (field `toast`, registry
`toast_element`; inputs `entity`, `title`, `text`) and `toast_show_all` (`title`, `text`; every player on the server). A
passed title or text fills the designed `{title}` / `{text}`, or replaces the designed one when it has none; empty keeps
the designed one. <Mod>Toasts sends the ToastShow packet (toast id, title, text) to each player; <Mod>ToastRender (client)
fills the texts, plays the sound and draws the toasts on the HUD: forge-1.16.5 RenderGameOverlayEvent.Post (ALL),
NeoForge RenderGuiEvent.Post, Fabric 1.21.5 HudRenderCallback, Fabric 26.3 HudElementRegistry.addLast.

World map (Q518, `src/generator/worldMap.ts`, `worldMapPainter.ts`, `worldMapClient.ts`, guide:
[World map](guide/en/14-world-map.md)): a `world_map` element (at most one) gives the mod a minimap, a large map on a key and
waypoints; its place, edge and zoom rules are `src/elements/worldMapLayout.ts`, shared with the editor's preview, and the texts of
the map screen are `config/world-map.json` (lang keys `map.<modid>.<key>`). Nothing is generated without the element or its blocks.
- Server (`procedures/WorldMap`): all waypoints are in the overworld's saved data `<modid>_world_map`: per player at most 64
  own and 64 given ones, 128 for everyone, which of those a player hid, and the last death. The list goes to the client whole
  when it changes. The client asks (`add`, `edit`, `delete`, `hide`, `click`); each request is checked again on the server, 20 a second.
- Picture (`WorldMapPainter`, no Minecraft types; `WorldMapColumns` reads a loaded chunk): the block's map colour, water by its
  depth, a column brighter or darker than the one north of it. `dimensionType().hasCeiling()` chooses the layer around the
  player (16 blocks high, each kept as a map of its own) instead of the surface; no dimension is known by name.
- Client (`WorldMapTiles`): tiles of 256 x 256 blocks, at most 4 chunks or 1 ms of painting a tick, 2 uploads a frame,
  128 tiles kept; saved off the game thread under `<game folder>/<modid>/map/<world id>/<dimension>/`.
- Large map (Q533): names never touch (`WorldMapPainter.labelSides`: under the marker, else over, right, left, else none until
  the mouse is on it); the help line breaks into as many lines as it needs.

Seatable blocks (Q225, `src/generator/seats.ts`, guide: [Seatable blocks](guide/en/06-seats.md)): the Seat group of the block's Extra settings page.
`seatable` turns it on; `seats` lists the seat points, `x`, `y`, `z` in block pixels from the north-west bottom corner
(16 = one block) for the block facing north (its model unturned) and `yaw` in degrees from the block's front (0 looks out
of the north face, 90 east), and `pose`: `sit`, or `lie` (the player lies on its back, head along the yaw, the middle of
the body on the point: feet `LIE_HALF` 0.85 blocks behind it, `LIE_LIFT` 0.125 above the surface; a pose only, no bed,
sleep or night skipping); a block with a `facing` property turns its seats with it, as its model and boxes. Points
may lie outside 0..16 so a block spanning several cells (Q226) can seat players in its other cells. `seatHeightMode`
`auto` sits each seat on the top of the block's boxes under it (`boundingBoxes` of a plain block, 8 for slabs and
stairs, 16 otherwise), `manual` uses its `y`. `seatEmptyHand` (default on) leaves clicks with an item in hand to the
item; `seatDismount` is where the player stands up: `top` of the block, `front` (the block in front of the seat on the
block's floor, `top` when blocked) or `back` (where they stood). Shared rules: `src/elements/seats.ts` (generator and
editor preview). The editor's preview draws the block with a sitting player figure on every seat; a click on a top
surface adds a seat, dragging moves it, its arrow (or R) turns it, Delete removes it.

The build writes no Java per block: every seatable block becomes an entry of `data/<modid>/seats.json` (seats in blocks
`[x, y, z, yaw, lying 1/0]`, `emptyHand`, `dismount`, and `cells` for a multi-block). `<Mod>Seats` (package `seat`) reads it from the mod jar and listens to right
clicks on blocks (forge-1.16.5 and NeoForge PlayerInteractEvent.RightClickBlock, Fabric UseBlockCallback): with the main
hand, not sneaking and not riding, the player sits on the free seat nearest the click; a taken seat refuses, and so does one whose room overlaps a rider
that lies or would lie (a lying body takes `LIE_REACH` 0.75 blocks either way along its yaw, any rider `SEAT_ROOM` 0.3
across), so a sofa's lying spot and the sitting spots under it are not used at once. The seat is
`<Mod>Seats.Seat` (entity `<modid>:mcedge_seat`, invisible, no renderer output) at the seat surface; the
player's feet are 0.6 blocks below it (`SIT_DROP`) and it faces the seat's yaw. Sneaking stands up (vanilla); the seat
removes itself when nobody sits on it or the block is broken or replaced. A seated mob and its seat are saved together
and still sit after a restart; a player who left the game seated comes back standing (Q495, check
`node tools/codegen-test/q495-seat-restart-check.ts`). Procedure blocks: `entity_sit_on_block`
(`entity`, `x`, `y`, `z`; a seat block's free seat nearest the entity, any other block on the top of its shape),
`entity_is_sitting` (`entity`), `entity_stand_up` (`entity`). There is no sit/stand trigger yet. A lying seat
(synced to clients) places its rider itself (`positionRider`) and, on each client, gives it the sleeping pose with body
and head along the seat after the rider's own tick picked a pose; Forge and NeoForge keep its legs straight through
`shouldRiderSit`, Fabric through a client mixin (`SeatLyingMixin` on `HumanoidMobRenderer.extractHumanoidRenderState`).

Radial menus (Q227, `src/generator/radial.ts`, guide: [Radial menus and runtime images](guide/en/07-radial-menus.md)): a
`radial_menu` element, independent of any one use. Shared layout rules (slice angles, the slice under the mouse, the
slice shape, colours) are `src/elements/radialLayout.ts`, used by the generator and the editor's preview.
Menu fields: `openKey` (key name, `NONE` = procedures only), `openMode` (`hold`: releasing the key chooses; `toggle`),
`keyName`; `size`, `hole` (percent of the radius), `gap` (pixels between slices), `sliceColor` / `hoverColor` /
`disabledColor` at `sliceOpacity`, optional `sliceImage` / `hoverImage` / `disabledImage` (`sliceImageSize`);
`background` (`backgroundMode` `plain` or `nine_slice` with `sliceBorder`, `backgroundPadding`); `title`, `showLabel`,
`showDescription`, `centerIcon`, `textColor`, the opening transition (`appear`, `appearTicks`, `appearEasing`: the
show / hide timing model of the bubble, `src/elements/transitions.ts`; the wheel closes at once, so it has no
disappear), and animated slice icons play their playback mode (Q229). `tabs` (1-9):
`id`, `label`, `source` `list` with `slices` (at most 12: `id`, `label`, `description`, `iconKind` `texture` / `item` /
`none` with `icon` or `item`, `action`, `condition` (a logic procedure) and `conditionMode` `hidden` / `disabled`), or
`source` `folder` with `folder` and `pageSize` (2-12) and one action for all its files. Actions: `none`, `command`
(`command`, run as the player with their own permissions; `{id}` = the slice id), `procedure` (dependencies `entity`,
`world`, `x`, `y`, `z`, `menu`, `tab`, `slice`), `menu`, `gui`, `bubble` (`bubble`, `caption`, `duration`),
`image_bubble` (`image` = `folder/name`, or the chosen file of a folder tab).

The build writes no Java per menu: menus become `assets/<modid>/radial_menus.json` and one white slice image per shape
(`textures/radial/sector_<hole>_<gap>_<n>.png`, turned and tinted per slice). `RadialMenus` (server) opens a menu with the
states of its slices for that player (procedure overrides, else the condition), checks a chosen slice again (at most one
choice every 4 ticks), runs its action and calls the `radial_slice_chosen` global trigger; `RadialMenusClient` registers
the keys and asks the server to open; `RadialMenuScreen` draws every menu (tabs by mouse wheel, arrows or number keys,
pages for big folders). `RuntimeImages` loads `config/<modid>/<folder>/` (PNG, GIF decoded into a strip of square
frames; names `[a-z0-9_]{1,32}`, regular files only, at most 64 files of 1 MiB, 1024 pixels a side, 32 frames) when the
server starts and on `/<modid> reload` (permission 2), and sends them to players on join and reload; clients register
them as textures and as bubble icons `img:<folder>/<name>`. Procedure blocks: `radial_open`, `radial_close`,
`radial_set_slice` (state `default`, `shown`, `hidden`, `disabled`), `runtime_image_bubble` (`image`, `caption`,
`duration`); global trigger `radial_slice_chosen`.

Multi-blocks (Q226, `src/generator/multiBlock.ts`, shared rules `src/elements/multiBlock.ts`): `multiBlock` (Spans several blocks, Extra settings page) lets a plain block (no base; no facing or `rotationMode` 1/3 without pitch) span every cell its added
boxes cover: boxes may go below 0 and above 16 (a 2x3 sofa is x -16..16, z -16..32). Cells are whole blocks from the
placed block (the origin), for the block facing north, origin first; at most 64. The block gets a `part` state property
(0 = the origin, which draws the model; the others use `<id>_part`, an empty model with the block's particle texture)
and extends the generated `<Mod>MultiBlock` (package `block`), which holds the rules for every such block: the origin
fits only when every other cell is inside the world and replaceable (`canSurvive`, which block items check), the origin
places its parts when it is placed (`onPlace`: by a player, a command or a procedure; flags 2|16 so the half-placed
block does not see itself broken), a part whose block is no longer whole (any cell missing, turned or another part)
turns to air (`updateShape`), so breaking any part removes all of them; only part 0 has loot (`block_state_property`
`part=0`), and the origin dropping when its neighbour part goes gives one drop whichever part was broken (as vanilla doors);
in creative, breaking another part removes the origin first without drops. Pistons cannot move it (push reaction
`BLOCK`). Each part's outline and collision is the block's boxes cut to its cell, turned with the facing; cells turn the
same way (a quarter clockwise turns `[x, z]` into `[-z, x]`). Seats (Q225) keep one list for the whole block in the
origin's pixels; seats.json carries the cells, so a click on any part seats on the whole block. Waterlogging and
gravity are off for a multi-block (warned). The editor's preview on the Bounding boxes page outlines the cells over the
model, the Seat page's preview shows them too. JSON models with element rotations newer versions allow (any angle,
`{"x", "y", "z"}`) are written for 1.16.5 and 1.21.5 with whole quarter turns about y baked in and the rest on one axis
snapped to 22.5 degree steps (warned); 26.x keeps them.

Block scale (Q297, shared rules `src/elements/blockScale.ts`, used by the generator and the editor's preview): `scaleX`,
`scaleY`, `scaleZ` (0.0625 to 8, default 1; `scaleLinked` only links the editor's three inputs) shrink or grow a plain
block drawn as a full cube (render type 10, 11 or the tinted 110) or with a project model (render type 2, JSON, or 3,
OBJ) about the bottom centre of its cell (8, 0, 8 pixels),
so a shrunk model stays on the floor. `scaledBlock(block)` scales the bounding boxes, the state rows' boxes and the stored
seats (an automatic seat height follows the scaled boxes), so collision, outline, seats and the cells of a multi-block
all match the drawn model. The shared project model stays as it is: a JSON model's block model carries its own scaled
copy of the elements (`scaleModelElements`; corners and turn origins scale, UVs stay; a turned element whose turn plane
is scaled unevenly is warned, as are corners past -16..32, which the game refuses), and an OBJ model gets a scaled copy
of its geometry, `custom/<name>_scaled_<x>_<y>_<z>.obj` (`scaleObjText`; normals follow the inverse scale), that every
loader reads like the shared one. A full cube keeps its vanilla parent (`cube`, `cube_all`, `leaves`) and textures and
gets one scaled element: every face keeps its texture variable (and the leaves' tint index 0) and the whole texture (uv
0..16, so the texture shrinks or stretches like a scaled JSON model's rather than being cropped), and a face culls only
while it still lies on the cell's edge; a scaled cube no longer hides its neighbours' faces (`noOcclusion`). The other
built-in models (cross, crop, grass block, potted plant), Java models and blocks with a base keep their size: their scale
is ignored with a warning, and the editor's scale row says so.

Slot events (Q203): `onSlotChanged` runs on the server once each time the stack in one of the GUI's slots changes
while the screen is open, with the usual GUI dependencies plus `slot` (the slot id; `dep_number` "slot"); a session
GUI's procedure reads its session with `gui_session_id`. The menu compares its slots with the stacks last seen in the
backing container on every broadcast (each tick and after each click), so clicks, shift clicks, procedure writes and
hoppers or other automation on the block all count, and a change that comes back to the same stack before the next
broadcast does not. The menus of one container share what they have seen, so a change runs the procedure once however
many players have the GUI open. Slots the procedure itself changes count as seen and do not run it again. There is no
per-slot field: branch on `slot`.

### Creative tab order

A `creative_tab` element's `order` (field type `tab_order`, `src/elements/tabOrder.ts`) lists the mod elements in the
tab in order: `{ "kind": "element", "type": "item", "id": "ruby" }`, titled sections `{ "kind": "section", "title": "Ores" }`,
spacers `{ "kind": "spacer", "slots": 2 }` (no `slots`: to the end of the row) and section ends `{ "kind": "end" }`
(KUYRUK 172): a section holds the rows after it up to the next section or its end; rows after an end stand outside
sections (on 1.16.5 they start a new row), and an end that closes no section is dropped. The members are the elements whose
`creativeTabs` name the tab; the order only arranges them, so one that leaves the tab drops out and a new one comes last.
Every engine writes the order (1.16.5 `fillItemList`, 1.20+ `displayItems`). A section starts a new row and a spacer
leaves empty slots on 1.16.5 only, since newer tabs cannot show empty slots. MCP: `read_tab_order`, `write_tab_order`.

### Block extra settings and scale

A block's Extra settings page holds, in order: Scale, Spans several blocks (`multiBlock`), Multiblock structure, Seat, Advanced, then under one
"Block features" heading Ticking, Redstone, Light, Bonemeal, Flammability, Energy storage and Fluid tank, then the
integration groups. Every group starts collapsed. The page replaces the former Seat, Advanced properties and Energy and
fluid storage pages; field keys and `mcreator` mappings are unchanged. Scale (Q297): `scaleX`, `scaleY`, `scaleZ`
(number, default 1, 0.0625 to 8) and `scaleLinked` (boolean, default true: the editor sets all three axes together;
a tool that writes the fields sets each one). The scale applies to the model, boxes, seats and multi-block footprint
around the bottom centre of the cell. The editor's 3D preview draws the scaled model with a one-block reference cube
beside it (toggle).

### Multiblock structures (Q441)

A plain block (no base) becomes the controller of a structure with `structureController` (Extra settings page, group
Multiblock structure); `structurePattern` (field type `structure_pattern`, shared rules `src/elements/structurePattern.ts`,
generator `src/generator/structures.ts`) is its shape. `layers` go bottom to top; each layer is rows from north to south,
each row a string from west to east, as seen from above. `legend` maps one character to a block id, a `#tag`,
`controller` (exactly one cell) or `any`; a space is any block and `minecraft:air` must be air. Up to 16 on each side.
Problems (`patternShape`, `patternLegendKey`, `patternKey`, `patternController`, `patternEmpty`) are validation errors.

The controller's block entity checks the shape on its first tick and then every 10 ticks, in all four horizontal turns
(a quarter clockwise turns `[x, z]` into `[-z, x]`); it checks the cached turn first, leaves the state alone while a
cell is in an unloaded chunk, saves only the turn (`structure_turn`) and works the members out from it. Formed, it sets
the `formed` block-state property (`true`/`false`, added to the controller and to every mod block the legend names by
id), so a state override row (`states`, with the Q440 per-state glow) gives the formed look. Breaking a member or the
controller unforms it at once. Members (mod blocks named by id; vanilla blocks and tags are only checked) get a block
entity that links to the controller (`structure_link`) and forward to it: a right-click opens the controller's GUI or
runs its right-click trigger, item and fluid access (hoppers, pipes) and energy reach the controller's storage
(NeoForge capabilities registered ahead of the member's own, Fabric Transfer API and Team Reborn Energy, Forge 1.16.5
`getCapability`). Procedures: `structure_formed(x, y, z)` (a controller or a member) and `structure_members(x, y, z)`
(member cells, air cells left out; 0 unformed). Runtime check: `tools/codegen-test/q441-multiblock-check.ts --run`.

### Items that store energy and charging stations (Q434)

A tool's `usageCount` (Durability) of 0 makes it unbreakable (Q448), like an item without durability: 1.16.5 reads 0 uses as not damageable;
the modern engines would make a tool that breaks at its first use, so the generator adds the `unbreakable` component there.

`item` and `tool` have an Energy storage group (item: Inventory and more page; tool: Properties page): `hasEnergyStorage`
(boolean), then, while it is on, `energyCapacity` (default 10000), `energyMaxReceive` and `energyMaxExtract` (the most one
call moves in or out, default 500), `energyShowBar` (default on: a charge bar like a durability bar under the item and an
"Energy: stored / capacity" tooltip line, English and Turkish in `config/item-energy.json`) and `energyBarColor` (default
#d93a2b, shown while the bar is on). The bar replaces the durability bar of an item that also has durability. An energy
item is one stack. Every engine keeps the amount where its energy API reads it and registers the item with that API, so
chargers and machines of other mods fill and drain it: Forge 1.16.5 the `Energy` int of the stack's NBT and
`CapabilityEnergy`; NeoForge a data component `<mod>:energy` with `Capabilities.EnergyStorage.ITEM` (1.21.5,
`ComponentEnergyStorage`) or `Capabilities.Energy.ITEM` (26.3, `ItemAccessEnergyHandler`); Fabric Team Reborn Energy's own
component with `EnergyStorage.ITEM` and `SimpleEnergyItem`. A block with energy storage and an inventory (`hasInventory`)
can be a charging station: `energyChargeSlot` (the inventory slot, -1 off) and `energyChargeRate` (most energy per tick)
fill the item in that slot through its energy API with the same move as the Q401 transfer, so the block's own max output
limits it too. Procedure blocks (category `items`): `item_energy` (field `what`: stored or capacity), `item_energy_receive`
and `item_energy_extract` (both give the amount that moved). Check: `node tools/codegen-test/q434-item-energy-check.ts`
(`--run <engine>...` also runs a dedicated server per engine).

### Optional mod integrations

An integration is a data file, `config/integrations/<id>.json`: the other mod per engine (`modId`, `version`, Maven
`repositories`, `gradle` lines as written) and the fields it adds, a group per element type, shown on an Integrations
page (a block shows them on its Extra settings page). A project turns it on in mod settings (`mod.integrations: [{ "id", "required" }]`); the generator then adds the
other mod to `build.gradle` and to the metadata as an optional or required dependency, and the integration's code
(`src/generator/integrations/`). The fields stay hidden while it is off. MCP: `list_integrations`, `set_integration`.

`recipe_viewer` (JEI on Forge and NeoForge, REI on Fabric): a block with `rvCategory` gets a recipe category titled
`rvTitle` (default: its name), the block and `rvCatalysts` as crafting stations, and `rvRecipes` (`inputs` and
`outputs` as `{ item, count }`, `time` in ticks, `energy` in FE) as its recipes.

Q353: a machine whose block has a GUI (`guiBoundTo`) shows its recipes in that GUI: the GUI's background (panel,
slot frames, images; no labels or controls) cropped 4 px around the recipe slots and progress widgets, baked to
`textures/gui/recipe_viewer/<block>.png`; the stacks in the GUI's own slots; its percent state images (`stateValue`
"percent") animated from the first state to the last over the recipe's `time` (200 ticks when 0) with the GUI screen's
draw code (JEI: `IGuiHelper.createTickTimer`; REI: the game clock). Slots by role in slot id order: outputs are the
slots marked `output`, else the block's `inventoryOutSlotIDs`; inputs are the block's `inventoryInSlotIDs` among the
other slots, else all of them; locked slots are never used. A machine with a recipe needing more slots than that keeps
the plain page (`src/generator/integrations/recipeViewer.ts`).

### Living entities

`mobModelName` is a built-in model (Biped, Chicken, Cod, Cow, Creeper, Ghast, Ocelot, Pig, Piglin, Salmon, Silverfish,
Slime, Spider, Villager, Witch) or a project model: `models/<name>.java` (a Blockbench "Modded Entity" Java export,
Mojang or MCP names, any version) or `models/<name>.bbmodel`. MCEdge reads the model's parts and writes the Java model
for each engine itself (`src/generator/mob/models.ts`), so one file works on every version. Render layers (`modelLayers`)
draw the entity's model or another project model with their own texture. Animations (`animations.animation`) name an
animation of the model by its full name (`RubyBeastAnimation.WALK`, `animation.beast.walk`) or its last part
(`walk`); Blockbench animation exports in any `models/*.java` file count. MCEdge plays them with its own keyframe
sampler (`<Mod>Animator`), also on 1.16.5. A row with a `blendTime` comes in and leaves softly, one with `takesOver` replaces
the rows above on the bones it moves; the blocks `entity_animation_*` play animations from procedures (Q517,
`src/generator/mob/animations.ts`). AI goals (`aixml`) are the `ai_*` blocks (category "ai") under the start
block, highest priority first; an empty program keeps the default goals. `ai_work` is a job written as procedures: a start condition (`condition`), a `procedure` run every tick while the goal is active, and a keep-going condition (`continueCondition`, the start condition when empty). `ai_stay_near_home` (`radius`, `speed`; no conditions) keeps the mob near
the block where it first spawned, saved with the mob (`McedgeHome`): outside the radius it walks back, and `ai_wander` / `ai_wander_avoid_water`
stay inside (the vanilla home restriction; `ai_fly_random` picks its targets without it, so a flying mob only turns back). Check:
`node tools/codegen-test/q496-stay-near-home-check.ts`. MCP: `entity_models`, `write_ai_goals`.

Resources > Import entity model (also a button on the Models tab, MCP `import_resources` with `entity: true`) keeps a
`.bbmodel` as `models/<name>.bbmodel` (it is not converted to a JSON block model) and puts its textures in
`textures/entity` (the first as `<name>.png`; an existing file is kept). `textures/entity` is always in the texture
import menu. Per-face UV of a `.bbmodel` cube (`box_uv` off) reaches the ModelParts on 1.21.5 and 26.3; on 1.16.5 model
parts cannot take it, so those cubes use their box UV and the build warns. `translucentRender` draws the entity with
the translucent render type (glass). With `ridable` on, the Behaviour page shows a 3D seat preview beside the fields:
the model, the hit box, and a seated player dummy at each `seats` row (the driver row is marked).

### Machine recipes (Q438)

A `machine_recipe` element is one recipe of a machine you make: `machine` (an id such as `grinder`), `inputs` (items or
`#tags`, each with a count), `outputs` (items with a count and a `chance` in percent), `time` in ticks and an optional
energy cost (`usesEnergy`, then `energy`). It writes `data/<mod>/recipe(s)/<id>.json` of the recipe type `<mod>:machine`
and, once on every engine, `<package>/procedures/MachineRecipes.java`: the recipe type, its serializer (Gson and
`PacketBuffer` on 1.16.5, codecs on 1.21.5 and 26.3) and a lookup, so the recipes come from datapacks and reload with
`/reload`. Procedures read them with `recipe_find` (the output stack of a machine and up to two input stacks, in either
order), `recipe_find_output` (the second output and others, by index and a chance roll) and `recipe_find_number` (time,
energy, number of outputs, how many of each input one run uses); `smelting_result` and `item_burn_time` are the vanilla
furnace and fuel values. Recipe viewer (JEI / REI): a block with a recipe-viewer category lists the machine recipes of
its `machine` id with plain item inputs; a recipe with a tag input is left out and the build warns, because the viewer
pages take items only.

### Project block and item models

A `model` field (block `customModelName` with model type JSON or OBJ, item and tool `model`, shield `blockingModel`,
plant `model`, armor `*ItemCustomModelName` with item model type JSON or OBJ) names a built-in shape or a project model:
`models/<name>.json` (a Java block/item model; a `models/<name>.bbmodel` not imported yet is converted on build) or
`models/<name>.obj` with its `.mtl`. It is written once to `assets/<modid>/models/custom/<name>.json` and the element's
own models use it as their parent, so blockstate rotations, display transforms and the item model keep working; the
block's bounding boxes and transparency fields apply as for built-in shapes (custom shapes never hide their
neighbours' faces). Textures the model names are copied: project files (`models/`, `textures/`, by path or file name)
go to `textures/block/...`, vanilla references stay. OBJ models use NeoForge's `neoforge:obj` and Forge 1.16.5's
`forge:obj` loader; Fabric has none, so MCEdge generates `<Mod>ObjModels`, a model loading plugin that bakes the same
.obj file into quads (materials become texture slots `m0`, `m1`, ... named by the .mtl's `map_Kd`). Code:
`src/generator/models.ts`.

Java models (`models/<name>.java`, Blockbench "Modded Entity") on blocks, items and tools (`src/generator/javaModels.ts`):
a block with model type 4 gets a block entity and a block entity renderer drawing the model with the block texture,
turned to its facing, with `animations` (animation name, speed, play condition) played by `<Mod>Animator`; its block
item and Java model items and tools (also a shield's blocking model) are drawn by an item renderer with their texture:
an ItemStackTileEntityRenderer on 1.16.5, a `minecraft:special` item model renderer on 1.21.5 and 26.3 (registered
through NeoForge's event, on Fabric through a client mixin).

Worn armor models (`helmetModelName`, ...) are `models/<name>.java` or `.bbmodel` entity models: the parts named by
`helmetModelPart`, `bodyModelPart`, `armsModelPartL/R`, `leggingsModelPartL/R`, `bootsModelPartL/R` are attached to the
wearer's head, body, arms and legs (taking their pose) and drawn with `*ModelTexture` (else the armor texture),
translucent when `*Translucency` is set. 1.16.5 returns them from the item's `getArmorModel`; NeoForge draws them from
a render layer on humanoid renderers, Fabric from an `ArmorRenderer` (`src/generator/wornModels.ts`). MCP:
`list_resources` gives each model's kind and the element fields using it.

Vehicles (Q369, Q406, `src/generator/mob/vehicle.ts`, `src/generator/vehicles.ts`): a `ridable` living entity with
`vehicle` on. `seats` rows (`x` right, `y` up, `z` forward, in blocks from the feet; `exit` auto/left/right/front/back)
are seat slots kept per rider: a click boards the free seat nearest the clicked point (else the one looked at), any
other boarding (`/ride`, summoned passengers, procedures) the first free seat; riding past the last seat is refused
also when forced (`couldAcceptPassenger` on 1.21.5+, the mount event on Forge 1.16.5); a rider keeps its seat when
others get out (saved as `McedgeSeats`), and the seat's `exit` side is where it gets out (the opposite side when
blocked). Only a player in seat 1 steers; mobs never do. Riders face the vehicle's yaw. The hull is a row of boxes:
`hullBoxes` (`x`, bottom `y`, `z`, `width`, `height`), else boxes of the hitbox's size along `modelLength`. The boxes
are part entities (NeoForge `PartEntity`, Forge 1.16.5 `PartEntity`; Fabric has none, so they are plain entities that
two mixins add to `Level.getEntities` and `ServerLevel.getEntityOrPart`, as the game does for the ender dragon): a
click or hit on a box goes to the vehicle, players and mobs stand on them, the vehicle and its riders pass through
them, and the vehicle stops when a box would enter a wall. The renderer culls by a box around the whole model (hull,
seats, the project model's parts), not the hitbox. Placed from its spawn egg the vehicle faces the way the player looks
and moves forward until its hull clears the player. `breaksIntoItem` drops the spawn egg (and its inventory) instead
of dying (nothing in creative); a rider cannot hurt its own vehicle. `showVehicleHealth` shows its hearts instead of
the rider's food bar; `hideRidersInFirstPerson` hides the other riders from a rider in first person (a client mixin on
`EntityRenderDispatcher.shouldRender`, the living render event on Forge 1.16.5). The seat procedure blocks
`entity_seat_of`, `entity_vehicle_driver`, `entity_switch_seat` and `entity_board_seat` (seat numbers from 1, the
driver's) call `<Mod>Vehicles` (package `entity`); on other mounts they use the passenger list.

Driving (Q409, `driveMembers` in `src/generator/mob/vehicle.ts`): `vehicleMovement` is `land` (the ground physics of
a mob), `boat` (floats with the water 0.3 blocks over its feet, `waterSpeed` blocks a second, does not move on land) or
`hover` (Q484: `flightSpeed`, `climbSpeed`; drives like `land` but in the air, turning on the spot: the jump key rises,
the sneak key sinks, without them it keeps its height; in the air sneak does not dismount (mount event on NeoForge and
Forge, a `Player.wantsToStopRiding` mixin on Fabric) and it gets the driver out only on the ground; climbing and
speeding up burn fuel, an empty tank sinks slowly), or `plane` (`flightSpeed`, `stallSpeed`; a project stored before Q409 with the `flight` checkbox loads as `plane`,
`upgradeVehicleMovement` in `src/elements/model.ts`). The forward key (with `canControlForward`; always for a plane)
builds the speed up over `acceleration` seconds, the backward key brakes over `braking` seconds and then reverses at
`reverseSpeed` % of the top speed (not a plane); without a key the vehicle rolls out four times slower. `steering`
`look` turns toward the driver's look, `keys` by the left and right keys (reversed when driving backward); both at most
`turnRate` degrees a tick at full speed and less when slower (a standing vehicle does not turn; a plane on the ground
turns with its taxi speed over the stall speed, in the air at the full rate). Vehicles never strafe. Water deeper than
`maxWaterDepth` floods a land vehicle's or a plane's engine: no thrust, no fuel burnt, and the driver sees
`vehicle.<modid>.flooded` (text in `config/vehicle.json`) above the hotbar every two seconds. Fuel is burnt only for
thrust; whether the last thrust found none is synced, so the driver's client stops too. The server moves the vehicle
in `travel`; the driver's own client moves it too in `aiStep` (counting as the authoritative side during that move,
so the game's move rules apply) and keeps its own place and facing while the server's copy, which trails it by the
ping, is within 3 blocks plus 12 ticks of motion; farther apart the server's position wins (26.3: the entity's
interpolation handler; 1.21.5: its `InterpolationHandler`; 1.16.5: `lerpTo`). `bankAngle` leans the model into turns,
up to that angle at the full turn rate (a plane only in the air): the client smooths it, the renderer rolls the model
about the middle of the hitbox. The editor shows a `kmh` field's value in km/h (`src/elements/speed.ts`: a movement
speed attribute settles at attribute / (1 - 0.6 x 0.91) blocks a tick on ordinary ground).

Fuel, readings, camera, range and engine sound (Q410). A vehicle with a `fuel` list has a tank of `fuelTank` seconds
(default 600): a right click with a fuel item loads it, also when the vehicle has a bound GUI (a sneaking click opens
the GUI); a tank that already holds fuel refuses an item that would overfill it and the player sees
`vehicle.<modid>.tank_full` (`config/vehicle.json`); an empty tank always takes one item, and the inventory is still
burnt from when the tank runs dry. The fuel left is synced to clients when it changes by a second or runs out. Every
vehicle implements `<Mod>Vehicles.Driven` (fuel, tank, speed, camera distance) and keeps its speed in km/h on both
sides (this tick's move, smoothed). Procedure blocks (both sides, so overlays can use them; the entity may be the
vehicle or a rider): `entity_vehicle_fuel` (`unit` percent, seconds or ticks), `entity_vehicle_fuel_step` (0 to
`steps`, 0 only when empty: an overlay `state_image`'s number procedure), `entity_vehicle_has_fuel`,
`entity_speed_kmh` (any entity: its own speed when it rides no vehicle), `entity_is_driver`, with `entity_seat_of`
from Q406. A vehicle HUD is an overlay of labels with text procedures built from these and a gauge `state_image`; no
Java or hand-copied files. `cameraDistance` (blocks, 0 the game's 4) keeps the riders' third-person camera that far
back: 26.3 through the vehicle's `camera_distance` attribute (the game takes the larger of player and vehicle),
NeoForge 1.21.5 `CalculateDetachedCameraDistanceEvent`, Fabric 1.21.5 a client mixin on `Camera.getMaxZoom`, Forge
1.16.5 the `CameraSetup` event moving the camera back the rest of the way by its collision-checked zoom (SRG names via
`ObfuscationReflectionHelper`; skipped when a wall already held the camera closer). `trackingRange` stays the
client tracking range; a plane vehicle left at the default 64 gets 160 (10 chunks). `engineSound` plays a client loop
(`<Mod>EngineSounds`, `client` package) while the vehicle has a driver, pitch 0.7 to 1.5 and louder with the speed
share of the top speed, dying down a second after the driver leaves.

Towing (Q412). Any vehicle can tow (`canTow`) and any vehicle can be towed (`canBeTowed`), or both (a trailer that pulls
the next one: a road train). Hitch points are in blocks from the feet like seats (X right, Y up, Z forward):
`towHitchX/Y/Z` on the tower, `trailerHitchX/Y/Z` on the trailer; a Z of 0 means just past the end of the hull (the hull
boxes, seats and hitbox), behind the tower and in front of the trailer. `towableEntities` lists the entity types or
#tags a tower takes (empty: every vehicle that can be towed); a tower pulls one trailer. A player clicking a trailer with
its `hitchItem` (default `minecraft:tripwire_hook`, not used up; empty: procedures only) hitches it to the nearest
vehicle whose free tow hitch is within `hitchReach` blocks (default 3) of the trailer hitch, and a second click lets it
go; the player sees `vehicle.<modid>.hitched` / `unhitched` / `no_tower` (`config/vehicle.json`). The front of a chain
moves its trailers right after its own move, on the server and on its driver's own client: each trailer turns toward the
tower's hitch, pivoting about its feet (so it swings into turns and straightens behind), and moves so the two hitches
meet, colliding with blocks and stepping up; its own gravity (or floating) still acts, its riders do not steer it. A
trailer comes loose when it would have to move further than the reach in one tick (the tower teleported) or is left
behind by more than the reach (stuck at a wall), and when its tower dies or is removed. The trailer keeps the link: its
tower's UUID is saved as `McedgeTower` and the tower is found again after loading (given up after five seconds when it
does not load); the tower's entity id is synced so clients know both ends. A tower and its trailer do not collide with
or push each other. Procedure blocks (`<Mod>Vehicles`): `entity_hitch_trailer` (refuses a tower that cannot tow it, one
that already tows another, or a loop; a trailer towed by another vehicle changes over; one out of reach is put straight
behind the tower), `entity_unhitch`, `entity_trailer_of`, `entity_tower_of` (both sides).

### Block and item states

Block `customProperties` become block state properties (logic: boolean; integer and number: integer, whole numbers
only; text: an enum of the allowed values) with their starting value. Each `states` row names property values (custom
or the block's own `facing`, `axis`, `face`, `waterlogged`) and gives the block another model (built-in shape,
JSON/OBJ), textures and, with `hasCustomBoundingBox`, boxes while they all match; the first matching row wins. The
blockstate file lists every combination of the properties the rows name (variants); `multipartModel` draws each
matching row's model over the block's own instead. A row's `emissive` (`inherit`, `on`, `off`, Q440) switches the glow of the block (`emissiveRendering`, full
brightness) per state: the first matching row decides, `inherit` keeps the block's own setting. A block with
`energyComparatorPower` (Q439) is a comparator output of its stored energy (0 empty, 15 full); it wins over the item
fill level (`inventoryComparatorPower`) of a block that has both. Item `customProperties` are numbers computed by procedures; a
`states` row switches the item to its model and texture while every listed property (custom, or `damaged`, `damage`,
`lefthanded`, `cooldown`) is at least the listed value, first row first: model overrides on 1.16.5, nested
`range_dispatch`/`condition`/`select` item models on 1.21.5 and 26.3, whose custom properties are registered range
select properties (NeoForge event, Fabric client mixin). Code: `src/generator/states.ts`.

Connected cable (Q449). Block states, `customProperties` and `states` rows already allow multipart models (`multipartModel`),
but they only change through procedures. `connectedPattern` = `Cable` (pipes, cables, fences-like blocks) adds the
automatic part: six boolean states `north`, `east`, `south`, `west`, `up`, `down` that say which neighbours the block
reaches, kept up to date when it is placed and whenever a neighbour changes (updateShape). The block's own model is the
centre; `connectedArmModel` (a project JSON/OBJ model drawn toward the north, turned by the blockstate for the other
five; empty: a built-in 6x6 arm in the block's textures) is added for each true state, as multipart. A neighbour counts
when it takes or gives energy on the face toward the block (`connectedEnergy`, default on: Forge capability, NeoForge
`Capabilities.EnergyStorage`/`Energy`, Team Reborn Energy on Fabric), has an item inventory there
(`connectedItems`, default off) or is the same block (`connectedSame`, default on). A cube model type also gets a
built-in centre, the matching hitbox (one shape per combination) and an inventory model with two arms; a custom model
keeps the block's `boundingBoxes`. Needs a plain block of one cell without rotation. Code:
`src/generator/connectedBlock.ts`; check: `node tools/codegen-test/q448-tool-cable-energy-check.ts [--run <engine>]`.

Path (Q472). `connectedPattern` = `Path` (belts, gutters, rails, roads): `facing` is the direction the block flows in, which
is the way the player looks when placing it, and `shape` follows the path blocks around it: `straight`, or `left` / `right`
when the only path block flowing into it comes from that side. Blocks fed from both sides or from behind stay straight.
`up` and `down` are slopes of one block; the lower block carries them. A path climbs to the path block in front and one
above unless one is straight ahead: then it goes on, under the upper one. It comes down from the path block behind and one
above when that one flows the same way and has no other way to go, and nothing comes from straight behind. So a path
crossing above does not disturb the lower one; a lower path that ends there climbs and joins it from the side. A path block
that flows back is never climbed, and a valley of a single block climbs (its upper neighbour then ends open).
Models are drawn for a block facing north; `connectedLeftCurveModel`, `connectedRightCurveModel`, `connectedUpModel` and
`connectedDownModel` replace the built-in ones (a 2 px plate; a curve's incoming half shows the turned texture). A block
with its own model keeps its `boundingBoxes`; its slopes always get the stepped hitbox. The game updates only the six direct
neighbours, so placing, turning and removing a path block also updates the diagonal ones and the one two below. Different path blocks of the mod join while both have
`connectedPaths` on (default). The rotation is always the player's direction. Rules: the generated
`block.path.FlowBlock`, from `src/generator/connectedBlock.ts`; check: `node tools/codegen-test/q472-path-check.ts [--run <engine>]`.

Item transport (Q472, project add-on `item_transport`). `transportItems` on a `Path` block without an inventory of its own makes
it carry stacks: `transportSpeed` (blocks per second), `transportCapacity` (stacks per block, which is also their distance) and
`transportStackSize`. The stacks are the slots of an ordinary container, so breaking the block drops them and hoppers, pipes and
comparators work as with any inventory: a face takes a stack while there is room where it enters, the front never does, and
nothing can be pulled out through a face. Where each stack is (block entity tag `transport`, per slot: progress in millionths
times four, plus the side it came in from, plus 2^23 times the way out; -1 empty; last the turn) is kept by the generated `block.path.ItemCarrier`.
At the end of a block a stack goes to the path block ahead (also around corners, up, down and in from the side; sides that
wait take turns) or into the inventory in front, through the engine's item API. What does not fit stays: at a full or partly
full target, at an open end, in front of a path block that flows back or carries nothing, beside a slope and at a chunk that
is not loaded. A closed loop in which every slot is full stands still until something is taken out.
`transportOutputs` (`Front`, `All`: front, left and right, `Sides`: left and right) gives it several ways out: half way along, a
stack picks the next one in turn that leads to a path that carries stacks or to an inventory and passes the filter, rather one that
has not just refused; refused at the end it tries the others. A slope only leads on ahead. `transportFilter` is a logic procedure
with the item stack and the world direction it would leave in (compare it with the block state's facing for left and right).
`transportEnd` `Drop`: a stack falls off where nothing is ahead, but only when no way out leads anywhere; at a wall or a full
inventory it waits. `transportRedstone` `Stop` or `Run`: a powered block stands still, or only a powered one moves.
`transportStoppedTexture`: shown in place of the top texture (or the main one) while it stands still, on every shape; the block
then has the state `running`. A project JSON model shows it in the slots that hold that top or main texture; an OBJ model does not.
With `transportPickup` (default on) a dropped item in the block becomes a carried stack where it lies, when there is room. With
`transportEntities` (default on) creatures and dropped items are carried along at the belt's speed and pulled to its middle, players
on their own client; sneaking and flying players and riders are left alone. Both run in `entityInside`, beside the block's own
`onEntityCollides`.
Procedure blocks: `transport_count`, `transport_stack` (index 0 is the one furthest along), `transport_put` (gives back the rest),
`transport_take`, `transport_set_running` and `transport_running`, through the generated interface `procedures.ItemPath`.
A client moves the stacks by the same code and hands them from path block to path block itself. The server sends a block when a
stack comes in or leaves otherwise, meets another line, picks a way out or passes a filter, and every 100 ticks all blocks on which
something moved, in one tick. A block entity renderer (`src/generator/itemTransportRenderer.ts`) draws them at
`transportItemScale` (blocks), blocks standing, other items lying, turned in curves and tilted on slopes. The update holds the stacks, their places and numbers, and the block data only when that changed. Code:
`src/generator/itemTransport.ts`; checks: `node tools/codegen-test/q472-transport-check.ts [--run <engine>]` and, for client and
server side by side without the game, `node tools/codegen-test/q472-belt-sync-check.ts`.

Energy between blocks of one mod (Q450). Roles decide: nothing is pushed into a block set to Push only and nothing is
pulled from one set to Pull only, so a generator is never filled back. Two blocks set to Push and pull (a cable and a
battery) are relays: energy goes from the fuller (by fill ratio) to the emptier, and only the amount that makes both
ratios equal (capped by the rate), so a small cable next to a big battery no longer hands everything back and forth.
A pusher or a puller ignores the ratio. Use Push for generators and Pull for machines and batteries that only store.

### showIf

A field is shown only while its condition holds. A leaf compares one field: `{ "key": "hasGravity", "equals": true }`,
with exactly one of `equals`, `notEquals`, `in`, `notIn` (arrays of values), `gt`, `gte`, `lt`, `lte` (numbers).
`{ "all": [...] }` and `{ "any": [...] }` combine conditions and nest. Inside a `list` row, keys refer to the
row's own fields first, then to the element. A field whose condition reads a hidden field is hidden too, so
chains (portal, then igniter, then igniter texture) collapse together. Hidden fields keep their values but are not
validated, so `required` only applies while a field is shown.

Defaults must be valid values so a new element works without edits. Labels and help text are written
for MCEdge; MCreator's own UI text is not copied.

## Generating a type

An engine generates a type when two things exist:

1. **A context module** `src/generator/types/<typeId>.ts` default-exporting a `TypeModule`
   (`src/generator/typeModule.ts`). `element(element, env)` returns the template context of one element:
   Java expressions, enum constants and JSON fragments, computed per engine from `env.mc` ("1.16.5", "1.21.1", "1.21.5",
   "26.3") and `env.loader`. It can also contribute lang entries (`lang`), texture copies (`textures`), tag
   memberships (`tags`, merged into `data/<ns>/tags/...` files) and creative tab members (`tabItems`).
   `global(contexts, env)` adds root context built from all elements of the type. The generator discovers
   modules by file name; shared helpers live in `src/generator/java.ts`.
2. **Templates and coverage** in a layer: a path segment `[<typeId>]` repeats a file per element of that type
   (`[recipe.dataPath]` names it after a context value, `[block+hasLoot]` / `[block!hasLoot]` filters on one),
   and the layer's `layer.json` `generates` lists the fields that really change the built mod. The editor badges
   every field not listed for the selected engine.

Code-registered elements (mob effects, potions, particle types, attributes, ...) get a `<Mod><Things>` class from
`registryClass` in `src/generator/registries.ts` (DeferredRegister on Forge/NeoForge, registration on class load on
Fabric), returned by the module's `runtime`. Project files copied as they are (structure templates) go in `copies`.
Parts of an element an engine cannot generate are reported through `procedureBuild(env).warnings`.

Element contexts are available to templates as the type's folder name (`items`, `blocks`, `loot_tables`, ...);
each element also gets `constant` (`RUBY`) and `className` (`RubyItem`). Java fields derived from an element (a block's item, a
fluid's bucket, a mob's spawn egg) are named with `derivedConstant` (`RUBY_LAMP_Item`): the CamelCase part keeps them apart
from element constants, which are upper case only.

## Procedures

A procedure element stores its program in the `program` field as procedure IR (`src/procedures/model.ts`):

```json
{ "format": 1,
  "variables": [{ "name": "count", "type": "number" }],
  "stacks": [{ "x": 40, "y": 40, "blocks": [
    { "block": "start" },
    { "block": "log", "inputs": { "text": "hello" } } ] }] }
```

A node is `{ block, fields?, inputs?, collapsed?, disabled? }`. An input holds a value node, a list of statement
nodes (statement inputs) or a literal (number, text, logic), which the editor shows as an editable shadow. The
stack that starts with `start` is the procedure body; other stacks are kept but not generated. Local variables live
in the IR; global variables come from the project's `variables.json` with session, world, map or player scope.
Dependencies (world, x, y, z, entity, ...) are not stored: they are inferred from the blocks used and checked
against what the trigger or calling field provides, and missing ones are warned on the block.

- **Blocks** are defined in `src/procedures/blocks/` (`BlockDef`: category, side, output type, inputs, fields,
  dependencies and a Java code table keyed by generation and loader). Labels, tooltips and categories are in
  `config/procedure-blocks/<lang>.json`. A block without code for an engine is not generated there: the editor
  marks it and the build lists it under "not generated".
- **Sides.** Each block runs on the server, the client or both. When a statement of the other side follows,
  the compiler cuts that run into a segment and generates a payload carrying the dependencies and locals it
  reads, sent server-to-client (to the players in the dimension, or one player) or client-to-server, with
  registration for every loader and version.
- **Triggers.** A procedure with `globalTrigger` is registered on that game event in `<Mod>Procedures.init`
  (`src/procedures/triggers.ts`). Every trigger the editor offers is generated on every engine; client
  triggers (world loaded/unloaded, client load, left click air, right click empty hand) are registered in the
  `<Mod>Client` class instead. Where Fabric API has no event, MCEdge generates its own hook
  (`src/procedures/fabricHooks.ts`): a `procedures/<Id>Events` listener list fired by a `<Id>HookMixin`.
  `entity_grief` has no common hook on Fabric and is skipped there with a build warning.
  `tools/codegen-test/triggers-check.ts` checks the trigger table, the editor options, the coverage layers and
  the generated registrations. Element fields of kind `procedure` (item, tool, block events) call the
  procedure from the generated element class with the dependencies that event provides.
- **Blockly fields** in other element types (`blockly`) store the same IR and are edited with the same canvas.
  A command's `argsxml` program is compiled as procedure `command:<id>` (`<Id>CommandProgram`) and runs when the
  command does, with the typed text as the `command` dependency (read by the command word / number blocks).
- **MCP:** `procedure_blocks`, `procedure_triggers`, `read_procedure` and `write_procedure` read and write
  procedures through the IR.
