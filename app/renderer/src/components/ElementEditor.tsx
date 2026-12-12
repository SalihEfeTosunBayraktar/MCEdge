import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { displayNameField, elementIdLookup, newElement, typeFields, typeForProject, validateElement, visibility, type FieldDef, type GroupDef } from "../../../../src/elements/model.ts";
import { hidden } from "../experience.ts";
import { DELETED_ON_DISK, type Coverage, type Element, type EngineInfo, type ProjectSnapshot, type TaskSource } from "../../../shared/api.ts";
import { GuiLayoutPage } from "../gui/GuiLayoutPage.tsx";
import { ProcedurePage } from "../procedures/ProcedurePage.tsx";
import { PROGRAM_FIELD } from "../../../../src/procedures/project.ts";
import { merge3, same } from "../live/merge.ts";
import { api } from "../api.ts";
import { reason } from "../ipcError.ts";
import { spriteFor } from "../catalog.ts";
import { duplicateElement } from "../elementActions.ts";
import { useAutosave } from "../hooks/useAutosave.ts";
import { elementName, elementTexture, findElement, freeId, issuePrefix, toRegistryId, type ElementRef } from "../model.ts";
import { issueText, t } from "../strings.ts";
import { usePerformance } from "../preferences.ts";
import { typeGenerated, typeOf, typeUnavailable } from "../types.ts";
import { FieldList, RefDatalists, type FormContext } from "./ElementFields.tsx";
import { BubblePreview } from "./BubblePreview.tsx";
import { HologramPreview } from "./HologramPreview.tsx";
import { ToastPreview } from "./ToastPreview.tsx";
import { RadialPreview } from "./RadialPreview.tsx";
import { DeleteElementDialog } from "./DeleteElementDialog.tsx";
import { InspectorToggle, ViewShell, type DockSection } from "../dock/Dock.tsx";
import { Icon } from "./Icon.tsx";
import { PageIndex, scrollWithin } from "./PageTabs.tsx";
import { FormPreview } from "./FormPreview.tsx";
import { SeatPreview, VehicleSeatPreview } from "../models/Lazy3d.tsx";
import { blockScaleOf, type Scale3 } from "../models/blockScale.ts";
import { Sprite } from "./Sprite.tsx";
import { Texture } from "./Texture.tsx";
import { ActionBar, ActionButton, ContextMenu, Dialog, MenuList, Problems, Separator, TabList } from "./ui.tsx";
import { useRowSnapshot } from "./rowSnapshot.ts";

interface Props {
  snapshot: ProjectSnapshot;
  target: ElementRef;
  coverage?: Coverage;
  engineName: string;
  engine?: EngineInfo;
  onSaved: (snapshot: ProjectSnapshot) => void;
  onClose: () => void;
  onOpen: (ref: ElementRef) => void;
  /** The element was deleted on disk while open without unsaved edits; the editor should close. */
  onDeleted: (name: string) => void;
  /** Fields the AI agent works on right now (KUYRUK 144): their rows are highlighted. */
  agentFields?: string[];
  /** Right-click on a field > New task for the agent (KUYRUK 146). */
  onNewTask?: (source: TaskSource) => void;
  /** A field to show (a build error points at it, Q246): its page opens, the row scrolls into view and is highlighted for a moment. */
  reveal?: { field: string; n: number };
}

/** Last page at the top of the view per element type, so reopening an element of that type returns to it. */
const lastPage = new Map<string, string>();

/**
 * Form editor for every element type, built from its type.json: the pages are sections of one scroll with a page index
 * beside it (Q352). A section mounts when it scrolls near the view, or at once when the index, a build error or the
 * remembered page asks for it. Every change is validated live and saved to the element's JSON file shortly after.
 * Mount it with a key per element: the draft is taken from the snapshot once.
 */
