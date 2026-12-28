import { typeFields, type Element } from "../elements/model.ts";
import { typeRegistry } from "../elements/registry.ts";
import { compileProcedure, defaultValue, type CompiledProcedure, type CompileIssue, type CompileScope, type ProcEnv, type Segment } from "../procedures/compile.ts";
import { ImportSet } from "../procedures/javaNames.ts";
import { DEPENDENCIES, type Dependency } from "../procedures/model.ts";
import { compileScope, globalVars, syncsVariables, type FieldUse } from "../procedures/project.ts";
import { BLOCK_PLACE_LISTENERS, HOE_USE_LISTENERS } from "../procedures/triggers.ts";
import { FABRIC_HOOKS, hookMixins, hookSource, usedHooks } from "../procedures/fabricHooks.ts";
import { itemPathSource } from "./itemTransport.ts";
import { structurePartSource } from "./structures.ts";
import { blockDataHolderSource, blockPlaceEventsSource, blockPlaceMixin, helperSources, hoeUseEventsSource, hoeUseMixin, networkSources, procedureSources, registrationSource, SYNC_SEGMENT, variablesSource, type JavaSource } from "../procedures/runtime.ts";
import { elementTriggers, GLOBAL_TRIGGERS_BY_ID, triggerCode, type ElementTrigger, type ElementTriggerCtx } from "../procedures/triggers.ts";
import { commonTag } from "./commonTags.ts";
import { travelSource, travelTick, usesTravel } from "./entityTravel.ts";
import { cameraClientInit, cameraEffectsMixin, cameraSegments, cameraSources, usesCamera } from "./cameraEffects.ts";
import { riderLockClientInit, riderLockInit, riderLockMixin, riderLockSegment, riderLockSources, usesRiderLock } from "./riderLock.ts";
import { entityAnimationsSource, unknownAnimations, usesEntityAnimations } from "./mob/animations.ts";
import { bubbleClientInit, bubbleRenderMixin, bubbleRenderSource, bubbleSegment, bubblesSource, bubbleTick, usesBubbles } from "./bubbles.ts";
import { hologramClientInit, hologramRenderSource, hologramSegment, hologramsSource, hologramTick, usesHolograms } from "./holograms.ts";
import { hologramSignRendererSource, hologramSignScreenSource, hologramSignsSource, signClientInit, signSegments, usesHologramSigns } from "./hologramSigns.ts";
import { toastClientInit, toastRenderSource, toastSegment, toastsSource, usesToasts } from "./toasts.ts";
import { guiSessionsClass, guiSessionsSource, sessionGuis, usesSessions } from "./guiSessions.ts";
import { transitionsSource } from "./transitions.ts";
import { radialClientInit, radialSegments, radialServerHooks, radialSources, radialUsed } from "./radial.ts";
import { worldMapSegments, worldMapSettings, worldMapSources, worldMapTick, worldMapUsed } from "./worldMap.ts";
import { worldMapClientInit } from "./worldMapClient.ts";
import { isHover, isSeated } from "./mob/vehicle.ts";
import { pascal } from "./java.ts";
import type { GenEnv } from "./typeModule.ts";

/**
 * Procedure generation for one engine, computed once per generate run and shared by the procedure type module
 * (procedure classes, packets, registrations) and the element modules (overrides calling procedures).
 */
export interface ProcedureBuild {
  env: ProcEnv;
  compiled: Map<string, CompiledProcedure>;
  sources: JavaSource[];
  /** Mod constructor statements (modBus in scope on Forge/NeoForge). */
  init: string[];
  /** Client initialisation statements (modBus in scope on Forge/NeoForge). */
  clientInit: string[];
  /** Problems to report with the build: blocks or triggers this engine does not generate. */
  warnings: string[];
  /** Fabric mixins the procedures need. */
  mixins: { id: string; code: string; client?: boolean }[];
  /** Whether the mod has the bubble runtime (<Mod>Bubbles), which reads bubbles.json. */
  bubbles: boolean;
  /** The world map's runtime is written (Q518). */
  worldMap: boolean;
  /** Whether a procedure plays entity animations (Q517), so <Mod>EntityAnimations is there. */
  entityAnimations: boolean;
  uses: FieldUse[];
  scope: CompileScope;
  /** A procedure changes the damage of a hit (Q514): ProcedureHelpers has beginDamage / endDamage. */
  changesDamage: boolean;
}

