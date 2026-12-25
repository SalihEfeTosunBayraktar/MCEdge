import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { applyPatches, enablePatches, setAutoFreeze, type Patch } from "immer";
import type { AddonEvent, AiEvent, BuildEvent, FsChange, McedgeApi, ProjectSnapshot, UpdateState } from "../shared/api.ts";
import type { SnapshotReply } from "../shared/snapshotPatch.ts";

const api: McedgeApi = {
  openProjectDialog: () => ipcRenderer.invoke("project:openDialog"),
  newProjectFolder: () => ipcRenderer.invoke("project:newFolder"),
  importProjectZip: (zip, parent) => ipcRenderer.invoke("project:importZip", zip, parent),
  importMcreator: (file, parent, language) => ipcRenderer.invoke("project:importMcreator", file, parent, language),
  pickMcreator: () => ipcRenderer.invoke("dialog:mcreator"),
  pickZip: () => ipcRenderer.invoke("dialog:zip"),
  createProject: (options) => ipcRenderer.invoke("project:create", options),
  starters: () => ipcRenderer.invoke("starter:list"),
  addStarter: (dir, id, params) => ipcRenderer.invoke("starter:add", dir, id, params),
  openProject: (dir) => ipcRenderer.invoke("project:open", dir),
  reloadProject: (dir, paths) => ipcRenderer.invoke("project:changed", dir, paths),
  onFsChange: (listener) => {
    const handler = (_e: IpcRendererEvent, change: FsChange) => listener(change);
    ipcRenderer.on("fs:changed", handler);
    return () => ipcRenderer.removeListener("fs:changed", handler);
  },
  onIssues: (listener) => {
    const handler = (_e: IpcRendererEvent, change: { dir: string; base: number; rev: number; patches: Patch[] }) => {
      const base = held.get(change.dir);
      // Not the revision the patch starts from (a save went in between): the next reply carries the problems anyway.
      if (base?.rev !== change.base) return;
      const next = { ...applyPatches(base, change.patches), rev: change.rev };
      held.set(change.dir, next);
      listener(next);
    };
    ipcRenderer.on("project:issues", handler);
    return () => ipcRenderer.removeListener("project:issues", handler);
  },
  codeTree: (dir) => ipcRenderer.invoke("code:tree", dir),
  codeRead: (dir, path) => ipcRenderer.invoke("code:read", dir, path),
  codeWrite: (dir, path, text) => ipcRenderer.invoke("code:write", dir, path, text),
  codeCreate: (dir, path, folder) => ipcRenderer.invoke("code:create", dir, path, folder),
  codeDelete: (dir, path) => ipcRenderer.invoke("code:delete", dir, path),
  codeBuild: (dir) => ipcRenderer.invoke("code:build", dir),
  codeRun: (dir) => ipcRenderer.invoke("code:run", dir),
  codeStop: () => ipcRenderer.invoke("code:stop"),
  codeExport: (dir) => ipcRenderer.invoke("code:export", dir),
  javaOpen: (dir, path, text) => ipcRenderer.invoke("java:open", dir, path, text),
  javaChange: (dir, path, text) => ipcRenderer.invoke("java:change", dir, path, text),
  javaClose: (dir, path) => ipcRenderer.invoke("java:close", dir, path),
  javaComplete: (dir, path, position) => ipcRenderer.invoke("java:complete", dir, path, position),
  javaResolve: (dir, item) => ipcRenderer.invoke("java:resolve", dir, item),
  javaHover: (dir, path, position) => ipcRenderer.invoke("java:hover", dir, path, position),
  javaStatus: (dir) => ipcRenderer.invoke("java:status", dir),
  javaResources: (dir) => ipcRenderer.invoke("java:resources", dir),
  javaStop: (dir) => ipcRenderer.invoke("java:stop", dir),
  onJavaStatus: (listener) => {
    const handler = (_e: IpcRendererEvent, status: Parameters<typeof listener>[0]) => listener(status);
    ipcRenderer.on("java:status", handler);
    return () => ipcRenderer.removeListener("java:status", handler);
  },
  onJavaDiagnostics: (listener) => {
    const handler = (_e: IpcRendererEvent, event: Parameters<typeof listener>[0]) => listener(event);
    ipcRenderer.on("java:diagnostics", handler);
    return () => ipcRenderer.removeListener("java:diagnostics", handler);
  },
  gitStatus: (dir) => ipcRenderer.invoke("git:status", dir),
  gitInit: (dir) => ipcRenderer.invoke("git:init", dir),
  gitDiff: (dir, path, staged) => ipcRenderer.invoke("git:diff", dir, path, staged),
  gitStage: (dir, paths) => ipcRenderer.invoke("git:stage", dir, paths),
  gitUnstage: (dir, paths) => ipcRenderer.invoke("git:unstage", dir, paths),
  gitDiscard: (dir, paths) => ipcRenderer.invoke("git:discard", dir, paths),
  gitCommit: (dir, message, all, branch) => ipcRenderer.invoke("git:commit", dir, message, all, branch),
  gitBranches: (dir) => ipcRenderer.invoke("git:branches", dir),
  gitCreateBranch: (dir, name) => ipcRenderer.invoke("git:createBranch", dir, name),
  gitSwitchBranch: (dir, name) => ipcRenderer.invoke("git:switchBranch", dir, name),
  gitLog: (dir, limit, all) => ipcRenderer.invoke("git:log", dir, limit, all),
  gitShow: (dir, hash) => ipcRenderer.invoke("git:show", dir, hash),
  gitRevert: (dir, hash) => ipcRenderer.invoke("git:revert", dir, hash),
  gitPull: (dir) => ipcRenderer.invoke("git:pull", dir),
  gitPush: (dir) => ipcRenderer.invoke("git:push", dir),
  liveState: (dir) => ipcRenderer.invoke("live:state", dir),
  getEngine: (dir) => ipcRenderer.invoke("engine:get", dir),
  setEngine: (dir, engineId, ran) => ipcRenderer.invoke("engine:set", dir, engineId, ran),
  livePresence: (dir, open, shown) => ipcRenderer.invoke("live:presence", dir, open, shown),
  liveApprovals: (dir) => ipcRenderer.invoke("live:approvals", dir),
  liveAnswerApproval: (dir, id, answer) => ipcRenderer.invoke("live:answerApproval", dir, id, answer),
  liveFlash: () => ipcRenderer.invoke("live:flash"),
  liveUndo: (dir, calls) => ipcRenderer.invoke("live:undo", dir, calls),
  addAgentNote: (dir, text, target) => ipcRenderer.invoke("live:addNote", dir, text, target),
  deleteAgentNote: (dir, id) => ipcRenderer.invoke("live:deleteNote", dir, id),
  agentTasks: (dir) => ipcRenderer.invoke("tasks:list", dir),
  createAgentTask: (dir, input) => ipcRenderer.invoke("tasks:create", dir, input),
  reviewAgentTask: (dir, id, verdict, comment) => ipcRenderer.invoke("tasks:review", dir, id, verdict, comment),
  deleteAgentTask: (dir, id) => ipcRenderer.invoke("tasks:delete", dir, id),
  exampleProjectDir: () => ipcRenderer.invoke("project:example"),
  elementTypes: (language) => ipcRenderer.invoke("types:list", language),
  getPreferences: () => ipcRenderer.invoke("prefs:get"),
  setPreferences: (preferences) => ipcRenderer.invoke("prefs:set", preferences),
  recentProjects: () => ipcRenderer.invoke("recent:list"),
  removeRecentProject: (dir) => ipcRenderer.invoke("recent:remove", dir),
  saveElement: (dir, typeId, element, restore, base) => ipcRenderer.invoke("element:save", dir, typeId, element, restore, base),
  deleteElement: (dir, typeId, id, selection, engineId) => ipcRenderer.invoke("element:delete", dir, typeId, id, selection, engineId),
  deletePlan: (dir, typeId, id, engineId) => ipcRenderer.invoke("element:deletePlan", dir, typeId, id, engineId),
  findReferences: (dir, typeId, id) => ipcRenderer.invoke("references:find", dir, typeId, id),
  renameElement: (dir, typeId, id, newId, dryRun) => ipcRenderer.invoke("element:rename", dir, typeId, id, newId, dryRun),
  unusedElements: (dir) => ipcRenderer.invoke("references:unused", dir),
  readTexture: (dir, path) => ipcRenderer.invoke("texture:read", dir, path),
  textureUvMaps: (dir, path) => ipcRenderer.invoke("texture:uvMaps", dir, path),
  vanillaCatalog: (kind, minecraft, language) => ipcRenderer.invoke("vanilla:catalog", kind, minecraft, language),
  vanillaIcons: (kind, ids, minecraft) => ipcRenderer.invoke("vanilla:icons", kind, ids, minecraft),
  vanillaAltFont: (minecraft) => ipcRenderer.invoke("vanilla:altFont", minecraft),
  saveModInfo: (dir, mod, base) => ipcRenderer.invoke("mod:save", dir, mod, base),
  changeModIdentity: (dir, change, dryRun) => ipcRenderer.invoke("mod:identity", dir, change, dryRun),
  saveTags: (dir, tags, base) => ipcRenderer.invoke("tags:save", dir, tags, base),
  saveVariables: (dir, variables, base) => ipcRenderer.invoke("variables:save", dir, variables, base),
  updateProblems: (dir, action) => ipcRenderer.invoke("problems:update", dir, action),
  saveFolders: (dir, folders) => ipcRenderer.invoke("folders:save", dir, folders),
  saveTextureFolders: (dir, folders) => ipcRenderer.invoke("texture-folders:save", dir, folders),
  saveLocalization: (dir, localization, removed, base) => ipcRenderer.invoke("localization:save", dir, localization, removed, base),
  importTextures: (dir, folder) => ipcRenderer.invoke("texture:import", dir, folder),
  writeTexture: (dir, path, base64) => ipcRenderer.invoke("texture:write", dir, path, base64),
  writeTextureFile: (dir, path, base64) => ipcRenderer.invoke("texture:writeFile", dir, path, base64),
  deleteTexture: (dir, path) => ipcRenderer.invoke("texture:delete", dir, path),
  listDrafts: (dir) => ipcRenderer.invoke("drafts:list", dir),
  saveDraft: (dir, path, text) => ipcRenderer.invoke("drafts:save", dir, path, text),
  dropDraft: (dir, path) => ipcRenderer.invoke("drafts:drop", dir, path),
  exportTexture: (dir, path) => ipcRenderer.invoke("texture:export", dir, path),
  listEngines: () => ipcRenderer.invoke("engines:list"),
  engineStatuses: (language) => ipcRenderer.invoke("engines:status", language),
  downloadEngine: (engineId) => ipcRenderer.invoke("engines:download", engineId),
  cancelEngineDownload: (engineId) => ipcRenderer.invoke("engines:cancelDownload", engineId),
  deactivateEngine: (engineId) => ipcRenderer.invoke("engines:deactivate", engineId),
  removeEngine: (engineId) => ipcRenderer.invoke("engines:remove", engineId),
  onEngineProgress: (listener) => {
    const handler = (_e: unknown, progress: Parameters<typeof listener>[0]) => listener(progress);
    ipcRenderer.on("engines:progress", handler);
    return () => void ipcRenderer.removeListener("engines:progress", handler);
  },
  build: (dir, engineIds) => ipcRenderer.invoke("build:run", dir, engineIds),
  explainBuild: (dir, engineId, lines) => ipcRenderer.invoke("build:explain", dir, engineId, lines),
  lockCode: (dir, typeId, id) => ipcRenderer.invoke("code:lock", dir, typeId, id),
  unlockCode: (dir, typeId, id, force) => ipcRenderer.invoke("code:unlock", dir, typeId, id, force),
  codeEdits: (dir, typeId, id, engineId) => ipcRenderer.invoke("code:edits", dir, typeId, id, engineId),
  saveCodeEdits: (dir, typeId, id, engineId, file, text) => ipcRenderer.invoke("code:saveEdits", dir, typeId, id, engineId, file, text),
  setCodeEdits: (dir, typeId, id, edits, engineId) => ipcRenderer.invoke("code:setEdits", dir, typeId, id, edits, engineId),
  regenerate: (dir, engineIds) => ipcRenderer.invoke("code:regenerate", dir, engineIds),
  dependencyJars: (dir, options) => ipcRenderer.invoke("deps:jars", dir, options),
  runClient: (dir, engineId, options) => ipcRenderer.invoke("client:run", dir, engineId, options),
  stopClient: (key) => ipcRenderer.invoke("client:stop", key),
  listScenarios: (dir) => ipcRenderer.invoke("scenarios:list", dir),
  readScenario: (dir, name) => ipcRenderer.invoke("scenarios:read", dir, name),
  writeScenario: (dir, name, text) => ipcRenderer.invoke("scenarios:write", dir, name, text),
  scenarioTemplate: () => ipcRenderer.invoke("scenarios:template"),
  scenarioProblems: (text) => ipcRenderer.invoke("scenarios:problems", text),
  scenarioStatus: (dir, engineId) => ipcRenderer.invoke("scenarios:status", dir, engineId),
  runScenario: (dir, engineId, name) => ipcRenderer.invoke("scenarios:run", dir, engineId, name),
  reloadData: (dir, engineId) => ipcRenderer.invoke("scenarios:reload", dir, engineId),
  profileTargets: () => ipcRenderer.invoke("profile:targets"),
  profileMeasure: (dir, key, seconds) => ipcRenderer.invoke("profile:measure", dir, key, seconds),
  profileThreads: (dir, key) => ipcRenderer.invoke("profile:threads", dir, key),
  profileReports: (dir) => ipcRenderer.invoke("profile:reports", dir),
  profileRead: (dir, file) => ipcRenderer.invoke("profile:read", dir, file),
  profileCompare: (dir, before, after) => ipcRenderer.invoke("profile:compare", dir, before, after),
  profileHints: (dir) => ipcRenderer.invoke("profile:hints", dir),
  setTitleBarTheme: (theme) => ipcRenderer.invoke("window:theme", theme),
  onCloseRequest: (listener) => {
    // Answered at once, so the main process knows the page is alive and waits for the real answer (a question may be open).
    const handler = () => (ipcRenderer.send("window:close-ack"), listener());
    ipcRenderer.on("window:close-request", handler);
    return () => ipcRenderer.removeListener("window:close-request", handler);
  },
  answerClose: (close) => ipcRenderer.send("window:close-answer", close),
  exportFolder: (dir) => ipcRenderer.invoke("export:folder", dir),
  exportTranslations: (name, text) => ipcRenderer.invoke("localization:exportFile", name, text),
  importTranslations: () => ipcRenderer.invoke("localization:importFile"),
  unusedTranslations: (dir, engineId) => ipcRenderer.invoke("translations:unused", dir, engineId),
  removeUnusedTranslations: (dir, language, engineId) => ipcRenderer.invoke("translations:removeUnused", dir, language, engineId),
  generatedLangKeys: (dir, engineId) => ipcRenderer.invoke("localization:generatedKeys", dir, engineId),
  hiddenLanguages: (dir) => ipcRenderer.invoke("localization:hidden", dir),
  setHiddenLanguages: (dir, codes) => ipcRenderer.invoke("localization:setHidden", dir, codes),
  uiState: (key) => ipcRenderer.invoke("ui:get", key),
  setUiState: (key, value) => ipcRenderer.invoke("ui:set", key, value),
  pickFolder: (current) => ipcRenderer.invoke("dialog:folder", current),
  editInBlockbench: (dir, model, overrides) => ipcRenderer.invoke("blockbench:edit", dir, model, overrides),
  findBlockbench: (configured) => ipcRenderer.invoke("blockbench:find", configured),
  systemInfo: () => ipcRenderer.invoke("system:info"),
  pickProgram: (current) => ipcRenderer.invoke("dialog:program", current),
  exportChangelog: (dir) => ipcRenderer.invoke("export:changelog", dir),
  exportJars: (dir, engineIds, folder, pattern) => ipcRenderer.invoke("export:run", dir, engineIds, folder, pattern),
  publishCheck: (dir, platforms) => ipcRenderer.invoke("export:publishCheck", dir, platforms),
  publishJars: (dir, engineIds, folder, pattern, options) => ipcRenderer.invoke("export:publish", dir, engineIds, folder, pattern, options),
  openPath: (path) => ipcRenderer.invoke("shell:open", path),
  importResources: (dir, kind, entity) => ipcRenderer.invoke("resource:import", dir, kind, entity),
  deleteResource: (dir, path) => ipcRenderer.invoke("resource:delete", dir, path),
  saveSoundEvent: (dir, change, previous) => ipcRenderer.invoke("sound-event:save", dir, change, previous),
  deleteSoundEvent: (dir, name) => ipcRenderer.invoke("sound-event:delete", dir, name),
  planPack: (dir, options) => ipcRenderer.invoke("pack:preview", dir, options),
  createPack: (dir, options) => ipcRenderer.invoke("pack:create", dir, options),
  readSound: (dir, path) => ipcRenderer.invoke("resource:read", dir, path),
  readResourceBytes: (dir, path) => ipcRenderer.invoke("resource:readBytes", dir, path),
  saveFontSettings: (dir, name, settings) => ipcRenderer.invoke("font:settings", dir, name, settings),
  runGradle: (dir, engineId, mode, args) => ipcRenderer.invoke("gradle:run", dir, engineId, mode, args),
  stopGradle: (key) => ipcRenderer.invoke("gradle:stop", key),
  cancelGradle: () => ipcRenderer.invoke("gradle:cancel"),
  clearGradleCaches: (dir) => ipcRenderer.invoke("gradle:clearCaches", dir),
  exportWorkspace: (dir) => ipcRenderer.invoke("workspace:export", dir),
  appInfo: () => ipcRenderer.invoke("app:info"),
  mcpCommand: () => ipcRenderer.invoke("app:mcpCommand"),
  bugContext: () => ipcRenderer.invoke("bug:context"),
  openIssue: (url) => ipcRenderer.invoke("bug:open", url),
  openRunFolder: (dir, engineId, what) => ipcRenderer.invoke("project:revealRun", dir, engineId, what),
  openProjectFolder: (dir) => ipcRenderer.invoke("project:reveal", dir),
  openExternal: (url) => ipcRenderer.invoke("shell:external", url),
  listDocs: (language) => ipcRenderer.invoke("docs:list", language),
  readDoc: (language, file) => ipcRenderer.invoke("docs:read", language, file),
  checkUpdates: () => ipcRenderer.invoke("updates:check"),
  updateState: () => ipcRenderer.invoke("updates:state"),
  onUpdateState: (listener) => {
    const handler = (_e: IpcRendererEvent, state: UpdateState) => listener(state);
    ipcRenderer.on("updates:state", handler);
    return () => ipcRenderer.removeListener("updates:state", handler);
  },
  installUpdate: () => ipcRenderer.invoke("updates:install"),
  addons: () => ipcRenderer.invoke("addons:state"),
  addonFreeSpace: (folder) => ipcRenderer.invoke("addons:freeSpace", folder),
  installAddon: (id, parent) => ipcRenderer.invoke("addons:install", id, parent),
  updateAddon: (id) => ipcRenderer.invoke("addons:update", id),
  cancelAddon: (id) => ipcRenderer.invoke("addons:cancel", id),
  uninstallAddon: (id) => ipcRenderer.invoke("addons:uninstall", id),
  checkAddon: (id) => ipcRenderer.invoke("addons:check", id),
  callAddonSlot: (slot, params) => ipcRenderer.invoke("addons:call", slot, params),
  onAddonEvent: (listener) => {
    const handler = (_e: IpcRendererEvent, event: AddonEvent) => listener(event);
    ipcRenderer.on("addons:event", handler);
    return () => ipcRenderer.removeListener("addons:event", handler);
  },
  addonCatalog: (language, refresh) => ipcRenderer.invoke("addonCatalog:state", language, refresh),
  logo: (kind, id) => ipcRenderer.invoke("logo:get", kind, id),
  installCatalogAddon: (id) => ipcRenderer.invoke("addonCatalog:install", id),
  updateCatalogAddon: (id) => ipcRenderer.invoke("addonCatalog:update", id),
  removeCatalogAddon: (id) => ipcRenderer.invoke("addonCatalog:remove", id),
  aiStatus: () => ipcRenderer.invoke("ai:status"),
  aiSend: (dir, reply, text) => ipcRenderer.invoke("ai:send", dir, reply, text),
  aiStop: (dir) => ipcRenderer.invoke("ai:stop", dir),
  aiReset: (dir, close) => ipcRenderer.invoke("ai:reset", dir, close),
  onAiEvent: (listener) => {
    const handler = (_e: IpcRendererEvent, message: { dir: string; reply: string; event: AiEvent }) => listener(message);
    ipcRenderer.on("ai:event", handler);
    return () => ipcRenderer.removeListener("ai:event", handler);
  },
  onBuildEvent: (listener) => {
    const handler = (_e: IpcRendererEvent, event: BuildEvent) => listener(event);
    ipcRenderer.on("build:event", handler);
    return () => ipcRenderer.removeListener("build:event", handler);
  },
};

