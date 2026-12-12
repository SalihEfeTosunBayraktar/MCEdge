# Build, run and export

## Choose an engine

The engine menu at the top right picks the game version and loader you build and run. Each engine downloads its Java and Gradle the first time; this takes a few minutes once.

## Build and run

| Action | Where | Shortcut |
| --- | --- | --- |
| Build the selected engine | Build & run > Build | Ctrl+B |
| Build every engine | Build & run > Build all engines | Ctrl+Shift+B |
| Start Minecraft with the mod | Build & run > Run client | F5 |
| Stop the game | Build & run > Stop client | Shift+F5 |
| Start a server | Build & run > Run server | |
| Start another player's client | Build & run > Run another client... | |
| Join the running server | Build & run > Join test server | |

The **Build output** panel shows the log of every build and run. Errors in the generated code point back to the element that caused them.

To test multiplayer, start the server, then clients with different player names (Dev, Dev2...): each has its own entry in Build output with its own Stop button. The test server runs in offline mode, so these clients can join it, from the Multiplayer menu or straight away with Join test server.

## Export the mod

**File > Export mod jar...** (**Ctrl+E**) builds the engines you choose and copies each jar into one folder, named by a pattern you set. Put the jar in a Minecraft `mods` folder, or upload it.

Other mods your mod needs are listed in **Workspace settings > Dependencies**; their jars are downloaded for test runs.

## Change the generated code

To change a few lines of the Java MCEdge generates for an element, or to add methods to its class, right-click the element and choose **Edit generated code...**. Pick the engine and the file, edit the text and **Save edits**. MCEdge keeps only your changes, anchored to the generated lines around them, and puts them back every time it generates the code, so the rest of the file still follows MCEdge updates. Lines you add just before the class's closing brace are kept as members added at the end of the class.

If MCEdge later generates different text where an edit was made, that edit is not applied: the file stays as generated, the build log warns, and the dialog marks the edit **Conflict** with the closest generated lines. Edit the file again and save, or **Remove** the edit. The edits are stored in `code-edits/` in the project. **Lock generated code** in the same menu still keeps whole files instead.

## Keep your work

**Version control** commits and shares the project with Git. The whole project goes into one zip file with **File > Export workspace to file...**

Every keyboard shortcut is listed in **Help > Keyboard shortcuts**.
