import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { Worker } from "node:worker_threads";
import { basename, dirname, join, resolve } from "node:path";
import { insidePath } from "../../src/fsSafe.ts";
import { app, BrowserWindow, dialog, ipcMain, shell, type WebContents } from "electron";
import { explainBuild } from "../../src/mcp/buildErrors.ts";
import { explainGradleFailures, explainJavac } from "../../src/build/explain.ts";
import { parseJavacDiagnostics } from "../../src/build/javacErrors.ts";
import { buildTarget, engineSetup, logPath, runGradle, type GradleRun, stopGradleDaemons } from "../../src/build/gradle.ts";
import { listEngines, toolchainNeeds } from "../../src/engines/registry.ts";
import { isBuiltinEngine } from "../../src/engines/about.ts";
import { activeEngines, deactivateEngine, engineStatuses, removeEngine, requireActive } from "../../src/engines/manager.ts";
import { prepareEngine } from "../../src/build/prepareEngine.ts";
import { ensureToolchains } from "../../src/engines/toolchains.ts";
import { codeEditElements, type CodeEdit } from "../../src/generator/codeEdits.ts";
import { lockedElements } from "../../src/generator/lockedCode.ts";
import { cachedModDependencies, resolveModDependencies, type DependencyResolution } from "../../src/build/modDependencies.ts";
import { clientTasks, muteClient, testServerPort } from "../../src/build/runs.ts";
import { clientLogName, DEFAULT_PLAYER, isPlayerName } from "../../src/build/players.ts";
import { texturesInUse } from "../../src/ir/textureUse.ts";
import { integrationInfo, loadIntegrations } from "../../src/elements/integrations.ts";
import { enableUsedAddons, projectAddons } from "../../src/ir/addons.ts";
import { addonLogo, catalogState, installCatalogAddon, removeCatalogAddon, updateCatalogAddon } from "../../src/ir/addonCatalog.ts";
import { localizeTypes, typeLabels, typeRegistry } from "../../src/elements/registry.ts";
import { engineCoverage, versionUnavailable } from "../../src/engines/coverage.ts";
import type { ProjectFolders } from "../../src/ir/folders.ts";
import { exportTexture } from "../../src/resources/exportTexture.ts";
import { vanillaAltFont, vanillaCatalog, vanillaIcons, type PickerKind } from "../../src/resources/vanillaAssets.ts";
import { projectFonts } from "../../src/resources/fonts.ts";
import { findAllReferences, referencesOf, unusedElements } from "../../src/ir/references.ts";
import { loadReferenceInput } from "../../src/ir/referenceInput.ts";
import { changeModIdentity, type IdentityChange } from "../../src/ir/modIdentity.ts";
import { renameElement, renameSummary } from "../../src/ir/rename.ts";
import { createProject, type NewProject } from "../../src/ir/createProject.ts";
import { applyStarter, listStarters } from "../../src/ir/starters.ts";
import { generatedLangKeys } from "../../src/generator/langKeys.ts";
import { applyDelete, planDelete, type DeletePlan, type DeleteSelection } from "../../src/ir/deleteCascade.ts";
import { projectUnusedTranslations, removeUnusedTranslations } from "../../src/ir/unusedTranslations.ts";
import { unusedIssues } from "../../src/ir/translationUse.ts";
import { isProjectDir, loadElement, loadLocalization, loadModInfo, loadProject, loadProjectIncremental, loadVariables, needsMigration, refreshSchemas, saveElementAsync, saveFolders, saveLocalization, saveModInfo, saveTextureFolders, saveVariables, TEXTURE_FOLDERS_FILE, loadProblemSettings, saveProblemSettings, PROBLEMS_FILE } from "../../src/ir/storage.ts";
import { applyProblemAction, classify, type ProblemAction } from "../../src/ir/problems.ts";
import type { ModProject } from "../../src/ir/types.ts";
import { newElementIssueMemo, validateProject, type ElementIssueMemo } from "../../src/ir/validate.ts";
import { buildEvents, buildText, checkProject, errorMessage } from "./buildGuard.ts";
import { anyEngineBusyText, engineBusyText, engineGameRunning, engineRunStarted } from "./engineRuns.ts";
import { builtinLogo } from "../../src/logo.ts";
import { ROOT } from "../../src/paths.ts";
import { merge3, mergeKeyed, same, type MergeResult } from "../renderer/src/live/merge.ts";
import { importMcreatorWorkspace } from "../../src/import/mcreator.ts";
import { importWorkspace, listResources } from "../../src/resources/files.ts";
import { projectPngs } from "../../src/resources/projectPngs.ts";
import { projectSoundFiles, soundEvents } from "../../src/resources/soundEvents.ts";
import { projectAnimations } from "../../src/generator/mob/models.ts";
import type { UvMap } from "../../src/textures/uvFaces.ts";
import { projectUvMaps } from "../../src/textures/projectUvMaps.ts";
import { loadTags, saveTags, validateTags, type ElementTag } from "../../src/tags/tags.ts";
import { exportFileName, exportNameClash } from "../shared/exportName.ts";
import { changelogSinceExport, LAST_EXPORT, recordExport } from "../../src/vcs/changelog.ts";
import { gateAndUpload, publishProblems, type Platform, type PublishOptions } from "../../src/build/publish.ts";
import { isGradleModProject } from "../../src/projects/gradleMod.ts";
import { listDrafts, readAppState, rememberProject, saveDraft, updateAppState } from "./appState.ts";
import { codeProjectInfo } from "./codeProject.ts";
import { generateInChild, generator, generatorSession, type GeneratorSession } from "./generatorProcess.ts";
import { diffPatches, type SnapshotReply } from "../shared/snapshotPatch.ts";
import type { ValidationReply, ValidationRequest } from "./validationWorker.ts";
import { whilePending } from "./pendingWrite.ts";
import { isEditorSave, markEditorSave, markOwn, ownWrite, watchedDir, watchedDirs, watchProject } from "./watch.ts";
import { machineInfo, suggestLight } from "../../src/performance.ts";
import { UserError } from "../../src/userError.ts";
import {
  clientRunKey,
  type AddonResult,
  type ClientRunOptions,
  type BuildEvent,
  type BuildExplained,
  type Element,
  type EngineInfo,
  type ExportResult,
  type PublishRun,
  type Localization,
  type ModInfo,
  type Opened,
  type Preferences,
  type ProjectSnapshot,
  type RecentProject,
  type TypeCatalog,
  type Variable,
  DELETED_ON_DISK,
} from "../shared/api.ts";

/**
 * Client runs by build-event key, one per engine and player (KUYRUK 190); undefined while the run is being prepared
 * (generation, dependencies), so a second start of the same key is refused.
 */
const clientRuns = new Map<string, GradleRun | undefined>();
/** Gradle pids of the running clients by key, for the profiler (Q384). */
export const clientRunPids = (): [string, number][] => [...clientRuns].flatMap(([key, run]) => (run?.pid ? [[key, run.pid] as [string, number]] : []));
/** Clients the user stopped: they end "stopped", not crashed (KUYRUK 154). */
const clientStopping = new Set<string>();
/** Element files of each project as the app last read them, to tell "deleted outside" from "new". */
const seenElements = new Map<string, Set<string>>();