enablePatches();
// The snapshot is plain data that other code reads; nothing needs it frozen.
setAutoFreeze(false);

/** The snapshot of each project this window holds: the one the last call returned, which a save's patches build on (Q286). */
const held = new Map<string, ProjectSnapshot>();

const isSnapshot = (value: unknown): value is ProjectSnapshot =>
  typeof value === "object" && value !== null && typeof (value as ProjectSnapshot).rev === "number" && typeof (value as ProjectSnapshot).dir === "string";

/** Remembers any snapshot a call returns, bare or inside an object (`{ snapshot }`, `{ kind, snapshot }`). */
function remember<T>(result: T): T {
  const found = isSnapshot(result) ? result : isSnapshot((result as { snapshot?: unknown } | null)?.snapshot) ? (result as { snapshot: ProjectSnapshot }).snapshot : undefined;
  if (found) {
    const { merged: _, ...plain } = found;
    held.set(found.dir, plain);
  }
  return result;
}

/** The saves whose IPC reply is a SnapshotReply: the preload turns it back into the snapshot the callers expect. */
const PATCHED = ["saveElement", "saveModInfo", "saveTags", "saveVariables", "updateProblems", "saveFolders", "saveTextureFolders", "saveLocalization", "reloadProject", "importTextures", "writeTexture", "deleteTexture"] as const;

