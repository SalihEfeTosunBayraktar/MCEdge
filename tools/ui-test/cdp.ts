/**
 * Playwright driver for UI tests of the real Electron app (Q287). It launches the built app (npm run build:app first)
 * through Playwright's `_electron.launch` with its own user data folder, so a window the user has open is never touched,
 * and stops only the process it started. The window stays hidden (MCEDGE_TEST_HIDDEN) and never takes focus.
 *
 *   const app = await launchApp({ project });   // project: folder to open from the recent list
 *   await app.click("button.abtn", "Import");    // CSS selector, optional text filter; waits until it can be clicked
 *   await app.shot("design/texture-editor/x-dark.png");
 *   await app.close();
 *
 * The App interface is the one the tests were written against; clicks, waits and screenshots go through Playwright's
 * locators (auto-waiting, actionability checks), the raw DevTools Protocol stays available as app.cdp for profilers.
 */
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { _electron, selectors, type CDPSession, type ElectronApplication, type Locator, type Page } from "playwright-core";
import { makeTempDir, removeTempDir } from "../test-temp.ts";

export const REPO = resolve(import.meta.dirname, "..", "..");
/** Where tests write screenshots and reports: an untracked folder, unless UPDATE_EVIDENCE=1 asks for the tracked design/ files. */
export const UI_OUT = ".ui-out";
export const UPDATE_EVIDENCE = process.env.UPDATE_EVIDENCE === "1";
/** Maps a tracked evidence path (design/N/x.png, docs/x.md) to the untracked output folder unless UPDATE_EVIDENCE=1. */
export function evidence(path: string): string {
  if (UPDATE_EVIDENCE || path.startsWith(`${UI_OUT}/`)) return path;
  return /^(design|docs)\//.test(path) ? `${UI_OUT}/${path}` : path;
}
// Resolved like an import: a git worktree inside the checkout uses the checkout's node_modules.
const ELECTRON = join(dirname(createRequire(import.meta.url).resolve("electron/package.json")), "dist", process.platform === "win32" ? "electron.exe" : "electron");

export interface LaunchOptions {
  /** Project folder put at the top of the recent list and opened. */
  project?: string;
  /** "code" when `project` is a plain Gradle mod (code project mode). */
  kind?: "code";
  language?: string;
  theme?: "dark" | "light";
  /** Q429: the look and the layout preset the app starts with (unset: the Workbench look and the default layout). */
  look?: "workbench" | "modern";
  layout?: "default" | "compact" | "focus";
  width?: number;
  height?: number;
  /** Reuse this user data folder (keeps it on close), to restart the app on the same state. */
  userData?: string;
  /** First-run setup answer (Q244): null starts like a first run (the setup shows); default "java". */
  level?: "new" | "some" | "java" | null;
  mode?: "simple" | "advanced";
  /** Leave the GUI editor's layer and group nodes closed as the app starts them (Q372); other tests find the rows open. */
  keepTreeCollapsed?: boolean;
  /**
   * Q377: Playwright's own DevTools session enables Network with Chromium's default buffers, which keep the body of every
   * response (each data: URL image the app loads) up to 200 MB in the renderer. A memory audit sets them to 0, so it
   * measures the app, not the test harness.
   */
  noNetworkBuffer?: boolean;
}