export function registerIpc(): void {
  ipcMain.handle("project:openDialog", async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(window!, { properties: ["openDirectory"] });
    const dir = result.filePaths[0];
    // Cancel answers undefined (nothing to report); null is a folder that is not a project.
    if (!dir) return undefined;
    return (isProjectDir(dir) || isGradleModProject(dir)) ? opened(event.sender, dir) : null;
  });
  ipcMain.handle("project:open", (event, dir: string) => opened(event.sender, dir));
  // The whole snapshot: what a window asks for when it does not hold the revision a patch starts from.
  ipcMain.handle("project:reload", (_e, dir: string) => snapshot(dir));
  // Files changed outside the app (Q303): patches, and only the changed element files re-read when that is all that changed.
  ipcMain.handle("project:changed", (_e, dir: string, paths?: string[]) => saveReply(dir, () => snapshotWithFiles(dir, paths)));
  // File > Open project folder (Q210): the window's own project folder only, never a path the renderer picks.
  ipcMain.handle("project:reveal", async (event, dir: string) => {
    const current = watchedDir(event.sender.id);
    if (!current || resolve(current) !== resolve(dir)) throw new Error("only the open project's folder");
    const failure = await shell.openPath(current);
    if (failure) throw new Error(failure);
  });
  // Build & run > Open client folder / Open worlds folder (Q360): the run folder of the engine's test client, or its saves,
  // in the OS file manager. Created when the client has not run yet; only the open project's folder and a known engine.
  ipcMain.handle("project:revealRun", async (event, dir: string, engineId: string, what: "run" | "saves") => {
    const current = watchedDir(event.sender.id);
    if (!current || resolve(current) !== resolve(dir)) throw new Error("only the open project's folder");
    if (!listEngines().some((e) => e.id === engineId)) throw new Error(`unknown engine ${engineId}`);
    const folder = join(current, "out", engineId, "run", ...(what === "saves" ? ["saves"] : []));
    mkdirSync(folder, { recursive: true });
    const failure = await shell.openPath(folder);
    if (failure) throw new Error(failure);
  });
  ipcMain.handle("project:example", () => exampleProject());
  // File > New project (KUYRUK 126): the suggested parent folder, and the project made and opened.
  ipcMain.handle("project:newFolder", () => join(app.getPath("documents"), "MCEdge"));
  ipcMain.handle("project:create", (event, options: NewProject) => opened(event.sender, createProject(options)));
  // Template gallery (Q252): the verified starters, and one added to the open project.
  ipcMain.handle("starter:list", () => listStarters().map(({ id, type, params, elements }) => ({ id, type, params, elements })));
  ipcMain.handle("starter:add", (_e, dir: string, id: string, params: Record<string, string>) => {
    const result = applyStarter(dir, id, params);
    if (!result.applied) throw new UserError("error.starter.failed", { detail: [...result.errors.map((e) => e.message), ...result.newProblems.map((p) => `${p.path}: ${p.message}`)].join("; ") });
    markOwn([...result.changes.map((c) => { const [type, ...rest] = c.element.split("/"); return elementFile(dir, type, rest.join("/")); }), ...result.textures.map((t) => join(dir, t))]);
    // The element the card stands for opens first (the ore block, not its gem).
    const type = listStarters().find((s) => s.id === id)?.type;
    const [typeId, ...rest] = (result.changes.find((c) => c.element.startsWith(`${type}/`)) ?? result.changes[0]).element.split("/");
    return { snapshot: snapshot(dir), first: { typeId, id: rest.join("/") } };
  });
  // File > Import project from ZIP (KUYRUK 135): the zip extracted into a new folder under `parent`, then opened.
  ipcMain.handle("project:importZip", async (event, zip: string, parent: string) => opened(event.sender, await importWorkspace(zip, parent)));
  // File > Import MCreator workspace (Q313): the new project is opened after its report was read.
  ipcMain.handle("project:importMcreator", (_e, file: string, parent: string, language: string) =>
    importMcreatorWorkspace(file, parent, language, localizeTypes(typeRegistry().types, typeLabels(language))));
  ipcMain.handle("dialog:mcreator", async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(window!, { properties: ["openFile"], filters: [{ name: "MCreator", extensions: ["mcreator"] }] });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  ipcMain.handle("dialog:zip", async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(window!, { properties: ["openFile"], filters: [{ name: "Zip", extensions: ["zip"] }] });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  ipcMain.handle("types:list", (_e, language: string): TypeCatalog => {
    const { types, problems } = typeRegistry();
    const integrations = loadIntegrations().integrations.map((def) => integrationInfo(def, language));
    return { types: localizeTypes(types, typeLabels(language)), problems, integrations, addons: projectAddons(language) };
  });
  // The project add-on catalog (Q455); after a change the renderer loads types:list again.
  const catalogResult = async (work: () => unknown): Promise<AddonResult> => {
    try {
      await work();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
  ipcMain.handle("addonCatalog:state", (_e, language: string, refresh?: boolean) => catalogState(language, refresh));
  // Pictures reach the page as data URLs of PNG files; one that is missing or refused is null and shows the placeholder.
  ipcMain.handle("logo:get", async (_e, kind: "addon" | "engine", id: string): Promise<string | null> => {
    const engineFile = kind === "engine" && listEngines().some((e) => e.id === id && isBuiltinEngine(e)) ? builtinLogo("engines", id) : undefined;
    const bytes = kind === "addon" ? await addonLogo(id).catch(() => undefined) : engineFile && readFileSync(join(ROOT, engineFile));
    return bytes ? `data:image/png;base64,${bytes.toString("base64")}` : null;
  });
  ipcMain.handle("addonCatalog:install", (_e, id: string) => catalogResult(() => installCatalogAddon(id)));
  ipcMain.handle("addonCatalog:update", (_e, id: string) => catalogResult(() => updateCatalogAddon(id)));
  ipcMain.handle("addonCatalog:remove", (_e, id: string) => catalogResult(() => removeCatalogAddon(id, watchedDirs())));
  ipcMain.handle("prefs:get", () => readAppState().preferences ?? null);
  ipcMain.handle("prefs:set", (event, preferences: Preferences) => {
    updateAppState((state) => (state.preferences = preferences));
    event.sender.setZoomFactor(preferences.fontScale);
  });
  ipcMain.handle("system:info", () => ({ ...machineInfo(), suggestLight: suggestLight(machineInfo()) }));
  ipcMain.handle("recent:list", () => recentProjects());
  ipcMain.handle("recent:remove", (_e, dir: string) => {
    updateAppState((state) => (state.recent = state.recent.filter((r) => r.dir !== dir)));
    return recentProjects();
  });
  ipcMain.handle("element:save", async (event, dir: string, typeId: string, element: Element, restore = false, base?: Element) => {
    const file = elementFile(dir, typeId, element.id);
    // A save that was already on its way when the element was deleted outside must not bring it back; the editor
    // asks the user, and a restore they chose passes `restore`.
    if (!restore && !existsSync(file) && seenElements.get(dir)?.has(file.toLowerCase())) throw new Error(DELETED_ON_DISK);
    // An outside write (an agent over MCP) the editor has not merged yet, because the file watcher had not reported it
    // when this save left, is merged here instead of being overwritten with the editor's older copy (KUYRUK 159).
    let merged: ProjectSnapshot["merged"];
    if (base && existsSync(file) && !isEditorSave(file)) {
      // Read as the editor got it (defaults filled, Q406: list rows saved before a column existed), so only real outside
      // changes count.
      const disk = loadElement(dir, typeId, element.id);
      if (disk && !same(disk, base)) {
        const result = merge3(base, element, disk as Element);
        element = result.value;
        merged = { taken: result.taken, conflicts: result.conflicts };
      }
    }
    await whilePending(saveElementAsync(dir, typeId, element));
    markEditorSave(file);
    // The reply carries the saved element at once; the problems follow from the validation worker (Q469).
    const reply = saveReply(dir, () => snapshotWithElement(dir, typeId, element.id, true));
    scheduleIssues(event.sender, dir);
    return { ...reply, ...(merged ? { merged } : {}) };
  });
  // What only the element used (Q220); the engine decides which translation keys the generator writes for it.
  ipcMain.handle("element:deletePlan", (_e, dir: string, typeId: string, id: string, engineId?: string) =>
    planDelete(dir, { type: typeId, id }, listEngines().find((e) => e.id === engineId)));
  ipcMain.handle("element:delete", (_e, dir: string, typeId: string, id: string, selection?: DeleteSelection, engineId?: string) => {
    const target = { type: typeId, id };
    const plan: DeletePlan = selection ? planDelete(dir, target, listEngines().find((e) => e.id === engineId)) : { element: target, elements: [], textures: [], models: [], langKeys: [] };
    markOwn(applyDelete(dir, plan, selection ?? {}).files);
    return snapshot(dir);
  });
  ipcMain.handle("references:find", (_e, dir: string, typeId: string, id: string) => referencesOf(findAllReferences(loadReferenceInput(dir)), { type: typeId, id }));
  ipcMain.handle("element:rename", (_e, dir: string, typeId: string, id: string, newId: string, dryRun = false) => {
    const outcome = renameElement(dir, typeId, id, newId, { dryRun });
    markOwn(outcome.written);
    return { result: renameSummary(outcome), snapshot: dryRun ? undefined : snapshot(dir) };
  });
  ipcMain.handle("references:unused", (_e, dir: string) => {
    const input = loadReferenceInput(dir);
    return unusedElements(input, findAllReferences(input));
  });
  // Q376: read without blocking the main process; Resources asks for every texture in view at once (~100 reads).
  ipcMain.handle("texture:read", async (_e, dir: string, path: string) =>
    `data:image/png;base64,${(await readFile(insideProject(dir, path))).toString("base64")}`,
  );
  // Q348: the UV maps of the models that draw a texture (entities, blocks, items, tools); the first is the one the editor shows.
  ipcMain.handle("texture:uvMaps", (_e, dir: string, path: string): Promise<UvMap[]> => projectUvMaps(dir, path));
  ipcMain.handle("vanilla:catalog", (_e, kind: PickerKind, minecraft?: string, language?: string) => vanillaCatalog(kind, minecraft, language));
  ipcMain.handle("vanilla:icons", (_e, kind: PickerKind, ids: string[], minecraft?: string) => vanillaIcons(kind, ids, minecraft));
  ipcMain.handle("vanilla:altFont", (_e, minecraft?: string) => vanillaAltFont(minecraft));
  ipcMain.handle("mod:identity", (_e, dir: string, change: IdentityChange, dryRun = false) => {
    const { written, ...result } = changeModIdentity(dir, change, { dryRun });
    markOwn(written);
    return { result, snapshot: dryRun ? undefined : snapshot(dir) };
  });
  // The draft views (mod settings, tags, variables, localization) send the copy they were edited from: an outside write
  // made since (an agent over MCP) is merged per key instead of being overwritten with the view's older copy (Q332).
  ipcMain.handle("mod:save", (_e, dir: string, mod: ModInfo, base?: ModInfo) =>
    (saveModInfo(dir, withDisk(dir, "mcedge.json", mod, base, loadModInfo, merge3)), markEditorSave(join(dir, "mcedge.json")), saveReply(dir, () => snapshot(dir))));
  ipcMain.handle("tags:save", (_e, dir: string, tags: ElementTag[], base?: ElementTag[]) =>
    (saveTags(dir, withDisk(dir, "tags.json", tags, base, loadTags, (b, m, t) => mergeKeyed(b, m, t, tagKey))), markEditorSave(join(dir, "tags.json")), saveReply(dir, () => snapshot(dir))));
  ipcMain.handle("folders:save", (_e, dir: string, folders: ProjectFolders) => (saveFolders(dir, folders), markOwn([join(dir, "folders.json")]), saveReply(dir, () => snapshot(dir))));
  ipcMain.handle("texture-folders:save", (_e, dir: string, folders: ProjectFolders) =>
    (saveTextureFolders(dir, folders), markOwn([join(dir, TEXTURE_FOLDERS_FILE)]), saveReply(dir, () => snapshot(dir))));
  ipcMain.handle("problems:update", (_e, dir: string, action: ProblemAction) =>
    (saveProblemSettings(dir, applyProblemAction(loadProblemSettings(dir), action)), markOwn([join(dir, PROBLEMS_FILE)]), saveReply(dir, () => snapshot(dir))));
  ipcMain.handle("variables:save", (_e, dir: string, variables: Variable[], base?: Variable[]) =>
    (saveVariables(dir, withDisk(dir, "variables.json", variables, base, loadVariables, (b, m, t) => mergeKeyed(b, m, t, variableKey))), markEditorSave(join(dir, "variables.json")), saveReply(dir, () => snapshot(dir))));
  ipcMain.handle("localization:save", (_e, dir: string, localization: Localization, removed: string[] = [], base?: Localization) =>
    (localization = withDisk(dir, undefined, localization, base, loadLocalization, merge3), saveLocalization(dir, localization, removed), markOwn([...Object.keys(localization), ...removed].map((lang) => join(dir, "localization", `${lang}.json`))), saveReply(dir, () => snapshot(dir))));
  ipcMain.handle("texture:import", async (event, dir: string, folder: string) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(window!, {
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "PNG", extensions: ["png"] }],
    });
    const target = insideProject(dir, join("textures", folder));
    mkdirSync(target, { recursive: true });
    for (const file of result.filePaths) copyFileSync(file, join(target, basename(file).toLowerCase()));
    return saveReply(dir, () => snapshotWithTextures(dir));
  });
  ipcMain.handle("texture:export", async (event, dir: string, path: string) => {
    const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender)!, {
      defaultPath: basename(path),
      filters: [{ name: "PNG", extensions: ["png"] }],
    });
    return result.canceled || !result.filePath ? undefined : exportTexture(dir, path, result.filePath)[0];
  });
  ipcMain.handle("texture:write", (_e, dir: string, path: string, base64: string) => {
    if (!/^textures\/[a-z0-9_./-]+\.png$/.test(path) || path.includes("..")) throw new UserError("error.texture.invalidPath", { path });
    const file = insideProject(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    ownWrite(file, () => writeFileSync(file, Buffer.from(base64, "base64")));
    return saveReply(dir, () => snapshotWithTextures(dir));
  });
  // A batch of textures (an animated import) writes each file without a reply and asks for the project once at the end (Q303).
  ipcMain.handle("texture:writeFile", (_e, dir: string, path: string, base64: string) => {
    if (!/^textures\/[a-z0-9_./-]+\.png$/.test(path) || path.includes("..")) throw new UserError("error.texture.invalidPath", { path });
    const file = insideProject(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    ownWrite(file, () => writeFileSync(file, Buffer.from(base64, "base64")));
  });
  ipcMain.handle("texture:delete", (_e, dir: string, path: string) => {
    const project = loadProject(dir);
    const { byId } = typeRegistry();
    if (texturesInUse(project.elements, (id) => byId.get(id), project.mod.logo).has(path)) throw new UserError("error.texture.inUse", { path });
    const file = insideProject(dir, path);
    rmSync(file);
    // The animation file beside a texture goes with it, or a new texture of that name would start animated.
    if (existsSync(`${file}.mcmeta`)) rmSync(`${file}.mcmeta`);
    return saveReply(dir, () => snapshotWithTextures(dir));
  });
  ipcMain.handle("drafts:list", (_e, dir: string) => listDrafts(dir));
  ipcMain.handle("drafts:save", (_e, dir: string, path: string, text: string) => saveDraft(dir, path, text));
  ipcMain.handle("drafts:drop", (_e, dir: string, path: string) => saveDraft(dir, path, undefined));
  ipcMain.handle("engines:list", (): EngineInfo[] => {
    const active = new Set(activeEngines().map((e) => e.id));
    return listEngines().map((engine) => ({ id: engine.id, name: engine.name, minecraft: engine.minecraft, loader: engine.loader, active: active.has(engine.id), coverage: engineCoverage(engine), unavailable: versionUnavailable(engine) }));
  });
  ipcMain.handle("engines:status", (_e, language: string) => engineStatuses(language));
  const downloads = new Map<string, AbortController>();
  ipcMain.handle("engines:cancelDownload", (_e, engineId: string) => downloads.get(engineId)?.abort());
  ipcMain.handle("engines:download", async (event, engineId: string) => {
    const busy = engineBusyText(engineId);
    if (busy) throw new Error(busy);
    const release = engineRunStarted({ engine: engineId, kind: "build" });
    const cancel = new AbortController();
    downloads.set(engineId, cancel);
    try {
      let last = 0;
      await prepareEngine(engineId, (progress) => {
        // A download reports every chunk; four updates a second are enough to read.
        if (progress.step === "toolchain" && Date.now() - last < 250) return;
        last = Date.now();
        if (!event.sender.isDestroyed()) event.sender.send("engines:progress", { ...progress, engineId } satisfies import("../shared/api.ts").EngineProgress);
      }, undefined, cancel.signal);
    } catch (error) {
      if (!cancel.signal.aborted) throw error;
    } finally {
      downloads.delete(engineId);
      release();
    }
  });
  ipcMain.handle("engines:deactivate", (_e, engineId: string) => {
    const busy = engineBusyText(engineId);
    if (busy) throw new Error(busy);
    deactivateEngine(engineId);
  });
  ipcMain.handle("engines:remove", async (_e, engineId: string) => {
    // Idle Gradle processes keep files open; stopping them would end any build or game that runs now.
    const busy = anyEngineBusyText();
    if (busy) throw new Error(busy);
    await stopGradleDaemons();
    await removeEngine(engineId);
  });
  ipcMain.handle("build:run", (event, dir: string, engineIds: string[]) => build(event.sender, dir, engineIds));
  // Q246: the errors of a failed build in plain words; an engine maps them back to elements (a code project has none).
  ipcMain.handle("build:explain", (_e, dir: string, engineId: string | undefined, lines: string[]): BuildExplained => {
    if (engineId) return explainBuild(dir, engineId, lines);
    const diagnostics = parseJavacDiagnostics(lines).filter((d) => d.severity === "error").map((d) => ({ ...d, explain: explainJavac(d.message, d.detail) }));
    return { diagnostics, failures: explainGradleFailures(lines) };
  });
  // Locked generated code per element and Build > Regenerate code (KUYRUK 131).
  ipcMain.handle("code:lock", async (_e, dir: string, typeId: string, id: string) => (await generator("lock", dir, typeId, id).done, snapshot(dir)));
  ipcMain.handle("code:unlock", async (_e, dir: string, typeId: string, id: string, force = false) => {
    const result = await generator("unlock", dir, typeId, id, force).done;
    return { unlocked: result.unlocked, changes: result.changes.filter((c) => c.status !== "same"), ...(result.unlocked ? { snapshot: snapshot(dir) } : {}) };
  });
  // Code edits of generated classes (Q411): generated in the generator process, which can take seconds.
  ipcMain.handle("code:edits", async (_e, dir: string, typeId: string, id: string, engineId?: string) => generator("codeEdits", dir, typeId, id, engineId).done);
  ipcMain.handle("code:saveEdits", async (_e, dir: string, typeId: string, id: string, engineId: string, file: string, text: string) =>
    ({ view: await generator("saveCodeEdits", dir, typeId, id, engineId, file, text).done, snapshot: snapshot(dir) }));
  ipcMain.handle("code:setEdits", async (_e, dir: string, typeId: string, id: string, edits: CodeEdit[], engineId?: string) =>
    ({ view: await generator("setCodeEdits", dir, typeId, id, edits, engineId).done, snapshot: snapshot(dir) }));
  ipcMain.handle("code:regenerate", (event, dir: string, engineIds: string[]) => regenerate(event.sender, dir, engineIds));
  ipcMain.handle("deps:jars", async (_e, dir: string, options?: { resolve?: boolean; refresh?: boolean }) => {
    const deps = loadProject(dir).mod.dependencies;
    const out: Record<string, DependencyResolution[]> = {};
    for (const engine of activeEngines()) out[engine.id] = options?.resolve ? await resolveModDependencies(deps, engine, { refresh: options.refresh }) : cachedModDependencies(deps, engine);
    return out;
  });
  ipcMain.handle("client:run", (event, dir: string, engineId: string, options?: ClientRunOptions) => run(event.sender, dir, engineId, options));
  ipcMain.handle("client:stop", (_e, key?: string) => {
    for (const [k, gradle] of clientRuns) if (!key || k === key) (clientStopping.add(k), gradle?.stop());
  });
  ipcMain.handle("localization:exportFile", async (event, name: string, text: string) => {
    const csv = name.endsWith(".csv");
    const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender)!, {
      defaultPath: name, filters: [csv ? { name: "CSV", extensions: ["csv"] } : { name: "Lang JSON", extensions: ["json"] }],
    });
    if (result.canceled || !result.filePath) return undefined;
    writeFileSync(result.filePath, text);
    return result.filePath;
  });
  ipcMain.handle("localization:importFile", async (event) => {
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender)!, {
      properties: ["openFile"], filters: [{ name: "CSV / Lang JSON", extensions: ["csv", "json"] }],
    });
    const path = result.filePaths[0];
    return result.canceled || !path ? undefined : { path, text: readFileSync(path, "utf8") };
  });
  ipcMain.handle("localization:generatedKeys", (_e, dir: string, engineId: string) => {
    const engine = listEngines().find((e) => e.id === engineId);
    return engine ? generatedLangKeys(loadProject(dir), dir, engine) : {};
  });
  // The Problems tab's unused translation keys (Q222), rated by problems.json; computed on request, not with the snapshot.
  ipcMain.handle("translations:unused", (_e, dir: string, engineId?: string) =>
    classify(unusedIssues(projectUnusedTranslations(dir, listEngines().find((e) => e.id === engineId))), loadProblemSettings(dir)));
  ipcMain.handle("translations:removeUnused", (_e, dir: string, language: string, engineId?: string) => {
    removeUnusedTranslations(dir, listEngines().find((e) => e.id === engineId), [language]);
    markOwn([join(dir, "localization", `${language}.json`)]);
    return snapshot(dir);
  });
  ipcMain.handle("localization:hidden", (_e, dir: string) => readAppState().hiddenLanguages?.[dir] ?? []);
  ipcMain.handle("localization:setHidden", (_e, dir: string, codes: string[]) =>
    void updateAppState((state) => {
      state.hiddenLanguages = { ...state.hiddenLanguages, [dir]: codes };
      if (!codes.length) delete state.hiddenLanguages[dir];
    }));
  ipcMain.handle("ui:get", (_e, key: string) => readAppState().ui?.[key]);
  ipcMain.handle("ui:set", (_e, key: string, value: unknown) =>
    void updateAppState((state) => {
      state.ui = { ...state.ui, [key]: value };
      if (value === undefined) delete state.ui[key];
    }));
  ipcMain.handle("export:folder", (_e, dir: string) => readAppState().exportFolders[dir] ?? join(dir, "dist"));
  ipcMain.handle("dialog:folder", async (event, current: string) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(window!, { defaultPath: current, properties: ["openDirectory", "createDirectory"] });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  ipcMain.handle("export:changelog", (_e, dir: string) => changelogSinceExport(dir, loadProject(dir).mod.version));
  ipcMain.handle("export:run", (event, dir: string, engineIds: string[], folder: string, pattern: string) =>
    exportJars(event.sender, dir, engineIds, folder, pattern),
  );
  ipcMain.handle("export:publishCheck", (_e, dir: string, platforms: Platform[]) => publishProblems(dir, loadProject(dir).mod, platforms));
  ipcMain.handle("export:publish", (event, dir: string, engineIds: string[], folder: string, pattern: string, options: PublishOptions) =>
    publishJars(event.sender, dir, engineIds, folder, pattern, options),
  );
  ipcMain.handle("shell:open", async (_e, path: string) => {
    if (!existsSync(path)) throw new UserError("error.file.missing", { path });
    const error = await shell.openPath(path);
    if (error) throw new Error(error);
  });
  // Quitting ends what this app started (Q328): the Build or Export Gradle process (its whole tree), the generation step
  // and the clients; Windows does not kill children with the parent.
  app.on("before-quit", () => {
    cancelBuild();
    clientRuns.forEach((gradle) => gradle?.stop());
  });
}