const builds = new WeakMap<object, Map<string, ProcedureBuild>>();

export function procEnv(env: GenEnv): ProcEnv {
  return { gen: env.mc, loader: env.loader, modId: env.modId, pkg: env.project.mod.package, modClass: `${pascal(env.modId)}Mod`, tag: (id) => commonTag(env, id), element: (typeId, id) => env.generated[typeId]?.find((e) => e.id === id), ...(env.probe?.profile ? { profile: true } : {}), ...(env.probe && !env.probe.profile ? { probe: true } : {}) };
}

/**
 * Q466: builds of a frozen project (the MCP server's and a build session's cached project, Q461: the same object while no
 * project file changed), so project_summary and later generations do not compile every procedure again. A project read
 * fresh is a new object each time and only shares builds within one generation (`builds`).
 */
const frozenBuilds = new WeakMap<object, Map<string, ProcedureBuild>>();

export function procedureBuild(env: GenEnv): ProcedureBuild {
  const perProject = builds.get(env.generated) ?? new Map<string, ProcedureBuild>();
  builds.set(env.generated, perProject);
  const known = perProject.get(env.engine.id);
  if (known) return known;
  const frozen = Object.isFrozen(env.project) ? frozenBuilds.get(env.project) ?? frozenBuilds.set(env.project, new Map()).get(env.project)! : undefined;
  // Everything else the build reads: the project folder, its own datapack tags and the probe settings.
  const key = JSON.stringify([env.engine.id, env.projectDir, [...(env.ownTags ?? [])].sort(), env.probe ?? null]);
  const build = frozen?.get(key) ?? createBuild(env);
  frozen?.set(key, build);
  perProject.set(env.engine.id, build);
  return build;
}

