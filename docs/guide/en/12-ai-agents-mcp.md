# Connecting an AI agent

MCEdge has a built-in MCP server, so an AI agent (Claude Code, Codex, Gemini CLI, Cursor and others) can work on your project the way you do: it reads and writes the same files, through the same code as the app. Everything you can do in an editor, the agent can do with a tool.

## 1. What an agent can do

- **Elements:** list, read, create, update, rename and delete elements, check them (`list_elements`, `create_element`, `update_element`, `validate_project`), and find where an element is used.
- **Procedures:** read the block catalogue and the triggers (`procedure_blocks`, `procedure_triggers`), then read and write programs (`read_procedure`, `write_procedure`).
- **GUIs:** read, write, check and preview layouts (`read_gui_layout`, `write_gui_layout`, `check_gui_layout`, `preview_gui`).
- **Textures:** create and read textures, draw, fill, resize and preview them (`create_texture`, `read_texture`, `write_texture_pixels`, `edit_texture_region`, `preview_texture`), plus pixel-art guides and checks.
- **Resources and text:** textures, sounds, models, translations and tags.
- **Build, run and debug:** build, export the jar, start a client or server and read its logs, take screenshots, measure performance (see the debug and profiler guide).
- **Git:** status, diff, commit, branches and more.

The **Agents** panel (bottom panel) shows what a connected agent does, as it happens. Your edits and the agent's go to the same files; if the agent changes a texture while you have unsaved strokes, the texture editor asks which version to keep.

## 2. Connect one

1. Open your project in MCEdge.
2. **Help > Connect an AI agent...** (the Agents panel has **Connect an agent...** too; Simple mode hides the menu item, so use Advanced mode). The dialog shows the **Command** with the real paths of this installation and your open project, and ready-made setup for **Claude Code** (a command to run in a terminal), **OpenAI Codex** (a block for `~/.codex/config.toml`) and **Gemini CLI, Cursor and other clients** (an `mcpServers` block).
3. Use the **Copy ... setup** button and paste it where your agent reads its settings. Do this once.

The agent starts the server itself, over stdio. The server needs the installed MCEdge: the portable exe cannot serve agents, and the dialog says so.

## 3. One project or several

A server works on one project folder at a time. To let the agent move between projects, add `--allow-projects <folder>` after the project folder in the command (repeat it for more folders; the folder may be a project or a folder that holds projects). The agent then calls `open_project` with the absolute folder of the project it wants. It works only in the allowed folders, every tool then belongs to the new project, and it is refused while a call, a game or a Gradle task of the open project is running. Without `--allow-projects` the server stays on its own project.

## 4. Runs ask you first

Building, exporting, starting the game or a server, and other tools that run programs on your computer need your say. **Window > Preferences...** has **When an agent starts a build or the game**: **Ask me every time** (the default) or **Allow without asking**. With Ask, a dialog names the agent and the tool and gives **Allow once**, **Allow for this agent session** and **Deny**; no answer counts as no. These runs also work only while MCEdge has the project open. Reading, editing and git never ask.

## 5. Tips

Tell the agent the project's own words (element ids, the trigger you want) and ask it to run `validate_project` and look at the previews it can take. Every change it makes is an ordinary file change: version control shows it.