/**
 * The bundled example is copied to the user's data folder on first use: building writes out/ next to the
 * project, and an installed app's resources folder is read-only.
 */
const tagKey = (tag: ElementTag) => `${tag.type}|${tag.id}`;
const variableKey = (variable: Variable) => variable.name;

/** What a draft view saves: its copy, with what changed on disk since `base` (its copy's starting point) merged in. */
function withDisk<T>(dir: string, file: string | undefined, mine: T, base: T | undefined, read: (dir: string) => T, merge: (base: T, mine: T, theirs: T) => MergeResult<T>): T {
  if (base === undefined || needsMigration(dir) || (file && isEditorSave(join(dir, file)))) return mine;
  const disk = read(dir);
  return same(disk, base) ? mine : merge(base, mine, disk).value;
}

function exampleProject(): string {
  const bundled = join(ROOT, "examples", "hello");
  if (!app.isPackaged) return bundled;
  const copy = join(app.getPath("userData"), "examples", "hello");
  if (!existsSync(copy)) cpSync(bundled, copy, { recursive: true });
  return copy;
}

/** Resolves a project-relative path and refuses anything that escapes the project folder. */
export function insideProject(dir: string, path: string): string {
  return insidePath(dir, path, "path outside project");
}

/** A project opened from the welcome screen or File menu goes to the top of the recent list. */
function opened(sender: WebContents, dir: string): Opened {
  watchProject(sender, dir);
  if (!isProjectDir(dir) && isGradleModProject(dir)) {
    const project = codeProjectInfo(dir);
    rememberProject(dir, project.name, "code");
    return { kind: "code", project };
  }
  // A newer MCEdge brings the project's schemas up to date once here, not inside the first unrelated element edit.
  markOwn(refreshSchemas(dir).map((path) => join(dir, path)));
  // A project made before a feature became an add-on (Q454) turns that add-on on, so it opens and builds as before.
  if (enableUsedAddons(dir).length) markOwn([join(dir, "mcedge.json")]);
  const result = snapshot(dir);
  rememberProject(dir, result.project.mod.name);
  return { kind: "mcedge", snapshot: result };
}