function createBuild(env: GenEnv): ProcedureBuild {
  const penv = procEnv(env);
  const project = { elements: env.generated, variables: env.project.variables };
  const { scope, uses } = compileScope(project, typeRegistry().byId, penv.modClass);
  const compiled = new Map<string, CompiledProcedure>();
  const warnings: string[] = [];
  const segments: Segment[] = [];
  const helpers = new Set<string>();
  let usesQueue = false;
  for (const unit of scope.procedures.values()) {
    const result = compileProcedure(unit, scope, penv);
    compiled.set(unit.id, result);
    segments.push(...result.segments);
    result.helpers.forEach((h) => helpers.add(h));
    usesQueue ||= result.usesQueue;
    for (const issue of summarize(result.issues)) warnings.push(`procedure/${unit.id}: ${issue}`);
  }
  // Global triggers; client ones (Q300) are registered by the client initialisation.
  const changesDamage = helpers.has("setDamageAmount");
  const triggers: string[] = [];
  const clientTriggers: string[] = [];
  for (const element of env.generated.procedure ?? []) {
    const id = String(element.globalTrigger ?? "no_ext_trigger");
    const unit = scope.procedures.get(element.id)!;
    const trigger = GLOBAL_TRIGGERS_BY_ID.get(id);
    const code = trigger && triggerCode(trigger.code, penv.gen, penv.loader);
    if (!code) {
      if (id !== "no_ext_trigger") warnings.push(`procedure/${element.id}: global trigger "${id}" is not generated for ${env.engine.name}`);
      continue;
    }
    const imports = new ImportSet(penv.gen);
    const call = `${penv.pkg}.procedures.${unit.className}.execute(${unit.deps.map((d) => "%" + d).join(", ")})`;
    const text = code({
      changesDamage,
      run: (deps, cancel, setAmount) => {
        const args = call.replace(/%(\w+)/g, (_, d: Dependency) => deps[d] ?? defaultValue(DEPENDENCIES[d].type === "world" ? undefined : (DEPENDENCIES[d].type as never), imports));
        // The cancel flag is scoped to this dispatch (Q281); finally keeps it balanced when the procedure throws.
        const h = `${penv.pkg}.procedures.ProcedureHelpers`;
        const damage = setAmount && changesDamage;
        return `boolean mcedgeCancel = ${h}.beginEvent();\n${damage ? `float[] mcedgeOuter = ${h}.beginDamage();\nfloat mcedgeAmount = Float.NaN;\n` : ""}try {\n${args};\n} finally {\n${damage ? `mcedgeAmount = ${h}.endDamage(mcedgeOuter);\n` : ""}mcedgeCancel = ${h}.endEvent(mcedgeCancel);\n}${cancel ? `\nif (mcedgeCancel) {\n${cancel}\n}` : ""}${damage ? `\nif (!Float.isNaN(mcedgeAmount)) {\n${setAmount("mcedgeAmount")}\n}` : ""}`;
      },
    });
    if (text) (trigger.side === "client" ? clientTriggers : triggers).push(text);
  }
  if (changesDamage && penv.gen === "1.16.5") triggers.push("ProcedureHelpers.incomingDamageEvents();");
  // Defaults of missing dependencies reference simple names; qualify the few that can appear.
  const qualified = triggers.map((t) => qualifyDefaults(t, penv));
  // Client registrations sit in the mod's client class (another package, one method): a hook's events class is named in full
  // and each registration gets its own block, so the cancel flag of one does not clash with the next.
  const qualifiedClient = clientTriggers.map((t) => `{
${qualifyDefaults(t, penv).replace(/\b(\w+Events)\.LISTENERS/g, `${penv.pkg}.procedures.$1.LISTENERS`)}
}`);
  // MCEdge's own Fabric events the triggers listen to (Q300).
  const elementHooks = penv.loader === "fabric" ? elementFabricHooks(env) : new Set<string>();
  const hooks = penv.loader === "fabric" ? FABRIC_HOOKS.filter((h) => usedHooks([...qualified, ...qualifiedClient]).includes(h) || elementHooks.has(h.id)) : [];
  const vars = env.project.variables.map((v) => ({ ...globalVars(project).get(v.name)!, initial: v.initial, scope: v.scope }));
  // The runtime is written for procedures, and for radial menus, the world map and hologram signs even in a mod without any.
  const signs = usesHologramSigns(env);
  const hasProcedures = compiled.size > 0 || (env.generated.radial_menu?.length ?? 0) > 0 || (env.generated.world_map?.length ?? 0) > 0 || signs;
  if (signs) segments.push(...signSegments(penv));
  const listensToPlace = qualified.some((t) => t.includes(BLOCK_PLACE_LISTENERS));
  const listensToHoe = qualified.some((t) => t.includes(HOE_USE_LISTENERS));
  const syncsVars = syncsVariables(project);
  // GUI labels and bars whose procedure runs on the server: the menu sends each text when it changes (KUYRUK 105, Q516).
  const syncsGuiText = (env.generated.gui ?? []).some((g) => guiServerTexts(g, scope).length > 0);
  if (syncsGuiText) segments.push({ name: GUI_TEXT_SEGMENT, path: "gui_text", direction: "toClient", fields: [{ name: "menu", type: "number" }, { name: "index", type: "number" }, { name: "text", type: "text" }], method: "receive", owner: guiTextClass(penv) });
  // Session GUIs (Q205): each menu sends its session's id and values to its player when they change.
  const syncsSessions = compiled.size > 0 && sessionGuis(env).length > 0;
  if (syncsSessions) segments.push({ name: GUI_SESSION_SEGMENT, path: "gui_session", direction: "toClient", fields: [{ name: "menu", type: "number" }, { name: "session", type: "text" }, { name: "data", type: "tag" }], method: "receive", owner: guiSessionsClass(env) });
  const procedureCode = [...compiled.values()].map((c) => `${c.source}${c.clientSource ?? ""}`);
  // Radial menus (Q227): one runtime for every menu, with its packets, server hooks and the bubbles its slices show.
  const radial = radialUsed(env, procedureCode, qualified);
  if (radial) {
    segments.push(...radialSegments(penv));
    qualified.push(...radialServerHooks(penv));
  }
  // Status bubbles (Q206): a store ticked on the server and sent to each dimension's clients.
  const bubbles = radial || usesBubbles(penv, procedureCode);
  if (bubbles) {
    segments.push(bubbleSegment(penv));
    qualified.push(bubbleTick(penv));
  }
  // Entity animations (Q517): what procedures play on living entities with their own model.
  const entityAnimations = usesEntityAnimations(penv, procedureCode);
  if (entityAnimations) warnings.push(...unknownAnimations(env, (env.generated.procedure ?? []).filter((e) => compiled.has(e.id))));
  // Moving entities to another dimension (Q520).
  const travels = usesTravel(penv, procedureCode);
  if (travels && penv.gen === "1.16.5") qualified.push(travelTick(penv));
  // Riders who cannot get off by sneaking (Q523): a mixin, on 1.16.5 events and a packet.
  const locksRiders = usesRiderLock(procedureCode);
  if (locksRiders && penv.gen === "1.16.5") {
    segments.push(riderLockSegment(penv));
    qualified.push(...riderLockInit(penv));
  }
  // Camera shake, flash and fade (Q521): packets the client plays.
  const camera = usesCamera(penv, procedureCode);
  if (camera) segments.push(...cameraSegments(penv));
  // Holograms (Q288): placed by procedures, kept on the server and sent to each dimension's clients.
  const holograms = usesHolograms(penv, procedureCode);
  if (holograms) {
    segments.push(hologramSegment(penv));
    qualified.push(hologramTick(penv));
  }
  // Toasts (Q289): sent to players by procedures, drawn on each client's HUD.
  const toasts = usesToasts(penv, procedureCode);
  if (toasts) segments.push(toastSegment(penv));
  // The world map (Q518): waypoints kept and sent by the server, the picture painted by each client.
  const worldMap = worldMapUsed(env, procedureCode, qualified);
  if (worldMap) {
    segments.push(...worldMapSegments(penv));
    qualified.push(worldMapTick(penv));
    if (!env.generated.world_map?.length) warnings.push("the map blocks and the waypoint trigger need a World map element: without one there is no minimap and no key, only the Open map block");
  }
  if (syncsVars) segments.push({ name: SYNC_SEGMENT, path: "variables_sync", direction: "toClient", fields: [{ name: "scope", type: "number" }, { name: "data", type: "tag" }], method: "receive", owner: `${penv.pkg}.procedures.${penv.modClass}Variables` });
  const sources: JavaSource[] = [];
  const init: string[] = [];
  const clientInit: string[] = [];
  if (hasProcedures) {
    for (const c of compiled.values()) sources.push(...procedureSources(penv, c));
    sources.push(...helperSources(penv, helpers));
    if (penv.gen !== "1.16.5") sources.push(blockDataHolderSource(penv.pkg));
    // The blocks about carried stacks (Q472) ask the block entity through an interface.
    if ([...helpers].some((name) => name.startsWith("transport"))) sources.push(itemPathSource(env));
    // The structure blocks (Q441) read the controller and member block entities through their interface.
    if (helpers.has("structureFormed") || helpers.has("structureMembers")) sources.push(structurePartSource(env));
    sources.push(...networkSources(penv, segments));
    if (syncsGuiText) sources.push(guiTextSource(penv));
    // Session blocks without a session GUI still need the store (the GUI module writes it otherwise).
    if (!sessionGuis(env).length && usesSessions(env, [...compiled.values()].map((c) => `${c.source}${c.clientSource ?? ""}`))) sources.push(guiSessionsSource(env));
    if (bubbles || holograms || toasts) sources.push(transitionsSource(penv));
    if (bubbles) sources.push(bubblesSource(penv), bubbleRenderSource(penv));
    if (holograms) sources.push(hologramsSource(penv), hologramRenderSource(penv));
    if (toasts) sources.push(toastsSource(penv), toastRenderSource(penv));
    if (entityAnimations) sources.push(entityAnimationsSource(penv));
    if (travels) sources.push(travelSource(penv, { seats: (env.generated.living_entity ?? []).some(isSeated), animations: entityAnimations }));
    if (camera) sources.push(...cameraSources(penv));
    if (locksRiders && penv.gen === "1.16.5") sources.push(...riderLockSources(penv, (env.generated.living_entity ?? []).some(isHover)));
    if (signs) sources.push(hologramSignsSource(penv), hologramSignScreenSource(penv), hologramSignRendererSource(penv));
    if (radial) sources.push(...radialSources(env, penv, (id, deps, returns) => callIn({ env: penv, compiled, scope, warnings }, id, deps, "radial_menu", returns)));
    if (worldMap) {
      const { element } = worldMapSettings(env);
      const condition = typeof element?.displayCondition === "string" && element.displayCondition
        ? callIn({ env: penv, compiled, scope, warnings }, element.displayCondition, { x: "player.getX()", y: "player.getY()", z: "player.getZ()", world: penv.gen === "1.16.5" ? "player.level" : "player.level()", entity: "player" }, `world_map/${element.id}`, "logic") : undefined;
      sources.push(...worldMapSources(env, penv, condition));
    }
    sources.push(registrationSource(penv, qualified, usesQueue, vars.some((v) => v.player), syncsVars, [...helpers].some((name) => /^(set)?[eE]ntitySaved/.test(name))));
    if (listensToPlace) sources.push(blockPlaceEventsSource(penv.pkg));
    if (listensToHoe) sources.push(hoeUseEventsSource(penv.pkg));
    for (const hook of hooks) sources.push(hookSource(penv.pkg, hook, penv.gen));
    sources.push(variablesSource(penv, vars));
    const registration = `${penv.pkg}.procedures.${penv.modClass}Procedures.init(${penv.loader === "fabric" ? "" : "modBus"});`;
    init.push(registration);
    clientInit.push(`${penv.pkg}.procedures.client.${penv.modClass}NetworkClient.register(${penv.loader === "neoforge" ? "modBus" : ""});`);
    clientInit.push(...qualifiedClient);
    if (bubbles) clientInit.push(...bubbleClientInit(penv));
    if (holograms) clientInit.push(...hologramClientInit(penv));
    if (toasts) clientInit.push(...toastClientInit(penv));
    if (camera) clientInit.push(...cameraClientInit(penv));
    if (locksRiders && penv.gen === "1.16.5") clientInit.push(...riderLockClientInit(penv));
    if (signs) clientInit.push(...signClientInit(env, penv));
    if (radial) clientInit.push(...radialClientInit(penv));
    if (worldMap) clientInit.push(...worldMapClientInit(penv));
  }
  return { env: penv, compiled, sources, init, clientInit, warnings, uses, scope, changesDamage, bubbles: bubbles && hasProcedures, worldMap: worldMap && hasProcedures, entityAnimations, mixins: [...(listensToPlace ? [blockPlaceMixin(penv.pkg, env.modId)] : []), ...(listensToHoe ? [hoeUseMixin(penv.pkg, env.modId)] : []),
    ...(camera && penv.loader === "fabric" ? [cameraEffectsMixin(penv)] : []),
    ...(locksRiders && penv.gen !== "1.16.5" ? [riderLockMixin(penv)] : []),
    ...(bubbles && hasProcedures && penv.loader === "fabric" ? [bubbleRenderMixin(penv)] : []),
    ...(hasProcedures ? hooks.flatMap((hook) => hookMixins(penv.pkg, env.modId, hook, penv.gen)) : [])] };
}