export interface App {
  eval<T = unknown>(expression: string): Promise<T>;
  /** Sends a raw DevTools Protocol command to the page (Profiler, Performance, ...). */
  cdp(method: string, params?: object): Promise<any>;
  /** Listens to a DevTools Protocol event of the page (Tracing.dataCollected, ...); returns the unsubscribe. */
  onCdp(method: string, listener: (params: any) => void): () => void;
  /** Evaluates in the Electron main process. */
  mainEval<T = unknown>(expression: string): Promise<T>;
  /** Makes the next native open/save dialogs return these paths instead of showing. */
  mockDialogs(dialogs: { open?: string[]; save?: string }): Promise<void>;
  /** Waits until the expression is truthy (polls). */
  waitFor(expression: string, timeoutMs?: number): Promise<void>;
  /** Clicks the centre of the first element matching the selector whose text contains `text` (text drawn on a canvas counts through its aria-label, as in the GUI editor's pixel font). */
  click(selector: string, text?: string, options?: { double?: boolean; button?: "left" | "right" }): Promise<void>;
  /** Mouse down at `from`, moves in steps, mouse up at `to` (page coordinates). */
  drag(from: [number, number], to: [number, number], steps?: number): Promise<void>;
  mouse(type: "mousePressed" | "mouseReleased" | "mouseMoved", x: number, y: number, buttons?: number): Promise<void>;
  /** A mouse wheel turn at x, y (page coordinates); deltaY < 0 is away from the user; modifiers as for key (2 = Ctrl). */
  wheel(x: number, y: number, deltaY: number, modifiers?: number): Promise<void>;
  /** Centre of the first matching element. */
  center(selector: string, text?: string): Promise<[number, number]>;
  rect(selector: string, text?: string): Promise<{ x: number; y: number; width: number; height: number }>;
  type(text: string): Promise<void>;
  /** Sets an input's or select's value the way React sees a user change (native setter + input/change events). */
  setValue(selector: string, value: string, text?: string): Promise<void>;
  /** Sets the control of the form row labelled `label` (inside `scope`, a CSS selector). */
  setField(label: string, value: string, scope?: string): Promise<void>;
  /** Presses a key; `modifiers` is the DevTools bit mask (1 Alt, 2 Ctrl, 4 Meta, 8 Shift). */
  key(key: string, modifiers?: number): Promise<void>;
  shot(file: string): Promise<void>;
  setTheme(theme: "dark" | "light"): Promise<void>;
  sleep(ms: number): Promise<void>;
  close(): Promise<void>;
  userData: string;
  /** Q280: ms from the process spawn to the welcome list and from there to the opened project's element grid. */
  timings: { welcomeMs: number; openMs: number };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** How long a click or a rect waits for the element to exist before it fails (Playwright auto-waiting). */
const ACTION_TIMEOUT_MS = 5000;
/** How long the action itself may take once the element exists: a click that opens a big project keeps the renderer busy for seconds. */
const BUSY_TIMEOUT_MS = 60000;

/**
 * The `mce=` selector engine: a CSS selector plus an optional text the element must contain, counting the aria-labels of the
 * canvases inside (the GUI editor draws its words on canvases). Registered once, before the first page exists.
 */
const MCE_ENGINE = `(() => {
  const all = (root, arg) => {
    const { s, t } = JSON.parse(arg);
    return [...root.querySelectorAll(s)].filter((e) => t === undefined || (e.textContent + " " + [...e.querySelectorAll("canvas[aria-label]")].map((c) => c.getAttribute("aria-label")).join(" ")).includes(t));
  };
  return { query: (root, arg) => all(root, arg)[0] ?? null, queryAll: all };
})()`;
let engineRegistered = false;

/** Copies a project into a fresh temp folder so tests never change the original. */
export function copyProject(source: string, name = "project"): string {
  // A project that is not on this machine (the user's ETR copy) means the test cannot run: it says SKIP and exits 0, and run-all.ts
  // lists it as skipped, never as passed (Q307).
  if (!source || !existsSync(source)) {
    console.log(`SKIP project not found: ${source}`);
    process.exit(0);
  }
  const dir = join(makeTempDir("mcedge-ui-"), name);
  // A source reached through a junction or symlink (a worktree's ../ETREconomy-MCEdge) is resolved and copied, not
  // linked, so a test never writes into the real project.
  const root = realpathSync(source);
  cpSync(root, dir, { recursive: true, dereference: true,
    // The source's own live state (an old presence file would pass for a fresh one) is not copied; nor are docs/ and
    // release/ at the project root (an ETR copy was ~330 MB, ~270 MB of it docs/).
    filter: (path) => !/[\\/](out|build|run|\.gradle|\.git)$/.test(path) && !/^(docs|release)$/.test(relative(root, path)) &&!/[\\/]\.mcedge[\\/]live[\\/](presence-[a-z]+|show)\.json$/.test(path) });
  return dir;
}

/** The committed state of examples/hello (the working copy may hold the user's own edits). */
export function exampleProject(): string {
  const dir = join(makeTempDir("mcedge-ui-"), "hello");
  const git = (...args: string[]) => {
    const result = spawnSync("git", args, { cwd: REPO, maxBuffer: 1 << 28 });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
    return result.stdout as Buffer;
  };
  for (const file of git("ls-tree", "-r", "--name-only", "HEAD", "examples/hello/").toString().split("\n").filter(Boolean)) {
    const target = join(dir, file.slice("examples/hello/".length));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, git("show", `HEAD:${file}`));
  }
  return dir;
}