export function ElementEditor({ snapshot, target, coverage, engineName, engine, onSaved, onClose, onOpen, onDeleted, agentFields, onNewTask, reveal }: Props) {
  const { previews } = usePerformance();
  const baseType = typeOf(target.typeId);
  // Fields of optional mod integrations show only while the project uses them (mod settings > Integrations).
  const type = baseType && typeForProject(baseType, snapshot.project.mod.integrations);
  const external = findElement(snapshot, target);
  /** What this editor last loaded or saved: the base of the three-way merge with outside changes. */
  const base = useRef(external);
  /** The element was deleted on disk while open with unsaved edits: the user chooses Restore or Discard. */
  const [deleted, setDeleted] = useState(false);
  /** The user chose to bring back an element deleted on disk: the next save may recreate its file. */
  const restoring = useRef(false);
  const [draft, setDraft, , replaceDraft] = useAutosave<Element | undefined>(external, async (next) => {
    if (!next) return;
    try {
      const saved = await api.saveElement(snapshot.dir, target.typeId, next, restoring.current, base.current);
      restoring.current = false;
      base.current = next;
      // The save merged an agent's write the watcher had not reported yet: the merged element comes back as an outside
      // change of `next` (taken into the draft by the effect below); the chip says what happened now.
      if (saved.merged) setLive({ taken: saved.merged.taken, conflicts: saved.merged.conflicts, at: Date.now() });
      onSaved(saved);
    } catch (e) {
      // Only a file that is really gone asks Restore or Discard; the edits stay in the draft either way. Any other
      // failure (an unreadable file, a locked folder) goes on to the status bar with its reason and Retry (Q334).
      if (reason(e) !== DELETED_ON_DISK) throw e;
      setDeleted(true);
    }
  });
  /** The page the editor opens at: the last one shown for the type (when it still exists), else the first. */
  const [firstPage] = useState(() => {
    const last = lastPage.get(target.typeId);
    return type?.pages.some((p) => p.id === last) ? last! : type?.pages[0]?.id ?? "";
  });
  /** The pages mounted for sure: the opening one, and every page the index or a build error jumped to. */
  const [forced, setForced] = useState<ReadonlySet<string>>(() => new Set([firstPage]));
  const forcePage = useCallback((id: string) => flushSync(() => setForced((prev) => (prev.has(id) ? prev : new Set(prev).add(id)))), []);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<{ taken: string[]; conflicts: string[]; at: number }>();
  /** Right-click menu on a field row: a task for the agent about that field. */
  const [fieldMenu, setFieldMenu] = useState<{ x: number; y: number; field: string }>();
  /** Bumped when an outside change replaced the block program, so the Blockly canvas reloads it. */
  const [programRev, setProgramRev] = useState(0);

  useEffect(() => {
    if (!reveal || !type) return;
    const key = reveal.field.split(/[.[]/)[0];
    const page = type.pages.find((p) => p.groups.some((g) => g.fields.some((f) => f.key === key)));
    // Its page mounts (and a fold that holds the field opens); then the row is found. Sections above may still mount and
    // move it, so the row is scrolled to again until it stays put.
    if (page) setForced((prev) => (prev.has(page.id) ? prev : new Set(prev).add(page.id)));
    const selector = `.form .frow[data-field="${CSS.escape(key)}"], .form .frow[data-field^="${CSS.escape(key)}["], .form .frow[data-field^="${CSS.escape(key)}."]`;
    let frame = 0, steady = 0, last = NaN, row: HTMLElement | null = null;
    let tries = 0;
    const settle = () => {
      const found = document.querySelector<HTMLElement>(selector);
      if (found) {
        if (!row) {
          row = found;
          row.classList.add("revealed");
          setTimeout(() => row?.classList.remove("revealed"), 3000);
        }
        if (scrollRef.current) scrollWithin(scrollRef.current, row, "center");
        const top = row.getBoundingClientRect().top;
        steady = top === last ? steady + 1 : 0;
        last = top;
      }
      if (steady < 3 && ++tries < 40) frame = requestAnimationFrame(settle);
    };
    frame = requestAnimationFrame(settle);
    return () => cancelAnimationFrame(frame);
    // Runs when a new request arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal?.n]);

  // Field changes go through refs so FieldList callbacks stay stable while typing.
  const draftRef = useRef(draft);
  draftRef.current = draft;

  // Live co-editing: the element changed on disk (an AI agent over MCP). Merge it into the draft field by field;
  // a field both sides changed keeps the user's value, which is then saved over the agent's.
  useEffect(() => {
    if (!external || !draftRef.current || same(external, base.current)) return;
    const result = merge3(base.current, draftRef.current, external);
    base.current = external;
    if (!result.taken.length && !result.conflicts.length) return;
    if (same(result.value, external)) replaceDraft(result.value);
    else setDraft(result.value);
    if (result.taken.some((p) => p === "." || p.split(".")[0] === PROGRAM_FIELD || (type ? typeFields(type) : []).some((f) => f.type === "blockly" && p.split(".")[0] === f.key))) {
      setProgramRev((n) => n + 1);
    }
    setLive({ taken: result.taken, conflicts: result.conflicts, at: Date.now() });
    // Runs when the snapshot brings a new version of this element.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [external]);
  // The element was deleted on disk (by an agent, git, another program). Nothing is written back silently: a waiting
  // save is dropped; with unsaved edits the user chooses, otherwise the editor closes and says why.
  const deletingSelf = useRef(false);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    if (external || !base.current || !draftRef.current || deletingSelf.current) return;
    const unsaved = !same(draftRef.current, base.current);
    replaceDraft(draftRef.current);
    if (unsaved) setDeleted(true);
    else onDeleted(elementName(target.typeId, draftRef.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [external]);
  useEffect(() => {
    if (!live) return;
    const timer = setTimeout(() => setLive(undefined), 8000);
    return () => clearTimeout(timer);
  }, [live]);
  const setDraftRef = useRef(setDraft);
  setDraftRef.current = setDraft;
  const setField = useCallback((key: string, value: unknown) => {
    const next = { ...draftRef.current!, [key]: value };
    draftRef.current = next;
    setDraftRef.current(next);
  }, []);

  const textures = snapshot.textures;
  const issues = useMemo(() => {
    if (!type || !draft) return [];
    // Problems the project ignores (problems.json, KUYRUK 196) are not shown on the fields either.
    const ignored = new Set(snapshot.ignoredIssues.map((i) => `${i.code} ${i.path}`));
    return validateElement(type, draft, { elementIds: elementIdLookup(snapshot.project.elements), fileExists: (p) => textures.includes(p) })
      .filter((i) => !ignored.has(`${i.code} ${target.typeId}/${target.id}.${i.path}`));
  }, [type, draft, snapshot.project.elements, snapshot.ignoredIssues, textures, target.typeId, target.id]);
  // Keyed by content: unchanged issues keep the map (and the memoized field rows) stable while typing.
  const issueKey = JSON.stringify(issues);
  const issueMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const issue of JSON.parse(issueKey) as typeof issues) map.set(issue.path, [...(map.get(issue.path) ?? []), issueText(issue)]);
    return map;
  }, [issueKey]);
  // The element only travels with the context for block programs, which need it for their checks.
  const hasProgram = !!type && typeFields(type).some((f) => f.type === "blockly");
  const programElement = hasProgram ? draft : undefined;
  const itemDisplay = target.typeId === "block" && typeof draft?.itemDisplay === "string" ? draft.itemDisplay : undefined;
  // Keyed by content, like the issues: the memoized field rows only re-render when the mapping changes.
  const modelTexturesKey = target.typeId === "block" ? JSON.stringify(draft?.customModelTextures ?? {}) : "{}";
  const modelTextures = useMemo(() => JSON.parse(modelTexturesKey) as Record<string, string>, [modelTexturesKey]);
  // Keyed by content like the mapping: the block's scale, which the model field's preview draws with (Q297).
  const blockScaleKey = target.typeId === "block" && draft ? blockScaleOf(draft).join(",") : "";
  const blockScale = useMemo(() => (blockScaleKey ? (blockScaleKey.split(",").map(Number) as Scale3) : undefined), [blockScaleKey]);
  /** An empty procedure with a free id from `base`, saved right away so the field can name it. */
  const createProcedure = async (base: string) => {
    const procedureType = typeOf("procedure")!;
    const id = freeId(snapshot, "procedure", toRegistryId(base));
    const element = newElement(procedureType, id);
    const nameField = displayNameField(procedureType);
    if (nameField) element[nameField.key] = id;
    onSaved(await api.saveElement(snapshot.dir, "procedure", element));
    return id;
  };
  // Rows get a snapshot that stays the same object across a save's reply unless something they read changed (Q335, F19).
  const rowSnapshot = useRowSnapshot(snapshot, target);
  // App hands a new onOpen closure on every render; the form context must not follow it.
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  const openElement = useCallback((typeId: string, id: string) => onOpenRef.current({ typeId, id }), []);
  const ctx: FormContext = useMemo(
    () => ({ snapshot: rowSnapshot, typeId: target.typeId, coverage, engineName, issues: issueMap, element: programElement, engine, itemDisplay, modelTextures, blockScale,
      openElement, createProcedure, elementId: target.id }),
    // createProcedure reads the snapshot it is given; it changes with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rowSnapshot, target.typeId, target.id, coverage, engineName, issueMap, programElement, engine, itemDisplay, modelTextures, blockScale, openElement],
  );

  if (!draft) return null;
  if (!type) return <p className="empty-note">{t("editor.unknownType", { type: target.typeId })}</p>;
  const fields = typeFields(type);
  const texture = elementTexture(snapshot, target.typeId, draft);
  const notGenerated = typeGenerated(coverage, type.id) === "no";
  const notInVersion = notGenerated && typeUnavailable(engine?.unavailable, type.id);
  const notGeneratedBadge = notGenerated && (
    <span className="genbadge" title={t(notInVersion ? "editor.typeNotInVersion" : "editor.typeNotGenerated", { engine: engineName, type: type.name, version: engine?.minecraft ?? "" })}>
      {t(notInVersion ? "editor.notInVersion" : "editor.notGenerated")}
    </span>
  );
  const issuesOnPage = (fieldsOfPage: FieldDef[]) =>
    issues.filter((i) => fieldsOfPage.some((f) => i.path === f.key || i.path.startsWith(`${f.key}[`) || i.path.startsWith(`${f.key}.`))).length;
  // Simple mode hides advanced pages (Q244); one with a problem stays, so the problem can be fixed.
  const pages = type.pages.filter((p, i) => i === 0 || !hidden("pages", p.id) || issuesOnPage(p.groups.flatMap((g) => g.fields)) > 0);
  const hasNameField = !!displayNameField(type);

  const duplicate = async () => {
    const [next, copy] = await duplicateElement(snapshot, target);
    onSaved(next);
    onOpen(copy);
  };
  const remove = () => {
    deletingSelf.current = true;
    setDeleting(true);
  };
  const deleteDialog = deleting && (
    <DeleteElementDialog snapshot={snapshot} target={target} engineId={engine?.id} onDone={(next) => {
      deletingSelf.current = !!next;
      setDeleting(false);
      if (next) (onSaved(next), onClose());
    }} />
  );
  const rememberPage = (id: string) => void lastPage.set(type.id, id);

  const deletedDialog = deleted && (
    <Dialog title={t("editor.deletedTitle")} okLabel={t("editor.restore")} cancelLabel={t("editor.discardDeleted")} canOk explicit
      onOk={() => ((restoring.current = true), setDeleted(false), setDraft({ ...draft }))} onCancel={onClose}>
      <p className="hint">{t("editor.deletedOnDisk", { name: elementName(type.id, draft) })}</p>
    </Dialog>
  );
  const identityParts = (description: boolean) => (
    <>
      <span className="slot small">
        {texture ? <Texture dir={snapshot.dir} path={texture} size={24} /> : <Sprite name={spriteFor(type.id)} size={24} />}
      </span>
      <span className="edname" title={description ? undefined : type.description}>{elementName(type.id, draft)}</span>
      <span className="ttype">{type.name}</span>
      {notGeneratedBadge}
      {live && <LiveChip live={live} />}
      {description && <span className="fmeta" title={type.description}>{type.description}</span>}
      <AgentFieldMarks fields={agentFields} />
    </>
  );
  // The GUI editor's actions sit in the context bar, which already names the element: only its badges are left to show.
  const identityBadges = (
    <>
      {notGeneratedBadge}
      {live && <LiveChip live={live} />}
      <AgentFieldMarks fields={agentFields} />
    </>
  );
  const head = (
    <div className="findbar edhead">
      {deletedDialog}{deleteDialog}
      {identityParts(true)}
    </div>
  );
  // Duplicate and Delete of the whole element sit in one Element menu in every editor (KUYRUK 125): the GUI and
  // procedure editors have their own red Remove beside it, so the two cannot be mixed up.
  const elementActions = (
    <>
      <ElementMenu onDuplicate={duplicate} onDelete={remove} />
    </>
  );
  // Procedures get a page of their own: the block canvas with its settings beside it.
  if (type.id === "procedure") {
    const settings = type.pages.flatMap((p) => p.groups).filter((g) => !g.fields.some((f) => f.type === "blockly")).flatMap((g) => g.fields);
    return (
      <section className="view">
        {head}
        <RefDatalists snapshot={snapshot} />
        <ProcedurePage key={programRev} snapshot={snapshot} draft={draft} engine={engine} ctx={ctx} settings={settings} all={fields} onChange={setField}
          elementActions={elementActions} />
      </section>
    );
  }
  // GUIs and overlays: the layout canvas with the widget properties and the other settings beside it.
  const layout = fields.find((f) => f.type === "gui_layout");
  if (layout) {
    return (
      <section className="view">
        {/* The identity of the element sits in the editor's own top bar (Q278), not in a header row of its own. */}
        {deletedDialog}{deleteDialog}
        <RefDatalists snapshot={snapshot} />
        <GuiLayoutPage snapshot={snapshot} typeId={type.id} draft={draft} ctx={ctx} layout={layout} groups={type.pages.flatMap((p) => p.groups)}
          all={fields} onChange={setField} elementActions={elementActions} identity={identityBadges} outside={live} />
      </section>
    );
  }

  // The generic form page (Q279, Q352): one 40 px bar (identity, Element menu, inspector toggle), the form as one scroll with the
  // pages as sections and the page index beside it, and the inspector with the live preview and the problems of the element.
  const generic = type.id !== "bubble" && type.id !== "hologram" && type.id !== "toast" && type.id !== "radial_menu";
  const sections: DockSection[] = [
    ...(previews && generic ? [{ id: "editor.preview", icon: "image" as const, title: t("dock.preview"), body: <FormPreview snapshot={snapshot} type={type} draft={draft} name={elementName(type.id, draft)} /> }] : []),
    { id: "editor.problems", icon: "warn" as const, title: t("dock.problems"), badge: issues.length ? String(issues.length) : undefined, defaultOpen: issues.length > 0,
      body: issues.length ? <ul className="gi-list probs">{issues.map((i, k) => <li key={k}><Icon name="warn" size={12} /><span title={i.path}>{issueText(i)}</span></li>)}</ul> : <p className="hint">{t("dock.noProblemsHere")}</p> },
  ];
  const formArea = (
    <div className="formscroll" ref={scrollRef} onContextMenu={onNewTask && ((e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>(".frow[data-field]");
      // Text fields keep their own menu (copy, paste); the label and the row around them offer the task.
      if (!row || (e.target as HTMLElement).closest("input, textarea, select")) return;
      e.preventDefault();
      setFieldMenu({ x: e.clientX, y: e.clientY, field: row.dataset.field!.replace(/[.[].*$/, "") });
    })}>
      {fieldMenu && onNewTask && (
        <ContextMenu x={fieldMenu.x} y={fieldMenu.y} onClose={() => setFieldMenu(undefined)}
          items={[{ label: t("newTask.menu"), onClick: () => onNewTask({ kind: "field", target: `${target.typeId}/${target.id}`, field: fieldMenu.field }) }]} />
      )}
      <RefDatalists snapshot={snapshot} />
      <div className={`formcols${generic ? "" : " beside"}`}>
        {pages.length > 1 && (
          <PageIndex label={t("editor.pages")} initial={firstPage} scroller={scrollRef} onJump={forcePage} onActive={rememberPage}
            pages={pages.map((p) => ({ id: p.id, title: p.title, count: issuesOnPage(p.groups.flatMap((g) => g.fields)) }))} />
        )}
        <div className="form wide-labels" key={programRev}>
          {notGenerated && <p className="notice">{t(notInVersion ? "editor.typeNotInVersion" : "editor.typeNotGenerated", { engine: engineName, type: type.name, version: engine?.minecraft ?? "" })}</p>}
          {pages.map((p) => (
            <PageSection key={p.id} id={p.id} title={p.title} multiple={pages.length > 1} forced={forced.has(p.id)} scroller={scrollRef}
              size={p.groups.reduce((n, g) => n + 44 + g.fields.length * 38, 40)}>
              {/* Seats and multi-block cells sit on the block's model (Q225, Q226): beside the page's fields. */}
              <div className={(type.id === "block" && p.id === "extra") || (type.id === "living_entity" && p.id === "behaviour" && draft.ridable === true) ? "pgbeside" : undefined}>
                <div className="pgmain">
                  {p.id === type.pages[0].id && (
                    <section className="fgp">
                      <h3 className="fgh">{t("group.element")}</h3>
                      <div className="frow efrow">
                        <label>{t("field.id")}</label>
                        <div className="fval"><code>{snapshot.project.mod.id}:{draft.id}</code></div>
                      </div>
                      {!hasNameField && (
                        <div className="frow efrow">
                          <label>{t("field.title")}</label>
                          <div className="fctl">
                            <input value={draft.title ?? ""} placeholder={draft.id} onChange={(e) => setField("title", e.target.value)} />
                            <p className="fhelp">{t("field.titleHelp")}</p>
                          </div>
                        </div>
                      )}
                    </section>
                  )}
                  {sectioned(p.groups).map((part) => {
                    const rows = part.groups.map((group) => (
                      <GroupView key={group.title} title={group.title} collapsed={group.collapsed} fields={group.fields} all={fields} draft={draft} ctx={ctx} onChange={setField} reveal={reveal} />
                    ));
                    // Groups of one section sit under one heading (a block's Block features); they stay folded blocks of their own.
                    return part.section ? <div key={`section:${part.section}`} className="fgsec"><h3 className="fgh">{part.section}</h3>{rows}</div> : rows;
                  })}
                </div>
                {type.id === "block" && p.id === "extra" && <SeatPreview snapshot={snapshot} draft={draft} onChange={setField} cellsOnly={draft.seatable !== true} />}
                {type.id === "living_entity" && p.id === "behaviour" && draft.ridable === true && <VehicleSeatPreview snapshot={snapshot} draft={draft} />}
              </div>
            </PageSection>
          ))}
          <Problems issues={issues.map((i) => ({ path: `${issuePrefix(target)}.${i.path}`, message: issueText(i) }))} />
        </div>
        {/* Bubbles are designed on a canvas like a small overlay (Q216), holograms show their lines (Q288), toasts their corner of the screen (Q289) and radial menus show their wheel (Q227). Those stay beside the form; the other types show their
            textures in the inspector. */}
        {type.id === "bubble" ? <BubblePreview snapshot={snapshot} draft={draft} onChange={setField} />
          : type.id === "hologram" ? <HologramPreview snapshot={snapshot} draft={draft} />
          : type.id === "toast" ? <ToastPreview snapshot={snapshot} draft={draft} />
          : type.id === "radial_menu" ? (previews ? <RadialPreview snapshot={snapshot} draft={draft} /> : null)
          : null}
      </div>
    </div>
  );
  return (
    <section className="view">
      <div className="findbar edhead dk-bar actions">
        {deletedDialog}{deleteDialog}
        <span className="slot small">
          {texture ? <Texture dir={snapshot.dir} path={texture} size={24} /> : <Sprite name={spriteFor(type.id)} size={24} />}
        </span>
        <span className="edname">{elementName(type.id, draft)}</span>
        <span className="ttype" title={type.description}>{type.name}</span>
        {notGeneratedBadge}
        {live && <LiveChip live={live} />}
        <AgentFieldMarks fields={agentFields} />
        <Separator />
        {/* The same Element menu as the GUI and procedure editors (KUYRUK 125). */}
        <ElementMenu onDuplicate={duplicate} onDelete={remove} />
        <span className="dk-grow" />
        {generic && <InspectorToggle />}
      </div>
      {generic ? <ViewShell sections={sections} inspectorLabel={t("dock.inspector")}>{formArea}</ViewShell> : formArea}
    </section>
  );
}

/** Duplicate and Delete of the open element, behind one button. */
function ElementMenu({ onDuplicate, onDelete }: { onDuplicate: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="menuwrap elementmenu">
      <ActionButton icon="more" popup label={t("editor.elementMenu")} title={t("editor.elementMenuTip")} pressed={open} onClick={() => setOpen(!open)} />
      {open && (
        <MenuList onClose={() => setOpen(false)} items={[
          { label: t("action.duplicate"), onClick: onDuplicate },
          { label: "", separator: true },
          { label: t("action.delete"), danger: true, onClick: onDelete },
        ]} />
      )}
    </div>
  );
}

/** The groups of a page in order, neighbours with the same `section` together. */
function sectioned(groups: GroupDef[]): { section?: string; groups: GroupDef[] }[] {
  const parts: { section?: string; groups: GroupDef[] }[] = [];
  for (const group of groups) {
    const last = parts[parts.length - 1];
    if (group.section && last?.section === group.section) last.groups.push(group);
    else parts.push({ section: group.section, groups: [group] });
  }
  return parts;
}

/**
 * One page of the editor as a section of the scroll. Until it comes near the view (or is asked for) it is an empty block of
 * the estimated height, so a type of 11 pages mounts one or two of them, not all (Q352).
 */
function PageSection({ id, title, multiple, forced, scroller, size, children }: {
  id: string;
  title: string;
  /** More than one page: the section has a heading of its own. */
  multiple: boolean;
  forced: boolean;
  scroller: React.RefObject<HTMLElement | null>;
  /** Estimated height in px while the page is not mounted. */
  size: number;
  children: React.ReactNode;
}) {
  const [near, setNear] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const mounted = near || forced;
  useEffect(() => {
    if (mounted || !ref.current) return;
    const observer = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setNear(true); }, { root: scroller.current, rootMargin: "600px 0px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [mounted, scroller]);
  return (
    <section ref={ref} className="pgsec" data-page={id} data-mounted={mounted} aria-label={multiple ? undefined : title} aria-labelledby={multiple ? `pg-${id}` : undefined}
      style={mounted ? undefined : { minHeight: size }}>
      {multiple && <h2 className="pghead" id={`pg-${id}`}>{title}</h2>}
      {mounted && children}
    </section>
  );
}

/** A group whose fields are all hidden by showIf is left out entirely. A collapsed group is an advanced fold. */
function GroupView({ title, collapsed, fields, all, draft, ctx, onChange, reveal }: {
  title: string;
  collapsed?: boolean;
  fields: FieldDef[];
  all: FieldDef[];
  draft: Element;
  ctx: FormContext;
  onChange: (key: string, value: unknown) => void;
  reveal?: { field: string; n: number };
}) {
  // showIf may read fields of other groups, so the scope is the whole element.
  const scope = { fields: all, values: draft };
  const visible = visibility(scope);
  const shown = fields.filter((f) => visible(f.key)).length;
  if (!shown) return null;
  const list = <FieldList fields={fields} scope={scope} ctx={ctx} prefix="" coveragePrefix="" onChange={onChange} />;
  if (collapsed) {
    const key = reveal?.field.split(/[.[]/)[0];
    return <Fold title={title} count={shown} openOn={key && fields.some((f) => f.key === key) ? reveal!.n : undefined}>{list}</Fold>;
  }
  return (
    <section className="fgp">
      <h3 className="fgh" lang="en">{title}</h3>
      {list}
    </section>
  );
}

/** Advanced fields of a group, folded away until asked for. A build error that points into it opens it (`openOn`). */
function Fold({ title, count, openOn, children }: { title: string; count: number; openOn?: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (openOn !== undefined) setOpen(true);
  }, [openOn]);
  return (
    <div className={`fgp fold ${open ? "open" : "closed"}`}>
      <button type="button" className="fgtoggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="chev" size={10} />
        <span lang="en">{title}</span>
        <span className="fcount">{count}</span>
      </button>
      {open && children}
    </div>
  );
}

/** Shown for a while after an outside change (an AI agent) was merged into the open element. */
function LiveChip({ live }: { live: { taken: string[]; conflicts: string[] } }) {
  const fields = live.taken.map((p) => (p === "." ? t("live.everything") : p)).join(", ");
  return (
    <span className={`livechip ${live.conflicts.length ? "conflict" : ""}`}
      title={live.conflicts.length ? t("live.keptYours", { fields: live.conflicts.join(", ") }) : t("live.updatedFields", { fields })}>
      <i className="liveled" />{t(live.conflicts.length ? "live.mergedConflict" : "live.updated")}
    </span>
  );
}

/**
 * Highlights the rows of the fields the AI agent works on (rows carry data-field) without re-rendering the form,
 * and names them in the header.
 */
function AgentFieldMarks({ fields }: { fields?: string[] }) {
  if (!fields?.length) return null;
  const rows = fields.map((f) => `.form .frow[data-field="${CSS.escape(f)}"]`).join(", ");
  return (
    <>
      <style>{`${rows} { box-shadow: inset 3px 0 0 #5fb8f0; background: rgba(95, 184, 240, .10); } ${fields.map((f) => `.form .frow[data-field="${CSS.escape(f)}"] > label::after`).join(", ")} { content: "${t("timeline.agentFieldMark").replaceAll('"', "")}"; margin-left: 6px; padding: 0 4px; font-size: 9.5px; letter-spacing: .05em; text-transform: uppercase; color: #fff; background: #3a86c4; }`}</style>
      <span className="agentchip" title={t("timeline.agentFieldsHint", { fields: fields.join(", ") })}><i className="liveled" />{t("timeline.agentFields", { fields: fields.join(", ") })}</span>
    </>
  );
}