/** MCEdge's Fabric events that element fields listen to (their trigger's fabricHook), for the fields an element sets. */
function elementFabricHooks(env: GenEnv): Set<string> {
  const byTrigger = new Map(elementTriggers("x").filter((t) => t.fabricHook).map((t) => [t.id, t.fabricHook!]));
  const ids = new Set<string>();
  for (const [typeId, elements] of Object.entries(env.generated)) {
    const type = typeRegistry().byId.get(typeId);
    if (!type) continue;
    for (const field of typeFields(type)) {
      const hook = field.type === "procedure" ? byTrigger.get(field.trigger ?? "") : undefined;
      if (hook && elements.some((e) => typeof e[field.key] === "string" && e[field.key] !== "")) ids.add(hook);
    }
  }
  return ids;
}

/** Packet carrying a server-computed GUI label text or bar number: menu container id, index, text. */
export const GUI_TEXT_SEGMENT = "GuiTextSync";
/** Packet carrying a session menu's session id and values (Q205): menu container id, session id, values. */
export const GUI_SESSION_SEGMENT = "GuiSessionSync";

/** Client class holding the label texts and bar numbers the open menu's server sent. */
const guiTextClass = (env: ProcEnv) => `${env.pkg}.procedures.client.${env.modClass}GuiText`;

