import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { forgetFonts } from "./fonts/textFont.ts";
import {
  clientRunKey, clientRunPlayer, codeRunKey, isRunKey, runKey, type AgentTask, type ApprovalRequest, type ClientRunOptions, type CodeProjectInfo, type ApprovalChoice, type EngineInfo, type GradleMode, type LiveState, type TaskSource, type Opened, type Preferences, type ProjectSnapshot, type ResourceKind, type StarterCard,
} from "../../shared/api.ts";
import { api } from "./api.ts";
import { mayLeave } from "./leaving.ts";
import type { Commands } from "./commands.ts";
import { BottomPanel, isAgents, type AgentsPanelId, type PanelId } from "./components/BottomPanel.tsx";
import { AgentsView } from "./components/AgentsView.tsx";
import { ElementEditor } from "./components/ElementEditor.tsx";
import { ExportDialog } from "./components/ExportDialog.tsx";
import { NewTaskDialog } from "./components/AgentTasks.tsx";
import { LocalizationView } from "./components/LocalizationView.tsx";
import { MenuBar } from "./components/MenuBar.tsx";
import { CODE_SECTIONS, Rail, type Section } from "./components/Rail.tsx";
import { GitView } from "./git/GitView.tsx";
import { ResourcesView } from "./components/ResourcesView.tsx";
import { SettingsView } from "./components/SettingsView.tsx";
import { StatusBar } from "./components/StatusBar.tsx";
import { TagsView } from "./components/TagsView.tsx";
import { VariablesView } from "./components/VariablesView.tsx";
import { Welcome } from "./components/Welcome.tsx";
import { Workspace } from "./components/Workspace.tsx";
import { elementName, findElement, type ElementRef, type EngineBuild } from "./model.ts";
import { LAYOUTS, layoutOf, type LayoutId } from "./layouts.ts";
import { applyPreferences, DEFAULT_PREFERENCES } from "./preferences.ts";
import { agentFocus } from "./live/timeline.ts";
import { useNow } from "./live/useNow.ts";
import { parseScreen, SHOW_FRESH_MS } from "../../../src/live/screen.ts";
import { PreferencesDialog } from "./components/PreferencesView.tsx";
import { SetupDialog } from "./components/SetupDialog.tsx";
import { TourPanel } from "./components/TourPanel.tsx";
import { hidden } from "./experience.ts";
import { NewProjectDialog } from "./components/NewProjectDialog.tsx";
import { StarterDialog } from "./components/StarterGallery.tsx";
import { Dialog, NamedByBar, PanelGrip, SectionName } from "./components/ui.tsx";
import { setTypeCatalog } from "./types.ts";
import { hasDraft, hasUnsaved, mountedSaver, restoreDrafts } from "./textures/drafts.ts";
import { t } from "./strings.ts";
import { NewTextureDialog } from "./textures/NewTextureDialog.tsx";
import { CreatePackDialog } from "./components/CreatePackDialog.tsx";
import { EnginesDialog } from "./components/EnginesDialog.tsx";
import { DataListsDialog, GradleTaskDialog, ImportMcreatorDialog, ImportZipDialog, RunClientDialog } from "./components/ToolDialogs.tsx";
import { nextPlayer } from "../../../src/build/players.ts";
import { TextureEditor } from "./textures/TextureEditor.tsx";
import { appendBuildLine, flushBuildLog, getBuildLines, resetBuildLog } from "./buildLog.ts";
import { invalidateTexture } from "./hooks/useTexture.ts";
import { AboutDialog, ConnectAgentDialog, DocsDialog, KeyboardShortcutsDialog, NoticeDialog, type Notice } from "./components/HelpDialogs.tsx";
import { gameRunning, UpdateDialog } from "./components/Updates.tsx";
import { ReportBugDialog } from "./components/ReportBugDialog.tsx";
import { AgentRunDialog } from "./components/AgentRunDialog.tsx";
import type { ResourceTab } from "./components/ResourcesView.tsx";
import { QuickOpen } from "./components/QuickOpen.tsx";
import { reveal } from "./hooks/reveal.ts";
import { useUnusedTranslations } from "./hooks/useUnusedTranslations.ts";
import { useAiPanel } from "./hooks/useAiPanel.ts";
import type { QuickItem } from "../../../src/ir/quickSearch.ts";
import { editorsToClose, MAX_OPEN_EDITORS } from "./openEditorCap.ts";
import { ContextBar, elementTab, parseTab, SectionEditors, tabExists, tabSection, textureTab, useClosedGroups, type TabKey } from "./components/EditorTabs.tsx";
import { reason } from "./ipcError.ts";

/** Monaco is big: it loads when the first code project opens. */
const CodeWorkspace = lazy(() => import("./code/CodeWorkspace.tsx").then((m) => ({ default: m.CodeWorkspace })));

/** Where the theme lived before preferences moved to the user data folder; read once as the starting theme. */
const LEGACY_THEME_KEY = "mcedge.theme";