function recentProjects(): RecentProject[] {
  return readAppState().recent.map((r) => ({
    ...r, missing: !existsSync(r.dir) || !(r.kind === "code" ? isGradleModProject(r.dir) : isProjectDir(r.dir)),
  }));
}

export function snapshot(dir: string): ProjectSnapshot {
  // Read-only use, so unchanged files are not parsed again and the validation memo (keyed by element object) hits (Q468).
  const project = loadProjectIncremental(dir);
  const tags = loadTags(dir);
  seenElements.set(dir, new Set(Object.entries(project.elements).flatMap(([typeId, list]) => list.map((e) => elementFile(dir, typeId, e.id).toLowerCase()))));
  const textures = projectPngs(dir);
  const next: ProjectSnapshot = {
    dir, rev: nextRev(dir), project, ...problems(project, tags, dir, textures), textures, needsMigration: needsMigration(dir), tags,
    sounds: listResources(dir, "sound"), models: listResources(dir, "model"), structures: listResources(dir, "structure"),
    fonts: listResources(dir, "font"), fontSettings: Object.fromEntries(projectFonts(dir).map((f) => [f.name, f.settings])),
    soundEvents: soundEvents(dir, project.mod.id, projectSoundFiles(dir)), animations: projectAnimations(dir),
    locked: lockedElements(dir).map((l) => `${l.type}/${l.id}`),
    codeEdits: codeEditElements(dir).map((e) => `${e.type}/${e.id}`),
  };
  lastSnapshots.set(dir, next);
  return next;
}