/** A bar's number procedures (Q516), and the index each one's synced number has: the widget's for the value, a negative one for the maximum. */
export const BAR_PROCEDURES = ["valueProcedure", "maxProcedure"] as const;
export const barIndex = (widget: number, key: (typeof BAR_PROCEDURES)[number]) => (key === "valueProcedure" ? widget : -1 - widget);

/** The label texts and bar numbers of a GUI whose procedure runs on the server: the index they are sent under and the procedure. */
export function guiServerTexts(gui: Element, scope: CompileScope): { index: number; procedure: string; returns?: "number" }[] {
  const widgets = (Array.isArray(gui.components) ? gui.components : []) as Record<string, unknown>[];
  const onServer = (id: unknown): id is string => typeof id === "string" && scope.procedures.get(id)?.home === "server";
  return widgets.flatMap((w, index) => {
    if (w.kind === "bar") return BAR_PROCEDURES.flatMap((key) => (onServer(w[key]) ? [{ index: barIndex(index, key), procedure: w[key] as string, returns: "number" as const }] : []));
    const id = w.textProcedure;
    return w.kind === "label" && onServer(id) ? [{ index, procedure: id }] : [];
  });
}

/** Client read of a synced label text or bar number ("" until it arrives), for the screen. */
export function guiTextRead(env: GenEnv, menu: string, index: number): string {
  return `${guiTextClass(procEnv(env))}.text(${menu}, ${index})`;
}

