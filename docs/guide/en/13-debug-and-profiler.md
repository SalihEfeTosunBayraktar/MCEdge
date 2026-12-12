# Debugging and the profiler

MCEdge can start the game so that a debugger attaches to it, and it can measure where a running client or server spends its time. Both work on the game you started from **Build & run**, and neither adds anything to your mod.

## 1. Debug client and server

Simple mode hides these menu items and the Profiler panel; switch to Advanced in **Window > Preferences...** (or **Window > Simple mode**) to see them.

- **Build & run > Debug client** starts Minecraft with a Java debugger port open on `127.0.0.1:5005`.
- **Build & run > Debug server** starts a dedicated server with the debugger port on `127.0.0.1:5006`.

Attach the debugger of your Java IDE (a "remote JVM debug" configuration) to that port to set breakpoints in the generated code and the mod's Java. The ports listen on this computer only. The two ports differ, so you can debug a client and a server at the same time. Their logs are in **Build output**.

## 2. The Profiler panel

Open the **Profiler** bottom panel. Start a client or a server first. Then:

1. Choose the **Game to measure**. It lists the client or server that runs; **No client or server runs** means nothing is started.
2. Choose the **Measured time** (10, 30 or 60 s) and click **Measure**. Play normally meanwhile; the game keeps running. A server must have finished starting (its log shows `Done (`).
3. Read the report.

To measure frame times, use **Run a client for profiling (frame times)**: it starts a client with a small frame counter that exists only in that run, never in an exported jar.

### The report

The report shows the **Samples** of the main thread and the **Mod share** (how much of that time the mod's code is on the stack); **Ticks** on a server (milliseconds per tick, TPS, the slowest 1 %) or **Frames** on a client (FPS, **1 % low**, stutters); **GC** pauses, the **Heap after GC**, **Allocation** and **JVM CPU**. A table lists the **Elements** with their **Share** and **Own code**, and the busiest methods; click an element's name to open it. Procedure blocks are named too, so you can see which block of which procedure is the slow one.

The **hints** say what is worth a look, with the element and block: a procedure that searches for entities or runs a command every tick, a very large tick procedure, ticks over 50 ms, frames that stutter, long garbage collections, a heavy element, and big textures. **From the project's files** shows the hints that need no measurement at all.

On a menu a client mostly waits for the next frame, where there is little to sample: measure in a world.

### What is it doing now

**What is it doing now** takes a thread dump of the running game, for a hang or a stutter: whether threads wait on each other (a **deadlock** is named), what the main thread is doing and every thread that is inside the mod's code, each with its element and block.

### Compare

Reports are saved in `out/profiles` and listed under **Saved reports**. Tick **Pick for comparison** on two of them and use **Compare the two picked** to see what a change did: tick and frame times, mod share, allocation, GC and each element's share, **Before** and **After**.

## 3. Limits

Forge 1.16.5 runs on Java 8 and gives far fewer samples than the other engines. On Fabric the frame counter counts only frames with the in-game HUD (none on menus). GPU time is not measured.

## 4. For agents

The same measurements are MCP tools: `profile_run`, `thread_dump`, `profile_reports`, `read_profile`, `compare_profiles` and `optimization_hints`, and `run_server` has `profile` and `debug` options. A run needs the app to be open and, by default, your approval.