/** The project's problems, shown and ignored as its problems.json says (KUYRUK 196). */
function problems(project: ModProject, tags: ElementTag[], dir: string, textures: string[]): Pick<ProjectSnapshot, "issues" | "ignoredIssues"> {
  let memo = issueMemos.get(dir);
  if (!memo) issueMemos.set(dir, (memo = newElementIssueMemo()));
  memo.files = textures.join("\n");
  const { shown, ignored } = classify([...validateProject(project, dir, memo), ...validateTags(tags, project)], loadProblemSettings(dir));
  return { issues: shown, ignoredIssues: ignored };
}

/** What validating each element found per project (Q303), so a save or an outside change validates only the elements it re-read. */
const issueMemos = new Map<string, ElementIssueMemo>();

/** The worker thread that validates projects off the main process (Q469); started on the first save, kept for the session. */
let validator: Worker | undefined;
let validationId = 0;
const validationWaiting = new Map<number, (reply: ValidationReply) => void>();
function validateInWorker(dir: string): Promise<ValidationReply> {
  if (!validator) {
    const worker = (validator = new Worker(join(__dirname, "..", "validation", "index.js")));
    const fail = (message: string) => { for (const [id, done] of validationWaiting) done({ id, error: message }); validationWaiting.clear(); if (validator === worker) validator = undefined; };
    worker.on("message", (reply: ValidationReply) => { validationWaiting.get(reply.id)?.(reply); validationWaiting.delete(reply.id); });
    worker.on("error", (error) => fail(error.message));
    worker.on("exit", () => fail("the validation worker ended"));
    worker.unref();
  }
  const id = ++validationId;
  return new Promise((resolve) => { validationWaiting.set(id, resolve); validator!.postMessage({ id, dir } satisfies ValidationRequest); });
}

