# The texture editor

Textures are PNG files in the project's `textures` folder. The texture editor draws and changes them without leaving MCEdge: items, blocks, GUIs, bubbles and models all use what you save here.

## 1. Create or open one

- **Resources > New texture...** makes a new one: a **File name** (lowercase letters, digits and underscores; `.png` is added), a **Folder**, a **Size**, and **Start from**: **None** gives an empty canvas, a texture gives a copy of it to edit (the original is not changed). **Animation** chooses **Still (1 frame)** or an animated texture with a number of frames. If the AI texture add-on is installed, **Describe it** draws the first version from your words.
- To change an existing texture, double-click it in **Resources > Textures** or select it and use **Edit texture**. A texture you have not saved yet shows in the list as a draft; click it to continue.
- **Resources > Import textures...** adds PNG files, and **Animated texture (.png + .mcmeta)...** imports an animation with its `.mcmeta`.

## 2. Draw

The toolbar has **Pencil**, **Eraser**, **Fill**, **Pick colour**, the shapes **Line**, **Rectangle**, **Ellipse** and **Polygon** (with **Filled**), **Select** with **Copy**, **Cut**, **Paste** and **Delete selected**, **Flip horizontally** and **Flip vertically**, **Mirror left-right** and **Mirror top-bottom** for symmetric drawing, **Grid**, zoom and **Undo** / **Redo**. A right click erases. The side panel has the **Colour**, **Opacity**, **Palette** and **Recent** colours, and a **Preview** at **Real size**, **In a slot** or **Tiled 3 x 3**.

The canvas works from the keyboard too: the arrow keys move a pixel cursor (Shift: 4 pixels), Space paints, Shift+Space erases. **?** lists every shortcut.

**Canvas size** scales the picture; **Resize canvas** keeps the pixels and adds or cuts away space around them, with **Keep the picture at** choosing the anchor; **Trim to drawing** cuts the empty margins. **Adjust colours** (**Shift hue**, **Desaturate**) works on the selection, or on the whole texture when nothing is selected.

## 3. Animation

An animated texture is a strip of square frames saved as one PNG with a `.mcmeta`. **Make animated** turns a still texture into one; **Frames** lists them with **New frame**, **Duplicate**, **Delete** and the move earlier or later buttons. **Frame time** is in ticks, **Interpolate** blends a frame into the next, and **Playback** chooses **Loop**, **Once, stop on the last frame**, **Once, then show the first frame** or **Ping-pong**. **Play** shows the animation on the canvas; drawing is locked until **Stop**.

## 4. UV regions and 3D painting

When an entity model with known UVs uses the texture, **UV regions** outlines each part and face of the model on the canvas (for example **Head**, **Front**), so you paint inside the right areas. The outline is a guide and is not saved into the PNG. With **Model to paint on** you can also see the bound model in 3D and paint on it with the current tool; drag beside the model to turn it.

## 5. Save

**Save** (**Ctrl+S**) writes the PNG; **Save as** names a new copy. The editor asks before unsaved work would close, and restores unsaved changes if the app closes. If the PNG changes on disk while you have unsaved strokes (an AI agent edited it, for example), saving pauses and **Keep my strokes** or **Reload from disk** resolves it.