export function App() {
  const [snapshot, setSnapshot] = useState<ProjectSnapshot>();
  /**
   * A snapshot a save or reload of the open project brings back. One that arrives after that project was closed or
   * another one opened (a save on its way, a reload) is dropped instead of bringing the old project back (Q332).
   */
  const takeSnapshot = useCallback((next: ProjectSnapshot) => setSnapshot((current) => (current?.dir === next.dir ? next : current)), []);
  const [openError, setOpenError] = useState(false);
  const [engines, setEngines] = useState<EngineInfo[]>([]);
  /** An engine the open project targets that is not active: offered once per project. */
  const [engineOffer, setEngineOffer] = useState<string>();
  /** The engine whose download the Engines dialog starts with. */
  const [engineStart, setEngineStart] = useState<string>();
  const [engineId, setEngineId] = useState("");
  const [open, setOpen] = useState<ElementRef>();
  /** Elements an editor opened another one from (a procedure from its field): Back returns to them in turn. */
  const [backTo, setBackTo] = useState<ElementRef[]>([]);
  useEffect(() => void (!open && setBackTo([])), [open]);
  const [selected, setSelected] = useState<ElementRef>();
  const [usage, setUsage] = useState<string>();
  const [section, setSection] = useState<Section>("elements");
  const [panel, setBottomPanel] = useState<PanelId>();
  /** The Agents side panel (Q428): open when set; the name says where it starts (the latest session, the tasks). */
  const [agentsPanel, setAgentsPanel] = useState<AgentsPanelId>();
  /** The Agents names open the side panel, every other one a tab of the bottom panel. */
  const setPanel = (next: PanelId | AgentsPanelId | undefined) => (isAgents(next) ? setAgentsPanel(next) : setBottomPanel(next));
  const unusedTranslations = useUnusedTranslations(snapshot, engineId, panel === "problems");
  /** The tab the status bar double click brings back (Q209); Problems until one was viewed. */
  const lastPanel = useRef<PanelId>("problems");
  if (panel) lastPanel.current = panel;
  const [builds, setBuilds] = useState<Record<string, EngineBuild>>({});
  const [preferences, setPreferencesState] = useState<Preferences>();
  const [typesLoaded, setTypesLoaded] = useState<string>();
  const [exporting, setExporting] = useState(false);
  /** Counts Ctrl+Shift+A presses: the Agents panel shows the AI assistant and focuses its input (Q239). */
  const [aiFocus, setAiFocus] = useState(0);
  /** A message the AI assistant's input box starts with (Ask the AI on an explained build error, Q246). */
  const [aiDraft, setAiDraft] = useState<{ text: string; n: number }>();
  /** The field a build error points at: the open element's editor shows its page and highlights the row (Q246). */
  const [fieldReveal, setFieldReveal] = useState<{ target: string; field: string; n: number }>();
  /** Texture open in the texture editor, which then replaces the section view. */
  const [painting, setPainting] = useState<string>();
  const [newTexture, setNewTexture] = useState(false);
  const [packDialog, setPackDialog] = useState(false);
  const [resourceTab, setResourceTab] = useState<ResourceTab>("textures");
  // The starter of the template gallery the New project dialog starts from (Q252).
  const [starter, setStarter] = useState<StarterCard>();
  const [dialog, setDialog] = useState<"about" | "docs" | "preferences" | "shortcuts" | "updates" | "connectAgent" | "reportBug" | "newProject" | "starters" | "dataLists" | "engines" | "gradleTask" | "importZip" | "importMcreator" | "quickOpen" | "runClient">();
  const [prefsSection, setPrefsSection] = useState<"ai">();
  /** Ctrl+N asked for the New popup; the element list opens it once and clears this. */
  const [newRequest, setNewRequest] = useState(false);
  const [notice, setNotice] = useState<Notice>();
  /** A plain Gradle mod open in code project mode (then there is no snapshot). */
  const [code, setCode] = useState<CodeProjectInfo>();
  const [codeSection, setCodeSection] = useState<"code" | "git">("code");
  /** Live co-editing: what an AI agent did over MCP. */
  const [live, setLive] = useState<LiveState>({ entries: [] });
  /** Tasks for the agent (.mcedge/tasks), the source of a task being created, and a timeline step to show (KUYRUK 146). */
  const [tasks, setTasks] = useState<AgentTask[]>([]);
  const [newTask, setNewTask] = useState<TaskSource>();
  const [timelineShow, setTimelineShow] = useState<{ session: string; step: number }>();
  /** Editor tabs (KUYRUK 130): open elements and textures in order, and the history Alt+Left / Alt+Right walk. */
  const [tabs, setTabs] = useState<TabKey[]>([]);
  const history = useRef<{ keys: TabKey[]; at: number; walking: boolean }>({ keys: [], at: -1, walking: false });
  /** Editors from the least to the most recently shown (Q379); the notice that every editor over the cap is unsaved (shown once per time over). */
  const recentTabs = useRef<TabKey[]>([]);
  const capNoted = useRef(false);
  const [capNote, setCapNote] = useState(false);
  /** "typeId:id" of the element whose editor is mounted. */
  const openedElement = useRef<string>(undefined);

  const setPreferences = (next: Preferences) => {
    applyPreferences(next);
    setPreferencesState(next);
    void api.setPreferences(next);
    void api.setTitleBarTheme(next.look === "modern" ? `modern-${next.theme}` : next.theme);
  };
  const theme = preferences?.theme ?? "dark";
  // Choosing a layout preset (Q429) applies what CSS cannot: Focus closes the panels. The first value (loaded preferences) is not a choice.
  const layout = preferences && layoutOf(preferences);
  const seenLayout = useRef<LayoutId>(undefined);
  useEffect(() => {
    if (!layout) return;
    if (seenLayout.current && seenLayout.current !== layout) {
      if (LAYOUTS[layout].closePanels) (setBottomPanel(undefined), setAgentsPanel(undefined));
    }
    seenLayout.current = layout;
  }, [layout]);
  const languageCode = preferences?.language;

  // A section or panel Simple mode hides (Q244), shown before the switch or asked for by an agent, falls back to one it keeps.
  useEffect(() => {
    if (hidden("sections", section)) setSection("elements");
    if (hidden("sections", codeSection)) setCodeSection("code");
    if (panel && hidden("panels", panel)) setPanel("build");
  }, [preferences?.mode, section, codeSection, panel]);

  // Element type labels can be translated, so the catalog follows the language.
  useEffect(() => {
    if (!languageCode) return;
    api.elementTypes(languageCode).then((catalog) => {
      setTypeCatalog(catalog);
      catalog.problems.forEach((problem) => console.warn(`element type: ${problem}`));
      setTypesLoaded(languageCode);
    });
  }, [languageCode]);

  useEffect(() => {
    api.getPreferences().then((saved) => {
      const legacy = readStorage(LEGACY_THEME_KEY);
      setPreferences(saved ?? { ...DEFAULT_PREFERENCES, theme: legacy === "light" ? "light" : "dark" });
    });
    api.listEngines().then((list) => {
      setEngines(list);
      setEngineId((current) => current || list.find((e) => e.active)?.id || "");
    });
    return api.onBuildEvent((event) => {
      // Lines go to the log store (batched, capped); only a start or an end changes the root state.
      if (event.type === "line") {
        appendBuildLine(event.engineId, event.line);
        setBuilds((all) => (all[event.engineId] ? all : { ...all, [event.engineId]: { status: "waiting" } }));
        return;
      }
      if (event.type === "start") resetBuildLog(event.engineId);
      else flushBuildLog();
      setBuilds((all) => {
        const prev = all[event.engineId] ?? { status: "waiting" };
        if (event.type === "start") return { ...all, [event.engineId]: { status: "running" } };
        return { ...all, [event.engineId]: { ...prev, status: event.ok ? "ok" : "failed", jar: event.jar, stopped: event.stopped } };
      });
    });
  }, []);

  const busy = (key: string) => ["running", "waiting"].includes(builds[key]?.status ?? "");
  const building = Object.keys(builds).some((key) => !isRunKey(key) && busy(key));
  const running = code ? busy(codeRunKey("client")) : busy(clientRunKey(engineId));
  const serverRunning = busy(runKey(engineId, "server"));
  /** Players with a client of the selected engine starting or running (KUYRUK 190). */
  const players = Object.keys(builds).filter((key) => busy(key) && clientRunPlayer(key) && clientRunKey(engineId, clientRunPlayer(key)) === key)
    .map((key) => clientRunPlayer(key)!);
  const startClient = (options: ClientRunOptions = {}) => {
    if (!snapshot) return;
    resetBuildLog(clientRunKey(engineId, options.player));
    void api.setEngine(snapshot.dir, engineId, true);
    setBuilds((all) => ({ ...all, [clientRunKey(engineId, options.player)]: { status: "waiting" } }));
    setPanel("build");
    void api.runClient(snapshot.dir, engineId, options);
  };
  /** Builds start a fresh set of entries but keep the logs of runs still going (client, server, console). */
  const startBuilds = (ids: string[]) => {
    ids.forEach(resetBuildLog);
    setBuilds((all) => ({
      ...Object.fromEntries(Object.entries(all).filter(([key]) => isRunKey(key) && busy(key))),
      ...Object.fromEntries(ids.map((id) => [id, { status: "waiting" as const }])),
    }));
  };
  /** Stops a client (or the debug client, which has the Dev client's key) or a server run by its build-event key. */
  const stopRun = (key: string) => {
    if (clientRunPlayer(key)) void api.stopClient(key);
    void api.stopGradle(key);
  };
  const gradle = (mode: GradleMode, args: string[] = []) => {
    if (!snapshot) return;
    const server = mode === "server" || mode === "debugServer";
    const key = runKey(engineId, mode === "debug" ? "client" : server ? "server" : "gradle");
    resetBuildLog(key);
    if (mode === "debug" || server) void api.setEngine(snapshot.dir, engineId, true);
    setBuilds((all) => ({ ...all, [key]: { status: "waiting" } }));
    setPanel(mode === "console" || mode === "reload" ? "gradle" : "build");
    void api.runGradle(snapshot.dir, engineId, mode, args);
  };
  const importResources = async (kind: ResourceKind, entity?: boolean) => {
    if (!snapshot) return;
    setOpen(undefined);
    setPainting(undefined);
    setSection("resources");
    setResourceTab(kind === "sound" ? "sounds" : kind === "model" ? "models" : kind === "font" ? "fonts" : "structures");
    const result = await api.importResources(snapshot.dir, kind, entity);
    if (!result) return;
    // A font imported again under its old name is drawn anew (Q359).
    if (kind === "font") forgetFonts();
    setSnapshot(result.snapshot);
    if (result.warnings.length) setNotice({ title: t("notice.importTitle"), lines: [t("notice.imported", { count: result.imported.length }), ...result.warnings] });
  };
  // The engines the open project targets (mod.engines, KUYRUK 126); all when it names none.
  const targets = snapshot?.project.mod.engines;
  const active = useMemo(() => engines.filter((e) => e.active), [engines]);
  const projectEngines = targets?.length ? active.filter((e) => targets.includes(e.id)) : active;
  useEffect(() => {
    // None of the project's engines is active: no engine is selected, and nothing builds until one is.
    if (engines.length && !projectEngines.some((e) => e.id === engineId) && engineId !== (projectEngines[0]?.id ?? "")) setEngineId(projectEngines[0]?.id ?? "");
  }, [projectEngines, engineId, engines]);
  // The engine last selected and run in the project (Q366) comes back when it opens, also after switching projects; a
  // project with none saved keeps the current one. A saved engine the project no longer targets is ignored.
  const savedDir = snapshot?.dir;
  const targetsKey = targets?.join(",") ?? "";
  useEffect(() => {
    if (!savedDir || !engines.length) return;
    let current = true;
    void api.getEngine(savedDir).then((saved) => {
      if (current && saved && active.some((e) => e.id === saved) && (!targets?.length || targets.includes(saved))) setEngineId(saved);
    });
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedDir, engines, targetsKey]);
  // A project made for engines that are not active here offers to activate them, until the user says not now.
  const missing = targets?.filter((id) => engines.some((e) => e.id === id && !e.active)) ?? [];
  const missingKey = missing.join(",");
  useEffect(() => {
    setEngineOffer(undefined);
    if (!savedDir || !missingKey) return;
    let current = true;
    void api.uiState(`engineOffer:${savedDir}`).then((declined) => current && setEngineOffer(missingKey.split(",").find((id) => !(declined as string[] | undefined)?.includes(id))));
    return () => { current = false; };
  }, [savedDir, missingKey]);
  const declineEngine = async (id: string) => {
    setEngineOffer(undefined);
    const key = `engineOffer:${savedDir}`;
    await api.setUiState(key, [...(((await api.uiState(key)) as string[] | undefined) ?? []), id]);
  };
  const refreshEngines = () => void api.listEngines().then(setEngines);
  /** The user's own choice in the engine menu: remembered for the project. */
  const chooseEngine = (id: string) => {
    setEngineId(id);
    if (savedDir) void api.setEngine(savedDir, id);
  };
  const load = (opened: Opened) => {
    if (opened.kind === "mcedge") void restoreDrafts(opened.snapshot.dir);
    setCode(opened.kind === "code" ? opened.project : undefined);
    setSnapshot(opened.kind === "mcedge" ? opened.snapshot : undefined);
    setOpen(undefined);
    setSelected(undefined);
    setUsage(undefined);
    setPainting(undefined);
    setSection("elements");
    setTabs([]);
    history.current = { keys: [], at: -1, walking: false };
    // The tabs open when the project was last closed come back, the active one shown.
    if (opened.kind === "mcedge") {
      const dir = opened.snapshot.dir;
      void api.uiState(`tabs:${dir}`).then((saved) => {
        const state = saved as { tabs?: TabKey[]; active?: TabKey } | undefined;
        const kept = (state?.tabs ?? []).filter((key) => tabExists(opened.snapshot, key));
        setTabs(kept);
        if (state?.active && kept.includes(state.active)) showTab(state.active);
      });
    }
  };

  /** Code project mode: build, run and export go to the Gradle mod's own wrapper. */
  const codeBuild = (then?: (jar?: string) => void) => {
    if (!code) return;
    resetBuildLog(codeRunKey("build"));
    setBuilds((all) => ({ ...all, [codeRunKey("build")]: { status: "waiting" } }));
    setPanel("build");
    void api.codeBuild(code.dir).then(then);
  };
  /** Shows a tab's editor (the element or texture it names), in the section the left menu lists it under (Q358). */
  const showTab = (key: TabKey) => {
    const tab = parseTab(key);
    if (!tab) return;
    setBackTo([]);
    setSection(tabSection(key));
    if (tab.kind === "texture") return (setOpen(undefined), setPainting(tab.path));
    setPainting(undefined);
    setSelected({ typeId: tab.typeId, id: tab.id });
    setOpen({ typeId: tab.typeId, id: tab.id });
  };
  const activeTab = painting ? textureTab(painting) : open ? elementTab(open.typeId, open.id) : undefined;
  /** Leaves the shown element editor: back to the element it was opened from, else to the list. */
  const goBack = () => {
    const previous = backTo.at(-1);
    setBackTo(backTo.slice(0, -1));
    if (previous) setSelected(previous);
    setOpen(previous);
  };
  /** Closes tabs; closing the shown one shows its right neighbour, else its left one, else the section. */
  const closeTabs = (keys: TabKey[]) => {
    const left = tabs.filter((k) => !keys.includes(k));
    if (activeTab && keys.includes(activeTab)) {
      const index = tabs.indexOf(activeTab);
      const next = tabs.slice(index + 1).find((k) => left.includes(k)) ?? tabs.slice(0, index).reverse().find((k) => left.includes(k));
      if (next) showTab(next);
      else (setOpen(undefined), setPainting(undefined), setBackTo([]));
    }
    setTabs(left);
  };
  const closeRef = useRef(closeTabs);
  closeRef.current = closeTabs;
  const [closedGroups, toggleGroup] = useClosedGroups();
  /** An element to show in the grid (an open editor's "Show in Mod elements", Q358); the grid clears it. */
  const [revealElement, setRevealElement] = useState<ElementRef>();
  /** Shows what an open editor names in its section's list; the editor stays open. */
  const revealTab = (key: TabKey) => {
    const tab = parseTab(key);
    if (!tab) return;
    setOpen(undefined);
    setPainting(undefined);
    setBackTo([]);
    if (tab.kind === "texture") return (setSection("resources"), setResourceTab("textures"), reveal("textures", tab.path));
    const ref = { typeId: tab.typeId, id: tab.id };
    setSection("elements");
    setSelected(ref);
    setRevealElement(ref);
  };
  /**
   * Save and close (Q358): an element editor saves as it goes and closing writes what is waiting; a texture with unsaved
   * strokes (shown, or kept as a draft) is shown and saved through its editor first, and stays open when that fails.
   */
  const saveAndClose = async (key: TabKey) => {
    const tab = parseTab(key);
    if (tab?.kind === "texture" && snapshot && (painting === tab.path || hasDraft(snapshot.dir, tab.path))) {
      // A texture shown from its draft is saved once its editor holds the draft's strokes; if that never happens it stays open.
      const fromDraft = painting !== tab.path;
      if (fromDraft) showTab(key);
      const saver = await mountedSaver(snapshot.dir, tab.path, (s) => !fromDraft || s.dirty());
      if (!saver || (saver.dirty() && !(await saver.save()))) return;
    }
    closeRef.current([key]);
  };
  /** Alt+Left / Alt+Right: the previous or next editor shown, skipping ones deleted since. */
  const walk = (step: number) => {
    const h = history.current;
    for (let at = h.at + step; at >= 0 && at < h.keys.length; at += step) {
      if (!snapshot || !tabExists(snapshot, h.keys[at])) continue;
      h.at = at;
      h.walking = true;
      showTab(h.keys[at]);
      return;
    }
  };
  // Every editor shown gets a tab and a history entry.
  useEffect(() => {
    if (!activeTab) return;
    recentTabs.current = [...recentTabs.current.filter((k) => k !== activeTab), activeTab];
    setTabs((all) => (all.includes(activeTab) ? all : [...all, activeTab]));
    const h = history.current;
    if (h.walking) h.walking = false;
    else if (h.keys[h.at] !== activeTab) (h.keys = [...h.keys.slice(0, h.at + 1), activeTab], h.at = h.keys.length - 1);
  }, [activeTab]);
  // Q379: past the cap the least recently used clean editor closes; unsaved ones stay and say so once.
  useEffect(() => {
    if (!snapshot) return;
    const { close, overCap } = editorsToClose(tabs, recentTabs.current, activeTab, (key) => {
      const tab = parseTab(key);
      return tab?.kind === "texture" && hasUnsaved(snapshot.dir, tab.path);
    });
    if (close.length) closeRef.current(close);
    if (tabs.length <= MAX_OPEN_EDITORS) capNoted.current = false;
    else if (overCap && !capNoted.current) (capNoted.current = true, setCapNote(true));
  }, [tabs, activeTab]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!capNote) return;
    const timer = setTimeout(() => setCapNote(false), 8000);
    return () => clearTimeout(timer);
  }, [capNote]);
  // Tabs of deleted or renamed elements and textures go (the shown one keeps its editor, which reports the deletion).
  useEffect(() => {
    if (snapshot) setTabs((all) => all.filter((k) => k === activeTab || tabExists(snapshot, k)));
  }, [snapshot]); // eslint-disable-line react-hooks/exhaustive-deps
  // Remembered per project for the next time it opens.
  useEffect(() => {
    if (projectDirRef.current) void api.setUiState(`tabs:${projectDirRef.current}`, tabs.length ? { tabs, active: activeTab } : undefined);
  }, [tabs, activeTab]);
  const projectDirRef = useRef<string>(undefined);
  projectDirRef.current = snapshot?.dir;

  // A project that cannot be opened (a newer schema, an unreadable file) says why instead of failing silently (Q337).
  const opening = async (open: () => Promise<void>) => {
    try { await open(); } catch (e) { setNotice({ title: t("notice.openFailed"), lines: [reason(e)] }); }
  };

  const cmd: Commands = {
    hasProject: !!snapshot,
    openAiPanel: () => (setPanel("agents"), setAiFocus((n) => n + 1)),
    codeMode: !!code,
    building,
    running,
    canBuild: ((!!snapshot && !!engineId) || !!code?.wrapper) && !building,
    canRun: ((!!snapshot && !!engineId) || !!code?.wrapper) && !building && !running,
    theme,
    // Leaving the open project first writes what is waiting and asks about unsaved code files (Q333).
    openProject: async () => {
      if (!(await mayLeave())) return;
      const next = await api.openProjectDialog().catch((e: unknown) => (setNotice({ title: t("notice.openFailed"), lines: [reason(e)] }), undefined));
      // Cancel (undefined) is no error and clears an older one; null is a folder that is not a project.
      setOpenError(next === null);
      if (next) load(next);
    },
    openExample: async () => void (await mayLeave() && await opening(async () => load(await api.openProject(await api.exampleProjectDir())))),
    openRecent: async (dir) => void (await mayLeave() && await opening(async () => load(await api.openProject(dir)))),
    closeProject: async () => void (await mayLeave() && (setSnapshot(undefined), setCode(undefined))),
    openProjectFolder: () => { const dir = snapshot?.dir ?? code?.dir; if (dir) void api.openProjectFolder(dir); },
    openRunFolder: (what) => { if (snapshot && engineId) void api.openRunFolder(snapshot.dir, engineId, what); },
    build: (all) => {
      if (code) return codeBuild();
      if (!snapshot) return;
      const ids = all ? projectEngines.map((e) => e.id) : [engineId];
      startBuilds(ids);
      setPanel("build");
      api.build(snapshot.dir, ids);
    },
    regenerate: () => {
      if (!snapshot) return;
      startBuilds([engineId]);
      setPanel("build");
      void api.regenerate(snapshot.dir, [engineId]);
    },
    exportJar: () => {
      if (snapshot) return setExporting(true);
      if (!code) return;
      resetBuildLog(codeRunKey("build"));
    setBuilds((all) => ({ ...all, [codeRunKey("build")]: { status: "waiting" } }));
      setPanel("build");
      void api.codeExport(code.dir).then((file) => file && setNotice({ title: t("code.exportTitle"), lines: [t("code.exported", { path: file })], path: file }));
    },
    run: () => {
      if (code) {
        resetBuildLog(codeRunKey("client"));
        setBuilds((all) => ({ ...all, [codeRunKey("client")]: { status: "waiting" } }));
        setPanel("build");
        return void api.codeRun(code.dir);
      }
      startClient();
    },
    stop: () => (code ? void api.codeStop() : stopRun(clientRunKey(engineId))),
    serverRunning,
    runAnotherClient: () => snapshot && setDialog("runClient"),
    joinServer: () => startClient({ player: nextPlayer(players), join: true }),
    debugClient: () => gradle("debug"),
    runServer: () => gradle("server"),
    debugServer: () => gradle("debugServer"),
    stopServer: () => void api.stopGradle(runKey(engineId, "server")),
    gradleConsole: () => setPanel("gradle"),
    reloadGradle: () => gradle("reload"),
    importResources: (kind, entity) => void importResources(kind, entity),
    exportWorkspace: async () => {
      if (!snapshot) return;
      const result = await api.exportWorkspace(snapshot.dir);
      if (result) setNotice({ title: t("notice.exportTitle"), lines: [t("notice.exported", { count: result.count })], path: result.file });
    },
    newProject: async () => void (await mayLeave() && setDialog("newProject")),
    showPreferences: () => { setPrefsSection(undefined); setDialog("preferences"); },
    showDocs: () => setDialog("docs"),
    showAbout: () => setDialog("about"),
    showShortcuts: () => setDialog("shortcuts"),
    quickOpen: () => snapshot && setDialog("quickOpen"),
    checkUpdates: () => setDialog("updates"),
    openDeveloperDocs: () => void api.openExternal("https://github.com/SalihEfeTosunBayraktar/MCEdge/tree/main/docs"),
    connectAgent: () => setDialog("connectAgent"),
    startTour: () => {
      if (!preferences) return;
      // A closed tour continues where it stopped; a finished or skipped one starts over (it follows the project it finds).
      setPreferences({ ...preferences, tour: preferences.tour?.status === "paused" ? { ...preferences.tour, status: "active" } : { status: "active" } });
      if (!snapshot) setDialog("newProject");
    },
    reportBug: () => setDialog("reportBug"),
    newElement: () => snapshot && (setOpen(undefined), setPainting(undefined), setSection("elements"), setNewRequest(true)),
    closeEditor: activeTab ? () => closeTabs([activeTab]) : undefined,
    back: () => walk(-1),
    forward: () => walk(1),
    toggleTheme: () => preferences && setPreferences({ ...preferences, theme: theme === "dark" ? "light" : "dark" }),
    toggleSimpleMode: () => preferences && setPreferences({ ...preferences, mode: preferences.mode === "simple" ? "advanced" : "simple" }),
    go: (next) => (setOpen(undefined), setPainting(undefined), setSection(next)),
    showPanel: setPanel,
    createTexture: () => snapshot && setNewTexture(true),
    createPack: () => snapshot && setPackDialog(true),
    importMcreator: async () => void (await mayLeave() && setDialog("importMcreator")),
    importProjectZip: async () => void (await mayLeave() && setDialog("importZip")),
    showDataLists: () => setDialog("dataLists"),
    showEngines: () => setDialog("engines"),
    cancelTask: () => void api.cancelGradle(),
    clearGradleCaches: async () => {
      if (!snapshot) return;
      try {
        const removed = await api.clearGradleCaches(snapshot.dir);
        setNotice({ title: t("notice.cachesTitle"), lines: removed.length ? [t("notice.cachesCleared", { count: removed.length }), ...removed] : [t("notice.cachesNone")] });
      } catch (e) {
        setNotice({ title: t("notice.cachesTitle"), lines: [reason(e)] });
      }
    },
    runGradleTask: () => snapshot && setDialog("gradleTask"),
    editTexture: (path) => (setOpen(undefined), setPainting(path)),
  };

  // App-wide shortcuts (Help > Keyboard shortcuts): F5 run, Shift+F5 stop, Ctrl+B build, Ctrl+Shift+B build all, Ctrl+E export,
  // Ctrl+N new element, Ctrl+F the section's search, Ctrl+W close the editor (KUYRUK 128), Ctrl+, preferences (Q254). Enter, F2 and Delete belong to the element list.
  const cmdRef = useRef(cmd);
  cmdRef.current = cmd;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const c = cmdRef.current;
      const plain = e.ctrlKey && !e.shiftKey && !e.altKey;
      // Ctrl+N, Ctrl+F and Ctrl+W wait while a dialog is open.
      const free = !document.querySelector(".backdrop");
      const action =
        e.key === "F5" ? (e.shiftKey ? c.running && c.stop : c.canRun && c.run)
        : e.ctrlKey && e.code === "KeyB" ? c.canBuild && (() => c.build(e.shiftKey))
        : plain && e.code === "KeyE" ? c.canBuild && c.exportJar
        : plain && e.code === "KeyN" ? free && c.hasProject && c.newElement
        : plain && e.code === "KeyW" ? free && c.closeEditor
        : plain && e.code === "KeyK" ? free && c.hasProject && c.quickOpen
        : plain && e.code === "Comma" ? free && c.showPreferences
        : e.ctrlKey && e.shiftKey && !e.altKey && e.code === "KeyA" ? free && c.hasProject && c.openAiPanel
        : e.altKey && !e.ctrlKey && (e.key === "ArrowLeft" || e.key === "ArrowRight") && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)
          ? free && c.hasProject && (e.key === "ArrowLeft" ? c.back : c.forward)
        : plain && e.code === "KeyF" ? free && (() => {
          const input = document.querySelector<HTMLInputElement>(".content .findbar input:not(:disabled)");
          input?.focus();
          input?.select();
        })
        : undefined;
      if (action === undefined) return;
      e.preventDefault();
      if (action) action();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Closing the window writes what is waiting and asks about unsaved code files first (Q333).
  useEffect(() => api.onCloseRequest(() => void mayLeave().then(api.answerClose, () => api.answerClose(true))), []);
  // Live co-editing: files an AI agent (or any program) changes reload the project; the open editor merges them.
  const projectDir = snapshot?.dir;
  const ai = useAiPanel(projectDir);
  useEffect(() => {
    if (!projectDir) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The project files changed since the last reload: the main process reads only these again (Q303).
    const pending = new Set<string>();
    void api.liveState(projectDir).then(setLive);
    void api.agentTasks(projectDir).then(setTasks);
    // The problems of a save arrive after its reply, validated off the main process (Q469).
    const offIssues = api.onIssues(takeSnapshot);
    const off = api.onFsChange((change) => {
      if (change.dir !== projectDir) return;
      if (change.paths.some((p) => p.startsWith(".mcedge/live/"))) void api.liveState(projectDir).then(setLive);
      if (change.paths.some((p) => p.startsWith(".mcedge/tasks/"))) void api.agentTasks(projectDir).then(setTasks);
      // Every preview of a PNG changed on disk reloads (tiles, Resources, pickers).
      change.paths.filter((p) => p.endsWith(".png")).forEach((p) => invalidateTexture(projectDir, p));
      if (!change.paths.some((p) => !p.startsWith(".mcedge/"))) return;
      change.paths.filter((p) => !p.startsWith(".mcedge/")).forEach((p) => pending.add(p));
      clearTimeout(timer);
      timer = setTimeout(() => {
        const paths = [...pending];
        pending.clear();
        void api.reloadProject(projectDir, paths).then(takeSnapshot);
      }, 120);
    });
    return () => (off(), offIssues(), clearTimeout(timer));
  }, [projectDir]);
  // An agent asks to see a screen (editor_screenshot, KUYRUK 153): switch there, then confirm once it is drawn.
  const handledShow = useRef<string>(undefined);
  const [shown, setShown] = useState<{ id: string; error?: string }>();
  useEffect(() => {
    const request = live.show;
    if (!snapshot || !request || handledShow.current === request.id) return;
    handledShow.current = request.id;
    if (Date.now() - Date.parse(request.at) > SHOW_FRESH_MS) return;
    const screen = parseScreen(request.screen);
    let error: string | undefined;
    if (!screen) error = `unknown screen "${request.screen}"`;
    else if (screen.kind === "section") cmd.go(screen.section);
    else if (screen.kind === "resources") (cmd.go("resources"), setResourceTab(screen.tab));
    else if (screen.kind === "dialog") setDialog(screen.dialog);
    else if (screen.kind === "panel") setPanel(screen.panel);
    else if (!openTarget(`${screen.typeId}/${screen.id}`)) error = `no element ${screen.typeId}/${screen.id}`;
    setShown({ id: request.id, ...(error ? { error } : {}) });
    // Runs when a new request arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live.show, snapshot?.dir]);
  // Tell the agent (MCP collaborators tool) what the user has open, and which show request is on screen.
  const openKey = open ? `${open.typeId}/${open.id}` : painting ?? section;
  useEffect(() => {
    const dir = projectDir ?? code?.dir;
    if (!dir) return;
    const send = () => void api.livePresence(dir, openKey, shown);
    // Effects run after the paint; a short delay lets a dialog or editor that just mounted settle (images, fonts).
    const first = setTimeout(send, 150);
    const timer = setInterval(send, 20000);
    return () => (clearTimeout(first), clearInterval(timer));
  }, [projectDir, code?.dir, openKey, shown, preferences?.agentRuns]);
  // Agent runs waiting for the user (Q255): polled while a project is open (the files are tiny), one dialog at a time.
  const presenceDir = projectDir ?? code?.dir;
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  useEffect(() => {
    if (!presenceDir) return setApprovals([]);
    const poll = () => void api.liveApprovals(presenceDir).then((next) => setApprovals((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next)), () => {});
    poll();
    const timer = setInterval(poll, 1000);
    return () => clearInterval(timer);
  }, [presenceDir]);
  const askedFlash = useRef<string>(undefined);
  useEffect(() => {
    if (approvals[0] && askedFlash.current !== approvals[0].id) (askedFlash.current = approvals[0].id, void api.liveFlash());
  }, [approvals]);
  const answerRun = (answer: ApprovalChoice) => {
    const request = approvals[0];
    if (!request || !presenceDir) return;
    setApprovals((prev) => prev.filter((r) => r.id !== request.id));
    void api.liveAnswerApproval(presenceDir, request.id, answer);
  };
  // Changes only when a highlight or the agent state flips (20 s, 60 s), not on a clock of its own (Q303).
  const now = useNow(live);
  const agentAt = live.agent ? Date.parse(live.agent.at) : 0;
  const recentlyChanged = new Set(live.entries.filter((e) => now - Date.parse(e.at) < 20000 && e.target).map((e) => e.target!));
  const agent = snapshot && live.agent ? {
    client: live.agent.client, active: now - agentAt < 60000, recent: live.entries.filter((e) => now - Date.parse(e.at) < 60000 && e.changes?.length).length,
  } : undefined;
  /** The element and fields the agent works on right now, highlighted in the list and the open editor (KUYRUK 144). */
  const focus = snapshot ? agentFocus(live.entries, now) : undefined;
  /** Opens what a timeline row names: an element ("item/ruby") or a texture. */
  const openTarget = (target: string): boolean => {
    if (!snapshot) return false;
    if (snapshot.textures.includes(target)) return (cmd.editTexture(target), true);
    const slash = target.indexOf("/");
    const ref = { typeId: target.slice(0, slash), id: target.slice(slash + 1) };
    if (slash < 0 || !findElement(snapshot, ref)) return false;
    setPainting(undefined);
    setSelected(ref);
    setOpen(ref);
    return true;
  };

  /** Opens a quick open result where it lives: elements and textures in their editors, the rest in its section, searched for. */
  const openQuick = (item: QuickItem) => {
    const name = item.target.slice(item.target.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "");
    if (item.kind === "element") return void openTarget(item.target);
    if (item.kind === "texture") return cmd.editTexture(item.target);
    if (item.kind === "sound" || item.kind === "model" || item.kind === "structure") {
      cmd.go("resources");
      setResourceTab(item.kind === "sound" ? "sounds" : item.kind === "model" ? "models" : "structures");
      return reveal(item.kind === "sound" ? "sounds" : `files:${item.kind}`, name);
    }
    if (item.kind === "langKey") return (cmd.go("localization"), reveal("localization", item.target));
    if (item.kind === "variable") return (cmd.go("variables"), reveal("variables", item.target));
    cmd.go("tags");
    reveal("tags", item.label);
  };

  const engine = engines.find((e) => e.id === engineId);
  const element = snapshot && open && findElement(snapshot, open);
  // An open element deleted on disk keeps its editor, which asks what to do with unsaved edits.
  if (element && open) openedElement.current = `${open.typeId}:${open.id}`;
  return (
    // Remounted per language so memoized views pick up the new strings.
    // and per UI mode, so every view drops or brings back what Simple mode hides (Q244).
    <div className="app" key={`${languageCode}:${preferences?.mode ?? "advanced"}`}>
      <MenuBar cmd={cmd} projectName={snapshot?.project.mod.name ?? code?.name} engines={code ? [] : projectEngines} engineId={engineId} onEngineChange={chooseEngine} />
      {!preferences || typesLoaded !== languageCode ? null : code ? (
        <div className="body">
          <Rail active={codeSection} sections={CODE_SECTIONS} onSelect={(s) => setCodeSection(s === "git" ? "git" : "code")} />
          <main className="content">
            <SectionName.Provider value={t(`section.${codeSection}`)}>
            {/* The editor stays mounted while the Git view is shown, so open tabs and unsaved edits survive. */}
            <div className={`codehost ${codeSection === "code" ? "" : "hidden"}`}>
              <Suspense fallback={<p className="hint">{t("lazy.code")}</p>}>
                <CodeWorkspace key={code.dir} project={code} theme={theme} building={building} running={running}
                  onBuild={() => cmd.build(false)} onRun={cmd.run} onStop={cmd.stop} onExport={cmd.exportJar} />
              </Suspense>
            </div>
            {codeSection === "git" && <GitView dir={code.dir} onFilesChanged={() => undefined} />}
            </SectionName.Provider>
          </main>
        </div>
      ) : !snapshot ? (
        <Welcome error={openError} onPreferences={cmd.showPreferences} onOpen={cmd.openProject} onNew={cmd.newProject} onStarters={() => setDialog("starters")}
          onOpenExample={cmd.openExample} onOpenRecent={cmd.openRecent}
          tourOffer={preferences.level === "new" && !preferences.tour ? { onStart: cmd.startTour, onDecline: () => setPreferences({ ...preferences, tour: { status: "skipped" } }) } : undefined} />
      ) : (
        <div className="body">
          <Rail active={section} onSelect={cmd.go}
            editors={(s) => (
              <SectionEditors snapshot={snapshot} section={s} sectionName={t(`section.${s}`)} tabs={tabs} active={activeTab}
                closed={closedGroups} onToggleGroup={toggleGroup} onShow={showTab} onClose={closeTabs} onSaveClose={(key) => void saveAndClose(key)} onReveal={revealTab} />
            )} />
          <main className={`content ${tabs.length ? "withtabs" : ""}`}>
            {/* An editor has the context bar (Q352); a section view's find bar carries its crumb and main action (Q357). */}
            {activeTab && (
              <ContextBar snapshot={snapshot} sectionName={t(`section.${section}`)} active={activeTab}
                backName={backTo.length && !painting ? backName(snapshot, backTo.at(-1)!) : undefined}
                onShowSection={() => cmd.go(section)} onBack={goBack} />
            )}
            {painting ? (
              <TextureEditor key={painting} snapshot={snapshot} path={painting} onSaved={takeSnapshot}
                onClose={() => (setPainting(undefined), setSection("resources"))} />
            ) : open && (element || openedElement.current === `${open.typeId}:${open.id}`) ? (
              <ElementEditor key={`${open.typeId}:${open.id}`} snapshot={snapshot} target={open} onSaved={takeSnapshot}
                coverage={engine?.coverage} engineName={engine?.name ?? ""} engine={engine}
                onClose={goBack}
                onOpen={(ref) => (setBackTo([...backTo, open!]), setSelected(ref), setOpen(ref))}
                onDeleted={(name) => (setOpen(undefined), setNotice({ title: t("editor.deletedTitle"), lines: [t("editor.deletedClosed", { name })] }))}
                agentFields={focus?.target === `${open.typeId}/${open.id}` ? focus.fields : undefined} onNewTask={setNewTask}
                reveal={fieldReveal?.target === `${open.typeId}/${open.id}` ? fieldReveal : undefined} />
            ) : (
              // Every section is named by the find bar's first crumb (KUYRUK 122, Q352 phase 7, Q357).
              <SectionName.Provider value={t(`section.${section}`)}>
                <NamedByBar.Provider value={t(`section.${section}`)}>
                {section === "elements" && (
                  <Workspace newRequest={newRequest} onNewHandled={() => setNewRequest(false)} reveal={revealElement} onRevealHandled={() => setRevealElement(undefined)} snapshot={snapshot} coverage={engine?.coverage} engineName={engine?.name ?? ""} engineId={engineId} selected={selected} usage={usage} onSelect={setSelected} onOpen={setOpen}
                    onChanged={takeSnapshot} onClearUsage={() => setUsage(undefined)} live={recentlyChanged} agentOn={focus?.target}
                    onNewTask={setNewTask} />
                )}
                {section === "resources" && (
                  <ResourcesView snapshot={snapshot} onChanged={takeSnapshot} onCreate={cmd.createTexture} onEdit={cmd.editTexture}
                    tab={resourceTab} onTab={setResourceTab} onImport={cmd.importResources}
                    onSearchUsages={(path) => (setUsage(path), setSection("elements"))} />
                )}
                {section === "tags" && <TagsView snapshot={snapshot} onSaved={takeSnapshot} />}
                {section === "variables" && <VariablesView snapshot={snapshot} onSaved={takeSnapshot} />}
                {section === "localization" && <LocalizationView snapshot={snapshot} engineId={engineId} onSaved={takeSnapshot}
                  onOpenElement={(ref) => (setSelected(ref), setOpen(ref))} />}
                {section === "git" && <GitView dir={snapshot.dir} onFilesChanged={() => void api.reloadProject(snapshot.dir).then(takeSnapshot)} />}
                {section === "settings" && <SettingsView snapshot={snapshot} onSaved={takeSnapshot} />}
                </NamedByBar.Provider>
              </SectionName.Provider>
            )}
          </main>
          {snapshot && agentsPanel && (
            <aside className="agentsdock" aria-label={t("panel.agents")}>
              <PanelGrip />
              <AgentsView dir={snapshot.dir} snapshot={snapshot} live={live} now={now} panel={agentsPanel} onRouted={() => setAgentsPanel("agents")}
                onOpenTarget={openTarget} show={timelineShow} onConnect={() => setDialog("connectAgent")} onClose={() => setAgentsPanel(undefined)}
                ai={{ chat: ai, preferencesRev: preferences?.ai, onPreferences: () => { setPrefsSection("ai"); setDialog("preferences"); }, focusRequest: aiFocus, draft: aiDraft }}
                tasks={{ dir: snapshot.dir, tasks, entries: live.entries, onNewTask: setNewTask, onOpenTarget: openTarget,
                  onShowStep: (session, step) => (setTimelineShow({ session, step }), setAgentsPanel("activity")) }} />
            </aside>
          )}
        </div>
      )}
      {snapshot && newTask && (
        <NewTaskDialog dir={snapshot.dir} source={newTask} onCancel={() => setNewTask(undefined)}
          onCreated={() => (setNewTask(undefined), setPanel("tasks"), void api.agentTasks(snapshot.dir).then(setTasks))} />
      )}
      {snapshot && packDialog && (
        <CreatePackDialog snapshot={snapshot} onClose={() => setPackDialog(false)}
          onCreated={(next) => (setPackDialog(false), setSnapshot(next), cmd.go("elements"))} />
      )}
      {snapshot && newTexture && (
        <NewTextureDialog snapshot={snapshot} onCancel={() => setNewTexture(false)}
          onCreated={(next, path) => (setNewTexture(false), setSnapshot(next), cmd.editTexture(path))} />
      )}
      {snapshot && exporting && (
        <ExportDialog snapshot={snapshot} engines={projectEngines} engineId={engineId} builds={builds} onClose={() => setExporting(false)}
          onStart={startBuilds} />
      )}
      {(snapshot || code) && panel && (
        <BottomPanel panel={panel} issues={[...(snapshot?.issues ?? []), ...unusedTranslations.shown]} ignoredIssues={[...(snapshot?.ignoredIssues ?? []), ...unusedTranslations.ignored]}
          onProblemFix={snapshot && ((issue) => void api.removeUnusedTranslations(snapshot.dir, issue.path.replace(/^localization\./, ""), engineId || undefined).then(takeSnapshot))}
          onProblemAction={snapshot && ((action) => void api.updateProblems(snapshot.dir, action).then(takeSnapshot))} console={!!snapshot}
          scenariosDir={snapshot?.dir}
          profiler={snapshot && { dir: snapshot.dir, onOpen: openTarget, onRunClient: () => startClient({ profile: true }) }}
          onNewTask={snapshot ? setNewTask : undefined} builds={builds} engineId={engineId} onGradle={(args) => gradle("console", args)}
          onStopGradle={() => void api.stopGradle(runKey(engineId, "gradle"))} onStopRun={code ? undefined : stopRun} onSelect={setBottomPanel} onClose={() => setBottomPanel(undefined)} onReport={() => setDialog("reportBug")}
          explain={{ dir: snapshot?.dir ?? code!.dir, level: preferences?.level, mapped: !!snapshot,
            onOpen: (element, field) => { if (openTarget(element) && field) setFieldReveal({ target: element, field, n: Date.now() }); },
            onAsk: (text) => (setAiDraft({ text, n: Date.now() }), cmd.openAiPanel()) }} />
      )}
      {dialog === "starters" && <StarterDialog onPick={(card) => (setStarter(card), setDialog("newProject"))} onClose={() => setDialog(undefined)} />}
      {dialog === "newProject" && <NewProjectDialog engines={active} starter={starter} onCreated={(opened) => (setDialog(undefined), setStarter(undefined), load(opened))} onClose={() => (setDialog(undefined), setStarter(undefined))} />}
      {snapshot && preferences?.tour?.status === "active" && <TourPanel snapshot={snapshot} engineId={engineId} tour={preferences.tour} onChange={(tour) => setPreferences({ ...preferences, tour })} />}
      {preferences && !preferences.level && <SetupDialog preferences={preferences} onDone={setPreferences} />}
      {dialog === "preferences" && preferences && <PreferencesDialog openSection={prefsSection} preferences={preferences} onChange={setPreferences} onClose={() => setDialog(undefined)} />}
      {dialog === "about" && <AboutDialog onClose={() => setDialog(undefined)} />}
      {dialog === "docs" && <DocsDialog onClose={() => setDialog(undefined)} />}
      {dialog === "quickOpen" && snapshot && <QuickOpen snapshot={snapshot} onOpen={openQuick} onClose={() => setDialog(undefined)} />}
      {dialog === "shortcuts" && <KeyboardShortcutsDialog onClose={() => setDialog(undefined)} />}
      {dialog === "updates" && <UpdateDialog check gameRunning={gameRunning(builds)} onClose={() => setDialog(undefined)} />}
      {dialog === "connectAgent" && <ConnectAgentDialog dir={snapshot?.dir ?? code?.dir} onClose={() => setDialog(undefined)} />}
      {dialog === "reportBug" && <ReportBugDialog engineName={engine?.name ?? ""} buildLines={getBuildLines(Object.entries(builds).findLast(([, b]) => b.status === "failed")?.[0] ?? engineId)} onClose={() => setDialog(undefined)} />}
      {dialog === "dataLists" && <DataListsDialog onClose={() => setDialog(undefined)} />}
      {dialog === "engines" && <EnginesDialog start={engineStart} onChanged={refreshEngines} onClose={() => (setDialog(undefined), setEngineStart(undefined), refreshEngines())} />}
      {engineOffer && !dialog && (
        <Dialog title={t("engines.offerTitle", { engine: engines.find((e) => e.id === engineOffer)!.name })} okLabel={t("engines.activate")} cancelLabel={t("engines.offerLater")} canOk
          onOk={() => (setEngineStart(engineOffer), setEngineOffer(undefined), setDialog("engines"))} onCancel={() => void declineEngine(engineOffer)}>
          <p data-testid="engine-offer">{t("engines.offerText", { engine: engines.find((e) => e.id === engineOffer)!.name })}</p>
        </Dialog>
      )}
      {dialog === "importMcreator" && <ImportMcreatorDialog language={languageCode ?? "en"} onOpen={async (dir) => (setDialog(undefined), load(await api.openProject(dir)))} onClose={() => setDialog(undefined)} />}
      {dialog === "importZip" && <ImportZipDialog onImported={(opened) => (setDialog(undefined), load(opened))} onClose={() => setDialog(undefined)} />}
      {dialog === "gradleTask" && (
        <GradleTaskDialog engineName={engines.find((e) => e.id === engineId)?.name ?? engineId} onClose={() => setDialog(undefined)}
          onRun={(args) => (setDialog(undefined), gradle("console", args))} />
      )}
      {dialog === "runClient" && (
        <RunClientDialog engineName={engines.find((e) => e.id === engineId)?.name ?? engineId} players={players} serverRunning={serverRunning}
          onClose={() => setDialog(undefined)} onRun={(options) => (setDialog(undefined), startClient(options))} />
      )}
      {approvals[0] && <AgentRunDialog request={approvals[0]} more={approvals.length - 1} onAnswer={answerRun} />}
      {capNote && <div className="capnote" role="status" data-testid="editor-cap-note">{t("ctx.capNote", { max: MAX_OPEN_EDITORS })}</div>}
      {notice && <NoticeDialog notice={notice} onClose={() => setNotice(undefined)} />}
      <StatusBar agent={agent} problems={snapshot?.issues.length ?? 0} builds={builds}
        engineName={code ? `JDK ${code.jdk}` : ""} onOpenPanel={(p) => (snapshot || code) && setPanel(p)}
        onTogglePanel={() => setPanel(panel ? undefined : lastPanel.current)} panelOpen={!!panel} open={!!snapshot || !!code} />
    </div>
  );
}

// Only read for the theme saved by older versions; storage may be unavailable, so failures are ignored.
function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Name of the element Back returns to. */
function backName(snapshot: ProjectSnapshot, ref: ElementRef): string {
  const element = findElement(snapshot, ref);
  return element ? elementName(ref.typeId, element) : ref.id;
}