/** The patched snapshot; the whole one is asked for when this window does not hold the revision the patches start from. */
async function resolveReply(dir: string, reply: SnapshotReply): Promise<ProjectSnapshot> {
  if ("snapshot" in reply) return reply.snapshot;
  const base = held.get(dir);
  if (base?.rev !== reply.patch.base) return ipcRenderer.invoke("project:reload", dir);
  return applyPatches(base, reply.patch.patches);
}

/** The calls as the IPC answers them, before the wrapping below: what the window's own api layer applies patches to (Q470). */
const rawApi: Record<string, (...args: unknown[]) => unknown> = { ...api } as never;

for (const [name, call] of Object.entries(api) as [keyof McedgeApi, (...args: unknown[]) => unknown][]) {
  const patched = (PATCHED as readonly string[]).includes(name);
  (api as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
    const result = call(...args);
    if (!(result instanceof Promise)) return result;
    return result.then(async (value) => {
      if (!patched) return remember(value);
      const { merged, ...reply } = value as SnapshotReply & { merged?: ProjectSnapshot["merged"] };
      const snapshot = remember(await resolveReply(args[0] as string, reply as SnapshotReply));
      return merged ? { ...snapshot, merged } : snapshot;
    });
  };
}

contextBridge.exposeInMainWorld("mcedge", api);

/**
 * Q470: every value that crosses the context bridge is copied, and a snapshot of a large project is ~4 MB: copied after every
 * save, it also left the window with objects that share nothing with the last snapshot (every deep compare and every
 * memo missed). The window's own layer (renderer/src/api.ts) takes the save replies here (patches, a few hundred bytes),
 * keeps the snapshot itself and applies the patches to it. `window.mcedge` stays as it was for tests and tools.
 */
contextBridge.exposeInMainWorld("mcedgeRaw", {
  call: (name: string, ...args: unknown[]) => rawApi[name](...args),
  reload: (dir: string) => ipcRenderer.invoke("project:reload", dir),
  onIssues: (listener: (change: { dir: string; base: number; rev: number; patches: Patch[] }) => void) => {
    const handler = (_e: IpcRendererEvent, change: { dir: string; base: number; rev: number; patches: Patch[] }) => listener(change);
    ipcRenderer.on("project:issues", handler);
    return () => ipcRenderer.removeListener("project:issues", handler);
  },
});