/** Key names the tests use that Playwright spells differently. */
const KEY_NAMES: Record<string, string> = { " ": "Space" };

export async function launchApp(options: LaunchOptions = {}): Promise<App> {
  if (!existsSync(join(REPO, "out", "main", "index.js"))) throw new Error("run npm run build:app first");
  const userData = options.userData ?? makeTempDir("mcedge-ui-data-");
  // Answered setup and Advanced mode unless a test asks for a first start (level: null) or a level (Q244).
  const setup = options.level === null ? {} : { level: options.level ?? "java", mode: options.mode ?? "advanced" };
  const preferences = { language: options.language ?? "en", theme: options.theme ?? "dark", fontScale: 1, uiFont: "", codeFont: "", ...(options.look ? { look: options.look } : {}), ...(options.layout ? { layout: options.layout } : {}), ...setup };
  const recent = options.project ? [{ dir: options.project, name: "UI test", openedAt: new Date().toISOString(), ...(options.kind ? { kind: options.kind } : {}) }] : [];
  if (!options.userData || !existsSync(join(userData, "app-state.json"))) writeFileSync(join(userData, "app-state.json"), JSON.stringify({ exportFolders: {}, recent, preferences }, null, 2));

  if (!engineRegistered) {
    await selectors.register("mce", { content: MCE_ENGINE });
    engineRegistered = true;
  }
  // MCEDGE_APP_EXE runs a packaged build (release/win-unpacked/MCEdge.exe) instead of this checkout.
  const packaged = process.env.MCEDGE_APP_EXE;
  const spawned = Date.now();
  const electronApp: ElectronApplication = await _electron.launch({
    executablePath: packaged ?? ELECTRON,
    args: [...(packaged ? [] : ["."]), `--user-data-dir=${userData}`,
      // The test window is often behind other windows; keep it painting (Monaco renders on animation frames).
      "--disable-features=CalculateNativeWinOcclusion", "--disable-renderer-backgrounding", "--disable-background-timer-throttling"],
    cwd: REPO,
    // The window stays hidden (never shown or focused) unless UI_TEST_VISIBLE=1; screenshots still work.
    env: { ...(process.env as Record<string, string>), ELECTRON_RENDERER_URL: "", MCEDGE_ACTIVE_ENGINES: process.env.MCEDGE_ACTIVE_ENGINES ?? "all", MCEDGE_USER_DATA: userData, MCEDGE_TEST_HIDDEN: process.env.UI_TEST_VISIBLE === "1" ? "" : "1",
      // Game clients the tested app starts are silent (MCEDGE_TEST_SOUND=1 keeps the sound).
      MCEDGE_MUTE_CLIENTS: process.env.MCEDGE_TEST_SOUND === "1" ? "" : "1" },
    timeout: 60000,
  });
  const child = electronApp.process();
  // A test that ends or throws without app.close() would leave the app holding locks on the temp folders removed at exit:
  // kill this app's own process tree first (prepended, so it runs before test-temp.ts's cleanup).
  process.prependListener("exit", () => {
    if (child.pid && child.exitCode === null && process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000); // let Chromium's processes release their files
    }
  });
  electronApp.process().stderr?.on("data", (d: Buffer) => process.env.UI_TEST_VERBOSE && process.stderr.write(d));
  const page: Page = await electronApp.firstWindow({ timeout: 60000 });
  page.setDefaultTimeout(BUSY_TIMEOUT_MS);
  if (options.noNetworkBuffer) {
    // Playwright's session is internal: reached through its in-process connection (playwright-core's toImpl).
    const impl = (page as any)._connection?.toImpl?.(page);
    await impl.delegate._mainFrameSession._client.send("Network.enable", { maxTotalBufferSize: 0, maxResourceBufferSize: 0 });
  }
  const cdpSession: CDPSession = await page.context().newCDPSession(page);
  const send = (method: string, params: object = {}) => (cdpSession as any).send(method, params);

  const mainEval = async <T>(expression: string): Promise<T> => {
    try {
      // `require` is not a global of the main process under Playwright; the expressions use it the way a REPL does.
      return await electronApp.evaluate(async (_electron, expr) => {
        const g = globalThis as any;
        g.require ??= (process as any).mainModule?.require ?? (process as any).getBuiltinModule;
        return await (0, eval)(expr);
      }, expression) as T;
    } catch (error) {
      throw new Error(`main: ${expression}\n${(error as Error).message}`);
    }
  };

  // Nothing a test does may open a browser or a file manager on the user's screen: the OS openers do nothing unless a test
  // replaces them to record what was asked (report-bug, open-folder).
  await mainEval(`(() => { const { shell } = (process.mainModule ? process.mainModule.require : require)("electron"); shell.openExternal = async () => {}; shell.openPath = async () => ""; shell.showItemInFolder = () => {}; })()`);
  // The GUI editor's tree starts collapsed (Q372). Tests written for open rows get each node opened once, when it first appears;
  // what a test closes afterwards stays closed.
  if (!options.keepTreeCollapsed) {
    await page.evaluate(`(() => {
      const seen = new WeakSet();
      let queued = false;
      new MutationObserver(() => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
          queued = false;
          for (const b of document.querySelectorAll(".gdrawer .gcaret")) {
            if (seen.has(b)) continue;
            seen.add(b);
            if (b.getAttribute("aria-expanded") === "false" && !b.disabled) b.click();
          }
        });
      }).observe(document.documentElement, { childList: true, subtree: true });
    })()`);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: options.width ?? 1440, height: options.height ?? 900, deviceScaleFactor: 1, mobile: false });

  const evaluate = async <T>(expression: string): Promise<T> => {
    try {
      return await page.evaluate(expression) as T;
    } catch (error) {
      throw new Error(`${expression}\n${(error as Error).message}`);
    }
  };
  const locate = (selector: string, text?: string): Locator => page.locator(`mce=${JSON.stringify({ s: selector, t: text })}`).first();
  const rect = async (selector: string, text?: string) => {
    try {
      const target = locate(selector, text);
      await target.waitFor({ state: "attached", timeout: ACTION_TIMEOUT_MS });
      return await target.evaluate((e) => { e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    } catch (error) {
      throw new Error(`not found: ${selector} ${text ?? ""} (${(error as Error).message.split("\n")[0]})`);
    }
  };
  const center = async (selector: string, text?: string): Promise<[number, number]> => {
    const r = await rect(selector, text);
    return [r.x + r.width / 2, r.y + r.height / 2];
  };
  /**
   * One raw mouse event at x, y, as the tests that script a drag by hand need it (a release away from the last move, buttons held
   * while moving). Playwright's own mouse always moves to a point before it presses or releases, which would change the target.
   */
  const mouse = (type: "mousePressed" | "mouseReleased" | "mouseMoved", x: number, y: number, buttons = 1) =>
    send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && buttons === 0 ? "none" : "left", buttons, clickCount: 1 });
  const modifierKeys = (modifiers: number) => [modifiers & 1 ? "Alt" : "", modifiers & 2 ? "Control" : "", modifiers & 4 ? "Meta" : "", modifiers & 8 ? "Shift" : ""].filter(Boolean);

  const setter = (value: string) => `
    const proto = e instanceof HTMLSelectElement ? HTMLSelectElement.prototype : e instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(e, ${JSON.stringify(value)});
    e.dispatchEvent(new Event("input", { bubbles: true }));
    e.dispatchEvent(new Event("change", { bubbles: true }));`;

  const app: App = {
    userData,
    timings: { welcomeMs: 0, openMs: 0 },
    eval: evaluate,
    cdp: send,
    onCdp: (method, listener) => {
      (cdpSession as any).on(method, listener);
      return () => (cdpSession as any).off(method, listener);
    },
    mainEval,
    async mockDialogs(dialogs) {
      await mainEval(`(() => {
        const { dialog } = (process.mainModule ? process.mainModule.require : require)("electron");
        const d = ${JSON.stringify(dialogs)};
        if (d.open) dialog.showOpenDialog = async () => ({ canceled: false, filePaths: d.open });
        if (d.save) dialog.showSaveDialog = async () => ({ canceled: false, filePath: d.save });
        return true;
      })()`);
    },
    async waitFor(expression, timeoutMs = 10000) {
      // Polled with plain evaluations: the app's content security policy forbids the eval Playwright's waitForFunction needs.
      const end = Date.now() + timeoutMs;
      while (Date.now() < end) {
        if (await evaluate(`!!(${expression})`).catch(() => false)) return;
        await sleep(100);
      }
      throw new Error(`timeout waiting for ${expression}`);
    },
    async click(selector, text, opts = {}) {
      const target = locate(selector, text);
      const click = { button: opts.button ?? "left" };
      try {
        await target.waitFor({ state: "attached", timeout: ACTION_TIMEOUT_MS });
        // Playwright waits until the element is visible, enabled, stable and the topmost thing at its centre. Where something
        // else lies over it for good (a canvas label, an SVG block under another), the click still goes to the centre point,
        // as it always did: the trial run tells the two cases apart without clicking twice.
        const free = await target.click({ ...click, trial: true, timeout: ACTION_TIMEOUT_MS / 2 }).then(() => true, () => false);
        if (opts.double) await target.dblclick({ ...click, force: !free });
        else await target.click({ ...click, force: !free });
      } catch (error) {
        throw new Error(`click ${selector} ${text ?? ""}: ${(error as Error).message.split("\n").slice(0, 12).join(" ")}`);
      }
      await sleep(80);
    },
    async drag(from, to, steps = 8) {
      await page.mouse.move(from[0], from[1]);
      await page.mouse.down();
      await page.mouse.move(to[0], to[1], { steps });
      await page.mouse.up();
      await sleep(80);
    },
    mouse: (type, x, y, buttons = type === "mouseReleased" ? 0 : 1) => mouse(type, x, y, buttons),
    async wheel(x, y, deltaY, modifiers = 0) {
      await page.mouse.move(x, y);
      const held = modifierKeys(modifiers);
      for (const k of held) await page.keyboard.down(k);
      await page.mouse.wheel(0, deltaY);
      for (const k of held.reverse()) await page.keyboard.up(k);
      await sleep(120);
    },
    center,
    rect,
    async type(text) {
      await page.keyboard.insertText(text);
      await sleep(50);
    },
    async setField(label, value, scope = "") {
      const selector = `${scope} .frow`;
      const rowOf = `[...document.querySelectorAll(${JSON.stringify(selector)})].find((r) => r.querySelector(":scope > label")?.textContent.replace("*", "").trim() === ${JSON.stringify(label)})`;
      // A procedure field is a searchable list: open it, search the id, click the row.
      if (await evaluate<boolean>(`!!${rowOf}?.querySelector(".procpicker")`)) {
        await evaluate(`${rowOf}.querySelector(".procpicked").click()`);
        await sleep(150);
        await evaluate(`(() => { const e = document.querySelector(".proclistpop input"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
        await sleep(150);
        const picked = await evaluate<boolean>(`(() => { const r = [...document.querySelectorAll(".proclistpop .procrow")].find((r) => r.title === ${JSON.stringify(value)}); r?.click(); return !!r; })()`);
        if (!picked) throw new Error(`procedure not in the list: ${value}`);
        await sleep(80);
        return;
      }
      const ok = await evaluate<boolean>(`(() => {
        const row = ${rowOf};
        const e = row?.querySelector("input:not([type=checkbox]), select, textarea");
        if (!e) return false;
        ${setter(value)}
        return true;
      })()`);
      if (!ok) {
        // The GUI editor's properties card lists the main fields; "All properties" (Q352 phase 5) lists the rest.
        if (await evaluate<boolean>(`(() => { const b = document.querySelector(".gcardall[aria-expanded=false]"); b?.click(); return !!b; })()`)) {
          await sleep(150);
          return app.setField(label, value, scope);
        }
        throw new Error(`field not found: ${label}`);
      }
      await sleep(80);
    },
    async setValue(selector, value, text) {
      try {
        const target = locate(selector, text);
        await target.waitFor({ state: "attached", timeout: ACTION_TIMEOUT_MS });
        await target.evaluate(new Function("e", `${setter(value)}`) as (e: Element) => void);
      } catch (error) {
        throw new Error(`not found: ${selector} (${(error as Error).message.split("\n")[0]})`);
      }
      await sleep(80);
    },
    async key(key, modifiers = 0) {
      const held = modifierKeys(modifiers);
      // A bare letter or digit is a shortcut press, not typing: it must not insert text into a focused field (Playwright's
      // press would), so it goes out as a raw key event, as it always did.
      if (held.length === 0 && /^[A-Za-z0-9,.;'\[\]\\/`=-]$/.test(key)) {
        const code = /^[A-Za-z]$/.test(key) ? `Key${key.toUpperCase()}` : /^[0-9]$/.test(key) ? `Digit${key}` : undefined;
        const base = { key, ...(code ? { code } : {}), windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) };
        await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...base });
        await send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
      } else {
        for (const k of held) await page.keyboard.down(k);
        await page.keyboard.press(KEY_NAMES[key] ?? key);
        for (const k of held.reverse()) await page.keyboard.up(k);
      }
      await sleep(50);
    },
    async shot(file) {
      file = evidence(file);
      const path = resolve(REPO, file);
      mkdirSync(dirname(path), { recursive: true });
      await sleep(150);
      await page.screenshot({ path, animations: "allow", caret: "initial", scale: "css" });
      console.log(`screenshot ${file}`);
    },
    async setTheme(theme) {
      const current = await evaluate<string>("document.documentElement.dataset.theme");
      if (current !== theme) {
        // Q352: the title bar has no theme button; Window (6th menu) > "Switch light / dark" is the second item. Clicked in the page, so a dialog backdrop does not matter.
        await evaluate(`document.querySelectorAll(".menubar .menus .menu")[5].click()`);
        await app.waitFor(`document.querySelectorAll(".menulist [role=menuitem]").length > 1`);
        await evaluate(`document.querySelectorAll(".menulist [role=menuitem]")[1].click()`);
        // The menu gives the focus back to its button; a test starts outside the menu bar (F10 there would leave it).
        await app.waitFor(`!document.querySelector(".menulist")`);
        await evaluate(`document.activeElement?.blur()`);
      }
      await app.waitFor(`document.documentElement.dataset.theme === ${JSON.stringify(theme)}`);
    },
    sleep,
    async close() {
      // Only the process this test started: closed through Playwright, then its tree is killed by pid if it lingers.
      await Promise.race([electronApp.close().catch(() => {}), sleep(3000)]);
      if (child.pid && child.exitCode === null) {
        if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
        else child.kill();
      }
      await sleep(300);
      // Retries while Chromium still holds a lock; a folder that stays locked goes at process exit.
      if (!options.userData) removeTempDir(userData);
    },
  };

  // A first start (level: null) shows the setup first; the test opens the project itself after answering it.
  if (options.project && options.level !== null) {
    await app.waitFor(`document.querySelector(".grid tbody tr")`, 60000);
    app.timings.welcomeMs = Date.now() - spawned;
    const opening = Date.now();
    await app.click(".grid tbody tr", undefined, { double: true });
    await app.waitFor(`document.querySelector(".rail, .codeview")`, 60000);
    app.timings.openMs = Date.now() - opening;
    // The app tells the agent side what is open (presence-app.json) a moment after the project shows; a test that asks the
    // app to show a screen (showInApp) needs it, so launchApp returns once the file is fresh.
    const presence = join(options.project, ".mcedge", "live", "presence-app.json");
    for (const end = Date.now() + 15000; Date.now() < end; await sleep(100)) {
      try {
        if (Date.parse(JSON.parse(readFileSync(presence, "utf8")).at) >= opening) break;
      } catch {
        // not written yet
      }
    }
  }
  return app;
}