/** Per project: a validation is running / another save came in while it ran. */
const issueRuns = new Map<string, { running: boolean; again: boolean }>();

/**
 * After a save: validates the project in the worker and, when the problems changed, sends the window a patch of them
 * ("project:issues"). Saves that arrive meanwhile share one more run. A failed run falls back to validating here.
 */
function scheduleIssues(sender: WebContents, dir: string): void {
  const state = issueRuns.get(dir) ?? { running: false, again: false };
  issueRuns.set(dir, state);
  if (state.running) { state.again = true; return; }
  state.running = true;
  void (async () => {
    try {
      do {
        state.again = false;
        const reply = await validateInWorker(dir);
        const last = lastSnapshots.get(dir);
        if (!last || sender.isDestroyed()) break;
        const found = "error" in reply ? problems(last.project, last.tags, dir, last.textures) : { issues: reply.shown, ignoredIssues: reply.ignored };
        const next: ProjectSnapshot = { ...last, rev: nextRev(dir), ...found };
        const patches = diffPatches(last, next);
        if (!patches.length) continue;
        lastSnapshots.set(dir, next);
        sender.send("project:issues", { dir, base: last.rev, rev: next.rev, patches });
      } while (state.again);
    } finally {
      state.running = false;
    }
  })();
}

/** The last full snapshot of each project, kept up to date by the saves of single elements. */
const lastSnapshots = new Map<string, ProjectSnapshot>();

const nextRev = (dir: string): number => (lastSnapshots.get(dir)?.rev ?? 0) + 1;

/**
 * The reply of a save (Q286): the immer patches from the snapshot the window holds (the last one sent) to the new one,
 * instead of the whole snapshot, which was ~4 MB on ETREconomy. The first snapshot of a project has nothing to compare
 * with and goes whole; the preload applies the patches, and asks for a reload when it does not hold the `base` revision.
 */
function saveReply(dir: string, compute: () => ProjectSnapshot): SnapshotReply {
  const before = lastSnapshots.get(dir);
  const next = compute();
  return before ? { patch: { base: before.rev, rev: next.rev, patches: diffPatches(before, next) } } : { snapshot: next };
}

/**
 * The snapshot after one element was saved: the last snapshot with that element re-read from its file and the issues
 * validated again, instead of loading the whole project from disk. On ETREconomy (677 procedures) the full reload took
 * ~0.6 s of this (main) process after every autosave, which also held back input to the window (KUYRUK 185). Changes
 * from outside still come through the watcher, which reloads the whole project. A new element, a game rule (its rename
 * rewrites other elements) or a project that was just migrated take the full reload.
 */
function snapshotWithElement(dir: string, typeId: string, id: string, deferIssues = false): ProjectSnapshot {
  const last = lastSnapshots.get(dir);
  const list = last?.project.elements[typeId];
  const index = list?.findIndex((e) => e.id === id) ?? -1;
  const element = last && list && index >= 0 && typeId !== "game_rule" && !last.needsMigration ? loadElement(dir, typeId, id) : undefined;
  if (!last || !list || !element) return snapshot(dir);
  const project = { ...last.project, elements: { ...last.project.elements, [typeId]: list.with(index, element) } };
  // With deferIssues the problems of the snapshot before the save stay until the worker has validated the new element.
  const next: ProjectSnapshot = { ...last, rev: nextRev(dir), project, ...(deferIssues ? {} : problems(project, last.tags, dir, last.textures)) };
  lastSnapshots.set(dir, next);
  return next;
}

/**
 * The snapshot after outside changes (Q303): when every changed path is the file of an element the window already has
 * (the usual agent edit over MCP), only those files are read again and the rest of the snapshot is kept; anything else (a new
 * or deleted element, mod settings, localization, folders, a game rule, no list of paths) takes the full reload.
 */
function snapshotWithFiles(dir: string, paths?: string[]): ProjectSnapshot {
  const last = lastSnapshots.get(dir);
  if (!paths?.length || !last || last.needsMigration) return snapshot(dir);
  const { types } = typeRegistry();
  let elements = last.project.elements;
  try {
    for (const path of new Set(paths)) {
      const match = /^elements\/([^/]+)\/(.+)\.json$/.exec(path);
      const type = match && types.find((t) => t.folder === match[1]);
      const list = type && elements[type.id];
      const index = list ? list.findIndex((e) => e.id === match![2]) : -1;
      if (!type || type.id === "game_rule" || !list || index < 0) return snapshot(dir);
      const element = loadElement(dir, type.id, match![2]);
      if (element?.id !== match![2]) return snapshot(dir);
      elements = { ...elements, [type.id]: list.with(index, element) };
    }
  } catch {
    return snapshot(dir);
  }
  const project = { ...last.project, elements };
  const next: ProjectSnapshot = { ...last, rev: nextRev(dir), project, ...problems(project, last.tags, dir, last.textures) };
  lastSnapshots.set(dir, next);
  return next;
}

/**
 * The snapshot after texture files changed (Q303): the file lists and the problems that depend on them are read again, the
 * elements are kept (a texture file is not part of an element).
 */
function snapshotWithTextures(dir: string): ProjectSnapshot {
  const last = lastSnapshots.get(dir);
  if (!last || last.needsMigration) return snapshot(dir);
  const textures = projectPngs(dir);
  // A rewritten PNG may have another size, which the GUI image checks of unchanged elements read.
  const memo = issueMemos.get(dir);
  if (memo) memo.key = undefined;
  const next: ProjectSnapshot = { ...last, rev: nextRev(dir), textures, animations: projectAnimations(dir), ...problems(last.project, last.tags, dir, textures) };
  lastSnapshots.set(dir, next);
  return next;
}

/** Notes a build of the engine (Q328), or says in the panel why not: a running client, server or task is using out/<engine>. */
function claimEngine(engineId: string, line: (text: string) => void): (() => void) | undefined {
  const busy = engineBusyText(engineId);
  if (busy) line(`[mcedge] ${busy}`);
  return busy ? undefined : engineRunStarted({ engine: engineId, kind: "build" });
}