function guiTextSource(env: ProcEnv): JavaSource {
  const legacy = env.gen === "1.16.5";
  const cls = `${env.modClass}GuiText`;
  const level = legacy ? "net.minecraft.world.World" : "net.minecraft.world.level.Level";
  return {
    path: `${env.pkg.replaceAll(".", "/")}/procedures/client/${cls}.java`,
    code: `package ${env.pkg}.procedures.client;

/** Generated by MCEdge: label texts computed by the open menu on the server (sent when they change). */
public final class ${cls} {
    private static int menu = -1;
    private static final java.util.Map<Integer, String> TEXT = new java.util.HashMap<>();

    private ${cls}() {}

    public static void receive(${level} level, double menu, double index, String text) {
        if ((int) menu != ${cls}.menu) {
            TEXT.clear();
            ${cls}.menu = (int) menu;
        }
        TEXT.put((int) index, text);
    }

    public static String text(int menu, int index) {
        return menu == ${cls}.menu ? TEXT.getOrDefault(index, "") : "";
    }
}
`,
  };
}

/** One line per issue kind and block, so a large procedure does not flood the build log. */
function summarize(issues: CompileIssue[]): string[] {
  const counts = new Map<string, number>();
  for (const issue of issues) {
    if (issue.kind === "empty_input") continue;
    const key = `${issue.block ? `${issue.block}: ` : ""}${issue.message}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([key, n]) => (n > 1 ? `${key} (${n} blocks)` : key));
}

function qualifyDefaults(code: string, env: ProcEnv): string {
  const legacy = env.gen === "1.16.5";
  return code
    .replace(/(?<![.\w])ItemStack\.EMPTY\b/g, `${legacy ? "net.minecraft.item" : "net.minecraft.world.item"}.ItemStack.EMPTY`)
    .replace(/(?<![.\w])Blocks\.AIR\b/g, `${legacy ? "net.minecraft.block" : "net.minecraft.world.level.block"}.Blocks.AIR`)
    .replace(/(?<![.\w])Direction\.NORTH\b/g, `${legacy ? "net.minecraft.util" : "net.minecraft.core"}.Direction.NORTH`)
    .replace(/(?<![.\w])InteractionResult\.PASS\b/g, legacy ? "net.minecraft.util.ActionResultType.PASS" : "net.minecraft.world.InteractionResult.PASS");
}

/** Return value types element triggers expect from their procedure (type.json "returns"). */
const RETURN_FOR: Record<string, string> = { logic: "logic", number: "number", actionresulttype: "actionresult" };

/**
 * Call expression of the procedure an element field names, for fields whose caller is not an override (event
 * listeners, key handlers): `deps` maps the dependencies the caller provides. Undefined when the field is empty or
 * its procedure is not generated (reported as a build warning).
 */
export function procedureCall(env: GenEnv, typeId: string, element: Element, fieldKey: string, deps: Partial<Record<Dependency, string>>): string | undefined {
  const procedureId = element[fieldKey];
  if (typeof procedureId !== "string" || !procedureId) return undefined;
  const build = procedureBuild(env);
  const unit = build.compiled.has(procedureId) ? build.scope.procedures.get(procedureId) : undefined;
  if (!unit) {
    build.warnings.push(`${typeId}/${element.id}: ${fieldKey} uses procedure "${procedureId}", which is not generated`);
    return undefined;
  }
  const imports = new ImportSet(build.env.gen);
  return `${build.env.pkg}.procedures.${unit.className}.execute(${unit.deps.map((d) => deps[d] ?? qualifyDefaults(defaultValue(DEPENDENCIES[d].type === "world" ? undefined : (DEPENDENCIES[d].type as never), imports), build.env)).join(", ")})`;
}

/**
 * Call expression of a procedure named outside an element field (a block field of an embedded program, a list row):
 * undefined when empty, not generated, or not returning `returns` (each reported as a build warning under `where`).
 */
export function procedureCallById(env: GenEnv, procedureId: unknown, deps: Partial<Record<Dependency, string>>, where: string, returns?: "logic" | "number" | "vector"): string | undefined {
  if (typeof procedureId !== "string" || !procedureId) return undefined;
  return callIn(procedureBuild(env), procedureId, deps, where, returns);
}

/** Return type of a generated procedure ("logic", "number", ...), undefined when empty, not generated or returning nothing. */
export function procedureReturnType(env: GenEnv, procedureId: unknown): string | undefined {
  if (typeof procedureId !== "string" || !procedureId) return undefined;
  const build = procedureBuild(env);
  return build.compiled.has(procedureId) ? build.scope.procedures.get(procedureId)?.returnType : undefined;
}

/** procedureCallById within a build, also while it is being made. */
function callIn(build: Pick<ProcedureBuild, "env" | "compiled" | "scope" | "warnings">, procedureId: string, deps: Partial<Record<Dependency, string>>, where: string, returns?: "logic" | "number" | "vector"): string | undefined {
  const unit = build.compiled.has(procedureId) ? build.scope.procedures.get(procedureId) : undefined;
  if (!unit) {
    build.warnings.push(`${where} uses procedure "${procedureId}", which is not generated`);
    return undefined;
  }
  if (returns && unit.returnType !== returns) {
    build.warnings.push(`${where} needs procedure "${procedureId}" to return ${returns}`);
    return undefined;
  }
  const imports = new ImportSet(build.env.gen);
  return `${build.env.pkg}.procedures.${unit.className}.execute(${unit.deps.map((d) => deps[d] ?? qualifyDefaults(defaultValue(DEPENDENCIES[d].type === "world" ? undefined : (DEPENDENCIES[d].type as never), imports), build.env)).join(", ")})`;
}

/** Records a problem of an element this engine generates only in part. */
export function buildWarning(env: GenEnv, text: string): void {
  const warnings = procedureBuild(env).warnings;
  if (!warnings.includes(text)) warnings.push(text);
}

/**
 * Overrides calling an element's procedures, for the element triggers this engine generates. `extras` passes
 * behaviour an override must keep (an item that starts using on right-click, a block's tick schedule).
 */
export function procedureMembers(env: GenEnv, typeId: string, element: Element, extras: Record<string, string> = {}): { members: string[]; handled: Set<string> } {
  const build = procedureBuild(env);
  const type = typeRegistry().byId.get(typeId);
  const members: string[] = [];
  const handled = new Set<string>();
  if (!type) return { members, handled };
  const byId = new Map(elementTriggers(build.env.pkg).map((t) => [t.id, t]));
  const fields = type.pages.flatMap((p) => p.groups.flatMap((g) => g.fields)).filter((f) => f.type === "procedure");
  const active: { key: string; trigger: ElementTrigger; ctx: ElementTriggerCtx; code: (t: ElementTriggerCtx) => string }[] = [];
  for (const field of fields) {
    const procedureId = element[field.key];
    if (typeof procedureId !== "string" || !procedureId) continue;
    const trigger = byId.get(field.trigger ?? "");
    const code = trigger && triggerCode(trigger.member, build.env.gen, build.env.loader);
    if (!code) continue;
    const unit = build.compiled.has(procedureId) ? build.scope.procedures.get(procedureId) : undefined;
    if (!unit) {
      build.warnings.push(`${typeId}/${element.id}: ${field.label} uses procedure "${procedureId}", which is not generated`);
      continue;
    }
    const wanted = field.returns ? RETURN_FOR[field.returns] : undefined;
    if (field.returns === "logic" && unit.returnType !== "logic") {
      build.warnings.push(`${typeId}/${element.id}: ${field.label} needs procedure "${procedureId}" to return logic`);
      continue;
    }
    if (field.returns === "string_list" && unit.returnType !== "text") {
      build.warnings.push(`${typeId}/${element.id}: ${field.label} needs procedure "${procedureId}" to return text`);
      continue;
    }
    const imports = new ImportSet(build.env.gen);
    const ctx: ElementTriggerCtx = {
      call: (deps) => `${build.env.pkg}.procedures.${unit.className}.execute(${unit.deps.map((d) => deps[d] ?? qualifyDefaults(defaultValue(DEPENDENCIES[d].type === "world" ? undefined : (DEPENDENCIES[d].type as never), imports), build.env)).join(", ")})`,
      returns: wanted && unit.returnType === wanted ? wanted : undefined,
      extra: extras[field.key],
    };
    active.push({ key: field.key, trigger: trigger!, ctx, code });
  }
  // Triggers sharing one method (Q301): one writes the override (a trigger without a statement form if any), the others
  // run their statement inside it.
  const statementOf = (entry: (typeof active)[number]) => entry.trigger.statement && triggerCode(entry.trigger.statement, build.env.gen, build.env.loader);
  for (const entry of active) {
    const group = entry.trigger.shares;
    if (!group) continue;
    const sharing = active.filter((e) => e.trigger.shares === group);
    const host = sharing.find((e) => !statementOf(e)) ?? sharing[0];
    const statement = statementOf(entry);
    if (entry === host || !statement) continue;
    host.ctx.extra = [host.ctx.extra, entry.ctx.extra, statement(entry.ctx)].filter(Boolean).join("\n");
    handled.add(entry.key);
  }
  for (const entry of active) {
    if (handled.has(entry.key)) continue;
    members.push(entry.code(entry.ctx));
    handled.add(entry.key);
  }
  return { members, handled };
}
