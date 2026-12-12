# Procedures: the block editor

A procedure is a program made of blocks that you snap together instead of writing Java. It runs when something happens in the game (a trigger) or when an element or another procedure calls it. MCEdge turns it into Java for every engine.

## 1. Make one

**New element > Procedure**. The page has the block canvas in the middle with a toolbox on its left and a side panel on the right. A new procedure already holds a **when this procedure runs** block: the blocks under it are the program. Stacks that do not start with it are kept but not run.

The toolbar above the canvas has **Undo**, **Redo**, **Zoom in**, **Zoom out**, **Fit**, **Tidy up** and **Search blocks** (**Ctrl+F**). Search finds a block by name; Enter adds the best match under the selected block. Right-click a block for **Add to favourites**, **Open procedure** (on a call block), **Duplicate** and **Disable**. The toolbox keeps your **Favourites** and the blocks you **Recently used**. **?** lists every keyboard shortcut of the editor, so the canvas can be used without a mouse.

## 2. Blocks and sides

The toolbox is split into categories: Flow, Logic, Loops, Math, Text, Lists, Variables, World, Blocks, Entities, Players, Bubbles, Holograms, Toasts, Items, Effects, Damage, Projectiles, Particles, Sounds, Commands, Advancements, Scoreboard, GUI and client, Directions and AI goals.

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

## 6. Build and run

Build and run, then cause the event. **Usages** on a procedure lists everything that calls it, and the element list can show the procedures nothing uses.