/** Build > Regenerate code: the engines' projects are generated again without a build; locked files stay as they are. */
async function regenerate(sender: WebContents, dir: string, engineIds: string[]): Promise<void> {
  const events = buildEvents(sender, engineIds, () => false);
  const { send } = events;
  const generation = generatorSession();
  try {
    const locked = lockedElements(dir);
    for (const engine of listEngines().filter((e) => engineIds.includes(e.id))) {
      send({ type: "start", engineId: engine.id });
      const release = claimEngine(engine.id, (text) => send({ type: "line", engineId: engine.id, line: text }));
      if (!release) {
        send({ type: "done", engineId: engine.id, ok: false });
        continue;
      }
      try {
        const { skipped, warnings, codeEdits } = await generation.generate(dir, engine.id, join(dir, "out", engine.id)).done;
        skipped.forEach((s) => send({ type: "line", engineId: engine.id, line: `[mcedge] skipped ${s.typeId}/${s.id}: ${s.reason}` }));
        warnings.forEach((w) => send({ type: "line", engineId: engine.id, line: `[mcedge] not generated: ${w}` }));
        for (const l of locked) {
          const files = l.engines.find((e) => e.engine === engine.id)?.files.length ?? 0;
          if (files) send({ type: "line", engineId: engine.id, line: `[mcedge] locked: ${l.type}/${l.id} keeps ${files} file(s)` });
        }
        for (const element of new Set((codeEdits ?? []).map((r) => r.element))) {
          const mine = codeEdits!.filter((r) => r.element === element);
          send({ type: "line", engineId: engine.id, line: `[mcedge] code edits: ${element} ${mine.filter((r) => r.status === "applied").length}/${mine.length} applied` });
        }
        send({ type: "line", engineId: engine.id, line: `[mcedge] regenerated out/${engine.id}` });
        send({ type: "done", engineId: engine.id, ok: true });
      } catch (error) {
        send({ type: "line", engineId: engine.id, line: `[mcedge] ${errorMessage(error)}` });
        send({ type: "done", engineId: engine.id, ok: false });
      } finally {
        release();
      }
    }
  } catch (error) {
    events.close(error);
  } finally {
    generation.close();
    events.close();
  }
}

/**
 * The build or export running now, so Build & run > Cancel task (KUYRUK 135) can stop its Gradle process and skip the
 * engines still waiting.
 */
const activeBuild: { run?: GradleRun; generation?: { stop(): void }; cancelled: boolean } = { cancelled: false };
export const buildRunning = () => !!activeBuild.run || !!activeBuild.generation || clientRuns.size > 0;
export function cancelBuild(): boolean {
  if (!activeBuild.run && !activeBuild.generation) return false;
  activeBuild.cancelled = true;
  activeBuild.run?.stop();
  activeBuild.generation?.stop();
  return true;
}

/**
 * The generation step of a build or export (Q302: in a utility process, Q466: one for all its engines); Cancel task stops
 * it like the Gradle run.
 */
async function generateForBuild(session: GeneratorSession, dir: string, engineId: string, outDir: string) {
  const run = session.generate(dir, engineId, outDir);
  activeBuild.generation = run;
  try {
    return await run.done;
  } finally {
    activeBuild.generation = undefined;
  }
}

async function build(sender: WebContents, dir: string, engineIds: string[]): Promise<void> {
  const events = buildEvents(sender, engineIds, () => activeBuild.cancelled);
  const { send } = events;
  activeBuild.cancelled = false;
  const generation = generatorSession();
  try {
    const mod = loadModInfo(dir);
    const engines = listEngines().filter((engine) => engineIds.includes(engine.id));
    for (const engine of engines) {
      let release: (() => void) | undefined;
      const line = (text: string) => send({ type: "line", engineId: engine.id, line: text });
      send({ type: "start", engineId: engine.id });
      if (activeBuild.cancelled) {
        line("[mcedge] cancelled");
        send({ type: "done", engineId: engine.id, ok: false, stopped: true });
        continue;
      }
      release = claimEngine(engine.id, line);
      if (!release) {
        send({ type: "done", engineId: engine.id, ok: false });
        continue;
      }
      try {
        if (!checkProject(dir, line)) {
          send({ type: "done", engineId: engine.id, ok: false });
          continue;
        }
        requireActive(engine.id);
        await ensureToolchains(toolchainNeeds(engine), (p) => line(`[mcedge] downloading ${p.kind} ${p.version}: ${Math.round(p.received / 1e6)} MB`));
        await resolveModDependencies(mod.dependencies, engine, { onLine: line });
        const outDir = join(dir, "out", engine.id);
        const generated = await generateForBuild(generation, dir, engine.id, outDir).catch((error) => {
          if (activeBuild.cancelled) return undefined;
          throw error;
        });
        if (!generated) {
          line("[mcedge] cancelled");
          send({ type: "done", engineId: engine.id, ok: false, stopped: true });
          continue;
        }
        const { skipped, warnings } = generated;
        skipped.forEach((s) => line(`[mcedge] skipped ${s.typeId}/${s.id}: ${s.reason}`));
        warnings.forEach((w) => line(`[mcedge] not generated: ${w}`));
        const result = await buildTarget(engine, outDir, line, (r) => (activeBuild.run = r));
        send({ type: "done", engineId: engine.id, ok: result.ok && !!result.jar, jar: result.jar, ...(activeBuild.cancelled ? { stopped: true } : {}) });
      } catch (error) {
        line(`[mcedge] ${buildText("build.error")}: ${errorMessage(error)}`);
        send({ type: "done", engineId: engine.id, ok: false, ...(activeBuild.cancelled ? { stopped: true } : {}) });
      } finally {
        release?.();
        activeBuild.run = undefined;
      }
    }
  } catch (error) {
    events.close(error);
  } finally {
    generation.close();
    events.close();
  }
}

/**
 * Export: the same build as Build, one engine after another, then the jar is copied to the chosen folder
 * under the file name pattern. Progress goes out as build events, so the status bar and build panel follow it.
 */
