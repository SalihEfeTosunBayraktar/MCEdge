# Procedures: the block editor

A procedure is a program made of blocks that you snap together instead of writing Java. It runs when something happens in the game (a trigger) or when an element or another procedure calls it. MCEdge turns it into Java for every engine.

## 1. Make one

**New element > Procedure**. The page has the block canvas in the middle with a toolbox on its left and a side panel on the right. A new procedure already holds a **when this procedure runs** block: the blocks under it are the program. Stacks that do not start with it are kept but not run.

The toolbar above the canvas has **Undo**, **Redo**, **Zoom in**, **Zoom out**, **Fit**, **Tidy up** and **Search blocks** (**Ctrl+F**). Search finds a block by name; Enter adds the best match under the selected block. Right-click a block for **Add to favourites**, **Open procedure** (on a call block), **Duplicate** and **Disable**. The toolbox keeps your **Favourites** and the blocks you **Recently used**. **?** lists every keyboard shortcut of the editor, so the canvas can be used without a mouse.

## 2. Blocks and sides

The toolbox is split into categories: Flow, Logic, Loops, Math, Text, Lists, Variables, World, Blocks, Entities, Players, Bubbles, Holograms, Toasts, Map, Items, Effects, Damage, Projectiles, Particles, Camera, Sounds, Commands, Advancements, Scoreboard, GUI and client, Directions and AI goals.

Each block shows where it runs: **S** on the server, **C** on the client, or either side. You may mix them. When a block of the other side follows, MCEdge generates a packet that carries the values to the other side; the side panel counts these switches. A block that an engine cannot generate is marked, and the build lists it as not generated.

## 3. The side panel

| Page | What it shows |
| --- | --- |
| **Details > Settings** | **Global trigger**, **Return type** and **Skip missing-dependency checks**. |
| **Details > Local variables** | Add a variable with a name and a type (number, logic, text, entity, item stack, block state, direction, list). They live only in this procedure. Global and player variables are made in **Variables** of the rail (Advanced mode). |
| **Details > Dependencies** | The values the blocks need (`x`, `y`, `z`, `world`, `entity`...), what the trigger provides and which procedures or fields run this one. A value the trigger does not provide is marked **not provided**. |
| **Java** | The generated Java of the engine chosen in the menu bar, read only. |

## 4. Triggers

**Global trigger** picks the game event that runs the procedure: for example **Block break**, **Player ticks**, **Player log in**, **Entity dies** or **Mod clientload**. The trigger provides the values (the player, the position, the world) your blocks use. With **None** nothing runs it by itself: it is called by elements or by other procedures.

Elements call procedures through their own fields: an item's right-click, a block's events, a GUI's **When opened**, a button's **On click**. Such a field has a picker with a **New** button that creates a procedure for that field and opens it. The **Dependencies** page lists what the field provides. **run procedure ...** blocks call a procedure from another one; give it a **Return type** and the matching **... from procedure ...** block reads its result.

## 5. Client and server

Most triggers run on the server. A few run on the client (**Mod clientload**, the client's world loaded and unloaded, **Player left click air**, **Player right click empty hand**), and the code is generated for the client. Text of a GUI, a bubble or a hologram is mostly drawn on the client, while changing the world has to happen on the server: that is what the **S** and **C** marks help you keep apart.

## 6. Damage and attributes

The **Damage** category deals and changes damage. **Deal ... damage as ...** makes the hit count as an attacker's: kill, loot and experience are the attacker's, mobs turn on it and Thorns answers it. Give the projectile that touched the target as **hitting with**, or leave it empty. The type can be one of your own damage types. The game ignores a weaker hit for half a second after another; **End the hit protection** lets the next one count.

**Set the damage of this hit** changes the hit that runs the procedure. It works with the triggers **Entity attacked** and **Entity pre hurt** and in a living entity's **Hurt** procedure; elsewhere the block is marked. In **Entity attacked** the amount is the one before armor. In **Entity pre hurt** it is still before armor on Forge and Fabric, but after armor on NeoForge.

The **Entities** category reads and changes attributes such as max health, movement speed or one of your own attribute elements. **Change ... of ...** adds an amount, a share of the base or a share of the total under a name; the same name replaces its earlier change, and **Remove the change** takes it back. Base values and changes are saved with the entity. A player who respawns starts without the changes (on Minecraft 1.16.5 also with the usual base values), so make them again on respawn. An attribute that an engine does not have is listed by the build.

## 7. Animations in a fight

A living entity with its own Java or Blockbench model plays an animation from a procedure with **Play animation ... on ...**. It replaces the one played before and blends in and out. **Taking over** makes the bones it moves leave the walking and idle animations while the others go on; **adding** puts its movement on top.

Put **When the animation of ... reaches second ...** after it, with the damage, sound and particles inside: they land with the picture, at any speed. The second is the one you see in the model editor. When the animation is stopped or replaced before that moment, or the entity dies, they do not run.

The rows of the entity's **Animations** list can blend too: **Blend time** and **Takes over from the rows above**.

## 8. To another dimension

**Move ... to dimension ...** in **Entities** takes an entity to a place in the Overworld, the Nether, the End or a dimension of your own; pick it from the list in the **dimension** block. It loads the place first and may run in the entity's own tick, for example when a rocket has risen high enough. Riders **come along** in their seats, **stay behind**, or the **whole vehicle** goes when you give one of its riders.

The game makes everything but players anew in the other dimension. The blocks after the move use the new entity for the entity you moved. When you kept another one of them in a variable, read it through **... as it is now**. It picks no safe spot: on ground you do not know, start high or use **surface height at** first.

### A rocket that lifts off with its crew

Turn the entity's AI off, make it ridable and give it seats. In its **On entity tick update** procedure, while your launch variable is on, use **teleport** with its own x and z and its own y plus a small step (0.25 is 5 blocks a second). Riders stay seated. Setting its speed does not work: the game does not move an entity without AI by its speed. **Riders of ... cannot get off** keeps everyone on board until you set it to false.

### Ground for a dimension of your own

- In the dimension, set **Ground shape** to *Plain or hills*: the ground lies at the height you type, as flat or as hilly as you like, without caves.
- A **Feature** element with a **Shape** puts craters, spikes, blobs or scattered blocks on it. Beside the form you see one cut through the middle; **Show another one** draws the next size. Choose how often it comes (one chunk in ...), in which biomes and on which blocks.
- Only new chunks get them: make a new world, or go where nobody has been. From 1.21.1 on, `/place feature yourmod:name` puts one where you stand.

## 9. Camera: shake, flash and fade

The **Camera** category changes what a player sees. Each effect comes twice: for one player, and for everyone within a radius of a place.

- **Shake the view**: strength is in degrees, 1 for a rumble and 5 for an explosion. It calms down over its last seconds.
- **Flash the screen**: a colour at once, gone after the seconds.
- **Fade the screen**: a colour comes in, holds and goes. Move the player to another dimension while it holds: the fade goes on there and hides the change.

Players keep their accessibility settings: Distortion Effects and Damage Tilt lower a shake, and Hide Lightning Flashes leaves out a flash (Minecraft 1.16.5 only has the first one).

## 10. Build and run

Build and run, then cause the event. **Usages** on a procedure lists everything that calls it, and the element list can show the procedures nothing uses.