/** Runs a test body and always closes the app, exiting non-zero on failure. */
export async function run(body: (app: App) => Promise<void>, options: LaunchOptions = {}): Promise<void> {
  const app = await launchApp(options);
  try {
    // The GUI editor's properties card folds the long fields behind "All properties" (Q352 phase 5); these tests use the long ones.
    await app.eval(`localStorage.setItem("mcedge.ui.gui.allProps", "1")`);
    await body(app);
    console.log("PASS");
  } catch (error) {
    console.error("FAIL", error);
    await app.shot("tools/ui-test/last-failure.png").catch(() => {});
    process.exitCode = 1;
  } finally {
    await app.close();
  }
}

export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`assertion failed: ${message}`);
}

/** Q352 phase 5: opens the GUI editor's size and zoom popover (canvas size, grid, snap, zoom; an overlay's HUD and screen preview); leaves an open one open. */
/** Q352 phase 7: opens the details drawer of a list view (Tags, Variables, Resources, the Settings lists) from its Details button; no-op while it is open. */
export async function openDetails(app: App): Promise<void> {
  await app.eval(`(() => { if (document.querySelector(".view .griddrawer")) return; [...document.querySelectorAll(".view .findbar .abtn")].find((b) => /^(Details|Ayrıntılar)$/.test(b.textContent.trim()))?.click(); })()`);
  await app.waitFor(`document.querySelector(".view .griddrawer")`, 5000);
}