async function exportJars(sender: WebContents, dir: string, engineIds: string[], folder: string, pattern: string): Promise<ExportResult[]> {
  const events = buildEvents(sender, engineIds, () => activeBuild.cancelled);
  const { send } = events;
  const results: ExportResult[] = [];
  activeBuild.cancelled = false;
  const generation = generatorSession();
  try {
    updateAppState((state) => (state.exportFolders[dir] = folder));
    mkdirSync(folder, { recursive: true });
    const mod = loadModInfo(dir);
    // One name for two engines would overwrite a jar and still report both as exported: refused before any build.
    const clash = exportNameClash(pattern, listEngines().filter((e) => engineIds.includes(e.id))
      .map((e) => ({ modid: mod.id, modversion: mod.version, loader: e.loader, mc: e.minecraft, engine: e.id })));
    if (clash) throw new Error(buildText("export.patternClash").replace("{name}", clash));
    for (const engine of listEngines().filter((e) => engineIds.includes(e.id))) {
      const line = (text: string) => send({ type: "line", engineId: engine.id, line: text });
      send({ type: "start", engineId: engine.id });
      if (activeBuild.cancelled) {
        line("[mcedge] cancelled");
        results.push({ engineId: engine.id, ok: false, skipped: [], warnings: [] });
        send({ type: "done", engineId: engine.id, ok: false, stopped: true });
        continue;
      }
      const release = claimEngine(engine.id, line);
      if (!release) {
        results.push({ engineId: engine.id, ok: false, skipped: [], warnings: [] });
        send({ type: "done", engineId: engine.id, ok: false });
        continue;
      }
      try {
        if (!checkProject(dir, line)) {
          results.push({ engineId: engine.id, ok: false, skipped: [], warnings: [] });
          send({ type: "done", engineId: engine.id, ok: false });
          continue;
        }
        requireActive(engine.id);
        await ensureToolchains(toolchainNeeds(engine), (p) => line(`[mcedge] downloading ${p.kind} ${p.version}: ${Math.round(p.received / 1e6)} MB`));
        await resolveModDependencies(mod.dependencies, engine, { onLine: line });
        const outDir = join(dir, "out", engine.id);
        const { skipped, warnings } = await generateForBuild(generation, dir, engine.id, outDir);
        skipped.forEach((s) => line(`[mcedge] skipped ${s.typeId}/${s.id}: ${s.reason}`));
        warnings.forEach((w) => line(`[mcedge] not generated: ${w}`));
        const result = await buildTarget(engine, outDir, line, (r) => (activeBuild.run = r));
        let jar: string | undefined;
        if (result.ok && result.jar) {
          jar = join(folder, exportFileName(pattern, {
            modid: mod.id, modversion: mod.version, loader: engine.loader, mc: engine.minecraft, engine: engine.id,
          }));
          copyFileSync(result.jar, jar);
        }
        results.push({ engineId: engine.id, ok: !!jar, jar, logFile: result.logFile, skipped, warnings });
        send({ type: "done", engineId: engine.id, ok: !!jar, jar });
      } catch (error) {
        line(`[mcedge] ${buildText("build.error")}: ${errorMessage(error)}`);
        results.push({ engineId: engine.id, ok: false, skipped: [], warnings: [] });
        send({ type: "done", engineId: engine.id, ok: false, ...(activeBuild.cancelled ? { stopped: true } : {}) });
      } finally {
        release();
        activeBuild.run = undefined;
      }
    }
    // The next changelog starts here, but only when the whole batch built (KUYRUK 168).
    if (results.length && results.every((r) => r.ok)) {
      await recordExport(dir, mod.version);
      markOwn([join(dir, LAST_EXPORT)]);
    }
  } catch (error) {
    // Before or after the engines (the folder, the project info, the changelog): the engines still open end as failed.
    events.close(error);
    for (const engineId of engineIds) if (!results.some((r) => r.engineId === engineId)) results.push({ engineId, ok: false, skipped: [], warnings: [] });
  } finally {
    generation.close();
    events.close();
  }
  return results;
}

/**
 * Export with publishing (Q238): the checks first (projects, tokens, an untagged version), then the export builds, then
 * the gate and uploads. Each step runs only when the one before passed for every engine, so a failure uploads nothing.
 */
async function publishJars(sender: WebContents, dir: string, engineIds: string[], folder: string, pattern: string, options: PublishOptions): Promise<PublishRun> {
  const mod = loadProject(dir).mod;
  const problems = await publishProblems(dir, mod, options.platforms);
  if (problems.length) return { problems, results: [] };
  const results = await exportJars(sender, dir, engineIds, folder, pattern);
  if (!results.length || results.some((r) => !r.ok)) return { problems, results };
  const engines = listEngines();
  const built = results.map((r) => ({ engine: engines.find((e) => e.id === r.engineId)!, jar: r.jar!, projectDir: join(dir, "out", r.engineId) }));
  const line = (engineId: string, text: string) => sender.send("build:event", { type: "line", engineId, line: text } satisfies BuildEvent);
  return { problems, results, outcome: await gateAndUpload(dir, mod, built, options, line) };
}

/**
 * A client of an engine as a player (default Dev), optionally joining the engine's test server. Clients with other
 * player names may run at the same time (KUYRUK 190): each has its own key, init script and log, and they share the
 * Gradle project and run/ folder. Only the first client of an engine generates the project; later ones start from it
 * as it is, so a running game's build is never changed under it.
 */
async function run(sender: WebContents, dir: string, engineId: string, options: ClientRunOptions = {}): Promise<void> {
  const engine = listEngines().find((e) => e.id === engineId);
  const player = options.player ?? DEFAULT_PLAYER;
  const key = clientRunKey(engineId, player);
  if (!engine || !isPlayerName(player) || clientRuns.has(key)) return;
  // Only the first game of an engine generates; a client of a running server (or of another player) starts from the
  // project as it was generated last. A build or Gradle task of the engine stops any start (Q328).
  const first = !engineGameRunning(engineId);
  const send = (event: BuildEvent) => sender.send("build:event", event);
  const line = (text: string) => send({ type: "line", engineId: key, line: text });
  const busy = engineBusyText(engineId, false);
  if (busy) {
    send({ type: "start", engineId: key });
    line(`[mcedge] ${busy}`);
    send({ type: "done", engineId: key, ok: false });
    return;
  }
  clientRuns.set(key, undefined);
  clientStopping.delete(key);
  const release = engineRunStarted({ engine: engineId, kind: "client", player });
  send({ type: "start", engineId: key });
  try {
    requireActive(engine.id);
    await ensureToolchains(toolchainNeeds(engine));
    const outDir = join(dir, "out", engine.id);
    if (first) {
      if (!checkProject(dir, line)) {
        send({ type: "done", engineId: key, ok: false });
        return;
      }
      await resolveModDependencies(loadModInfo(dir).dependencies, engine, { onLine: line });
      // A profile client gets the frame counter of the profiler (Q384); only the first client of an engine generates.
      await generateInChild(dir, engine.id, outDir, options.profile ? { probe: { frames: true } } : undefined).done;
    }
    // UI tests start the app with MCEDGE_MUTE_CLIENTS=1; the user's own runs keep their sound.
    if (process.env.MCEDGE_MUTE_CLIENTS === "1") muteClient(outDir);
    const setup = engineSetup(engine, outDir);
    const tasks = clientTasks(setup, engine.minecraft, { player, join: options.join, profile: options.profile });
    line(`[mcedge] player ${player}${options.join ? `, joining the test server on port ${testServerPort(outDir)}` : ""}`);
    const gradle = runGradle(setup, tasks, logPath(setup, clientLogName(player)), line);
    clientRuns.set(key, gradle);
    if (clientStopping.has(key)) gradle.stop();
    const exitCode = await gradle.done;
    send({ type: "done", engineId: key, ok: exitCode === 0, stopped: clientStopping.delete(key) });
  } catch (error) {
    line(`[mcedge] ${error instanceof Error ? error.message : String(error)}`);
    send({ type: "done", engineId: key, ok: false, stopped: clientStopping.delete(key) });
  } finally {
    clientRuns.delete(key);
    release();
  }
}

/** File of an element: elements/<type folder>/<id>.json. */
function elementFile(dir: string, typeId: string, id: string): string {
  return join(dir, "elements", typeRegistry().byId.get(typeId)?.folder ?? typeId, `${id}.json`);
}