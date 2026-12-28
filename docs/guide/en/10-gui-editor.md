# Screens: the GUI editor

A GUI is a screen you lay out visually: labels, buttons, images, text fields and item slots on a canvas. It can be a plain screen or a container with slots and the player's inventory, opened from a block, an item or a procedure.

## 1. Make one

**New element > GUI**. The page has two tabs: **Editor** and **Screen and triggers**. In the **Screen** group set the **Screen type**: **Without slots** or **With slots** (a container, which adds the player inventory), the **Width** and **Height** in pixels, **Draw background** (the default panel behind the widgets), **Stay open at any distance** and **Pause game**. You can also drag the canvas corner to resize it.

## 2. Widgets

**Add widget** (bottom left of the canvas) adds one of: **Label**, **Button**, **Textured button**, **Invisible button**, **Toggle button**, **Text field**, **Checkbox**, **Image**, **State image**, **Bar** and **Slot**. Drag a widget to move it, Shift+click or Ctrl+click to select several, arrow keys to nudge and **Delete** to remove. **Duplicate**, **Copy** and **Paste** are in the right-click menu. In the side panel the **Widget** tab holds the selected widget's fields (**All properties** or **Main properties only**); with several selected, a field changes all of them.

| Widget | Main fields |
| --- | --- |
| Label | **Text** (or a **Text procedure**), **Colour**, **Text size**, **Alignment**, **Background**. |
| Button, Textured button, Toggle button | **Text** or textures (**Normal texture**, **Hover texture**; a toggle also has off and on textures), and **On click**: the procedure run on the server. A toggle's **On while** procedure says when it shows as on. |
| Image, State image | A project PNG; a state image switches between pictures by a procedure or by each state's condition (a gauge of drawn steps, for example). Animated textures play. |
| Bar | Health, energy or progress as a filled part: **Value procedure** and **Maximum procedure** (or a fixed **Value** and **Maximum**), the way it **Fills**, a **Fill colour** or a **Fill texture**, a **Track colour** behind it, and **Smooth** to glide to a new value. |
| Slot | See below. |

A widget may have a **Name** and, where it applies, a **Display condition** (a logic procedure run on the client) and a **Z order** (labels, images and bars). Widgets have an **Opacity** and a **Colour filter** where they draw a picture.

### Layers and groups

The **Layers and widgets** list on the side holds the widgets in **Layers** (**Add layer**). A layer can be hidden or locked in the editor, and moved up or down: higher layers draw later. Select widgets and use **Group** to move them as one; **Make grid** turns one widget into a rows-by-columns grid (a slot grid gets consecutive ids). The **Align** buttons line widgets up on the first one selected, or on the screen edges, and **Snap to grid** uses the grid set in the **Grid** group of the Editor page.

## 3. Slots

A slot is an 18 x 18 frame for items; the screen must be **With slots**. Fields: **Slot index** (its place in the inventory), **Output only**, **Only this item**, **Allowed items** (items and `#tags`), **Locked** and **Lock condition** (a logic procedure), and **Keep on close**.

**Slot inventory** says where the items live: **Block** (the block, the item or a temporary inventory the GUI is opened for) or **Shared session**: players who open the same session name share the slots, and **Session slots** sets how many there are.

## 4. Open it

- A **block**: tick **Has inventory** and choose the **GUI**.
- An **item**: choose its **Bound GUI** and tick **Open GUI on right-click**.
- A **procedure**: the **open GUI ... for ...** block (also **... at the block** and **... on session**) and **close the open screen of ...**.

**Screen and triggers** holds the procedures run **When opened**, **While open (every tick)**, **When closed** and **When a slot changes**; all run on the server.

## 5. Overlays

An **Overlay** element uses the same editor for a layout drawn over the game, for example a HUD. **Game HUD** draws the hotbar, health and the rest as a guide so widgets keep clear of them; **Screen preview** shows how the overlay looks in different window sizes and GUI scales.

## 6. Build and run

Build and run, then open the screen. The Problems panel warns about images drawn at an odd size or larger than the GUI.
