# World map: minimap, large map and waypoints

A mod can bring its own map: a minimap on the screen, and a large map that opens on a key. It fills in as the player explores, keeps what they have seen, and shows waypoints: places the player marks, and places your procedures give them. No code or texture is needed.

## 1. Make one

**New element > World map**. A project holds one. The preview on the right shows the minimap in its part of the screen, and the large map, over an invented land.

| Group | What it sets |
| --- | --- |
| Minimap | Whether there is one, its place on the screen, size, zoom at the start, frame colour, and the player's coordinates under it. |
| Opening | The key of the large map, a key that shows or hides the minimap (players can rebind both), and a **display condition**: while that procedure returns false there is no minimap and the key does nothing. Use it for a compass or a skill the player needs first. Exploring is still recorded. |
| Exploring | How many chunks around the player are filled in. |
| Waypoints | Whether players may add their own, and whether the last death is marked. |

## 2. What the map shows

Under an open sky the map is the land seen from above, brighter on slopes that rise and darker on those that fall, water darker the deeper it is. In a dimension with a ceiling, such as the Nether, it is the layer around the player: the floor below them, with rock as dark walls; the map changes layer as they go up or down. This goes by the dimension's own settings, so your own dimensions work too. In the End the void stays empty.

The explored land is kept on the player's computer, per world and dimension.

## 3. On the large map

- Drag to move, use the wheel to zoom around the mouse.
- Right click an empty place to add a waypoint: a name, a colour and an icon. Right click one of your own to change or delete it.
- The list on the right has every waypoint. A click goes to it, the box at the end of the row hides or shows it.
- The buttons under the list go back to the player, turn the minimap on or off and change its zoom.

## 4. From procedures

The **Map** category:

| Block | Does |
| --- | --- |
| Give waypoint | Marks a place on one player's map. The same id again moves or renames it. |
| Give everyone waypoint | The same for all players, also those who join later. |
| Remove waypoint, remove everyone's waypoint | Takes it away again. |
| Show waypoint | Shows or hides it for one player. |
| Has waypoint | True while the player has it. |
| Open the map | Opens the large map for a player. |

The global trigger **Map waypoint clicked** runs on the server when a player clicks a waypoint in the dimension they are in, with `entity`, `waypoint` (its id) and `x`, `y`, `z`. Use it to start a quest, show a toast or, if your mod wants it, to travel there.

Waypoints are saved with the world. Limits: 64 a player adds, 64 procedures give one player, 128 for everyone.