export async function openBadge(app: App): Promise<void> {
  if (!(await app.eval<boolean>(`!!document.querySelector(".dk-badgepop")`))) await app.click(".dk-badgebtn");
}

/** Q352 phase 5: opens the align edges beside the floating selection bar; leaves an open row open. */
export async function openAlign(app: App): Promise<void> {
  if (!(await app.eval<boolean>(`!!document.querySelector(".gselaligns")`))) await app.click(".gselbar .abtn[aria-haspopup]");
}

/** Q352 phase 3: the element grid's New folder lives in the + New popup (context bar); leaves the folder name box open. */
export async function newGridFolder(app: App): Promise<void> {
  await app.click(".ctxlead .abtn.primary");
  await app.click(".addpop [data-testid=new-folder]");
  await app.waitFor(`document.querySelector(".foldername")`);
}

/** Opens an inspector section of the GUI or texture editor (Q278) by its title; leaves an open one open. */
export async function openSection(app: App, title: string): Promise<void> {
  const open = await app.eval<boolean | null>(`(() => {
    const b = [...document.querySelectorAll(".dk-sech > button")].find((e) => e.querySelector("span")?.textContent === ${JSON.stringify(title)});
    return b ? b.getAttribute("aria-expanded") === "true" : null;
  })()`);
  if (open === null) {
    // The GUI editor's Screen and Overlay settings are a page of the context bar since Q352 phase 5.
    if (await app.eval<boolean>(`!!document.querySelector(".ctxpage[data-page=settings]")`)) return void (await app.click(".ctxpage[data-page=settings]"));
    throw new Error(`no inspector section ${title}`);
  }
  if (!open) await app.click(".dk-sech > button", title);
}

/** Page-side expression for the text of an element whose words are drawn on a canvas (GUI editor labels): textContent plus the canvases' aria-labels. */
export const textOf = (variable: string): string => `(${variable}.textContent + [...${variable}.querySelectorAll("canvas[aria-label]")].map((c) => c.getAttribute("aria-label")).join("")).trim()`;

/** Q364: Resources lists start with every folder collapsed; opens them all (subfolders appear as their parent opens) so a test can reach the items. */
export async function expandFolders(app: App): Promise<void> {
  for (let round = 0; round < 12; round++) {
    const clicked = await app.eval<number>(`(() => { const c = [...document.querySelectorAll('.gfold[aria-expanded="false"]')]; c.forEach((b) => b.click()); return c.length; })()`);
    if (!clicked) return;
    await app.sleep(150);
  }
}
