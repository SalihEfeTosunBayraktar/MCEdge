import { useEffect, useRef, useState } from "react";
import type { ProjectSnapshot, ResourceKind } from "../../../shared/api.ts";
import { AnimationsPane } from "./AnimationsPane.tsx";
import { FilesPane } from "./FilesPane.tsx";
import { SoundsPane } from "./SoundsPane.tsx";
import { texturesInUse } from "../../../../src/ir/textureUse.ts";
import { api } from "../api.ts";
import { allElements, elementName } from "../model.ts";
import { t } from "../strings.ts";
import { typeOf } from "../types.ts";
import { newDraftPaths } from "../textures/drafts.ts";
import { ImportAnimatedDialog } from "../textures/ImportAnimatedDialog.tsx";
import { LazyTexture, Texture } from "./Texture.tsx";
import { ActionButton, ContextLead, FindBar, FindSelect, FormRow, MenuList, TabList } from "./ui.tsx";
import { DrawerToggle, TabsRow, ViewShell, useDrawer, type DockSection } from "../dock/Dock.tsx";
import { byFolderPath, folderName } from "../../../../src/ir/folders.ts";
import { useColumns, useVirtualRows } from "../hooks/useVirtualRows.ts";
import { useRevealQuery } from "../hooks/reveal.ts";
import { OWN, useFolderDrop, useResourceFolders, useSelection } from "./ResourceFolders.tsx";

/** Always offered in the texture import menu: entity (Q408), particle (Q501) and GUI (Q536) textures come before anything uses them. */
const DEFAULT_FOLDERS = ["block", "item", "entity", "particle", "armor", "effect", "gui", "painting", "screens"];
/** textures/bubbles/<id>.png are the icons of the status bubbles above a player's head (procedure blocks, Bubbles category). */
const BUBBLES = "bubbles";

interface Props {
  snapshot: ProjectSnapshot;
  onChanged: (snapshot: ProjectSnapshot) => void;
  /** Shows the mod elements that use a texture. */
  onSearchUsages: (path: string) => void;
  /** Resources > Create texture. */
  onCreate: () => void;
  /** Opens a texture in the texture editor. */
  onEdit: (path: string) => void;
  tab: ResourceTab;
  onTab: (tab: ResourceTab) => void;
  /** Resources > Import sounds / model / structure. */
  onImport: (kind: ResourceKind, entity?: boolean) => void;
}

export type ResourceTab = "textures" | "sounds" | "models" | "animations" | "structures" | "fonts";
const TABS: ResourceTab[] = ["textures", "sounds", "models", "animations", "structures", "fonts"];
const KIND: Record<"models" | "structures" | "fonts", ResourceKind> = { models: "model", structures: "structure", fonts: "font" };

/** Project resources by kind: textures (grid, editor), sounds, models and structure templates (lists). */
export function ResourcesView(props: Props) {
  const { snapshot, tab, onTab } = props;
  const count = (k: ResourceTab) => (k === "textures" ? snapshot.textures : k === "sounds" ? snapshot.soundEvents
    : k === "animations" ? snapshot.animations.flatMap((s) => s.animations) : snapshot[k]).length;
  // The kind tabs sit under the pane's find bar and toolbar, so those stay where every section has them (KUYRUK 120).
  const tabs = (
    <TabList className="langtabs pagetabs" label={t("section.resources")}>
      {TABS.map((k) => (
        <button key={k} role="tab" aria-selected={k === tab} className={`ltab ${k === tab ? "on" : ""}`} onClick={() => onTab(k)}>
          {t(`resources.tab.${k}`)}<span className="lpct">{count(k)}</span>
        </button>
      ))}
    </TabList>
  );
  return (
    <section className="view">
      {tab === "textures" ? <TexturesPane {...props} tabs={tabs} />
        : tab === "sounds" ? <SoundsPane snapshot={snapshot} onChanged={props.onChanged} onImport={props.onImport} tabs={tabs} />
        : tab === "animations" ? <AnimationsPane snapshot={snapshot} onChanged={props.onChanged} onImport={props.onImport} tabs={tabs} />
        : <FilesPane key={tab} snapshot={snapshot} kind={KIND[tab]} onChanged={props.onChanged} onImport={props.onImport} tabs={tabs} />}
    </section>
  );
}

/** Texture groups ("Textures for blocks/items/..."), a selection and an aligned details panel. */
function TexturesPane({ snapshot, onChanged, onSearchUsages, onCreate, onEdit, tabs }: Omit<Props, "tab" | "onTab" | "onImport"> & { tabs: React.ReactNode }) {
  const [query, setQuery] = useState("");
  const [folderFilter, setFolderFilter] = useState("all");
  // An open texture editor's "Show in Resources" (Q358) searches for its path.
  useRevealQuery("textures", (path) => (setFolderFilter("all"), setQuery(path)));
  const [importing, setImporting] = useState(false);
  const [importingAnimated, setImportingAnimated] = useState(false);
  const usage = usageByTexture(snapshot);
  const res = useResourceFolders({ kind: "textures", snapshot, onChanged, keys: snapshot.textures, isUsed: (p) => usage.has(p), removeItem: (p) => api.deleteTexture(snapshot.dir, p) });
  // The user's own folders (texture-folders.json) come first; textures in none of them stay in their disk folder's group.
  const { own, ownFolder } = res;
  const groups = new Map<string, string[]>([
    ...[...own.folders].sort(byFolderPath).map((f) => [`${OWN}${f}`, snapshot.textures.filter((p) => ownFolder(p) === f)] as [string, string[]]),
    ...groupByFolder(snapshot.textures.filter((p) => !ownFolder(p))),
  ]);
  // The bubble icon folder is always in sight, empty or not, so the icons can be found and added.
  if (!groups.has(BUBBLES)) groups.set(BUBBLES, []);
  const folders = [...new Set([...DEFAULT_FOLDERS, ...groupByFolder(snapshot.textures).keys()].filter((f) => f && f !== BUBBLES))];
  const activeFilter = groups.has(folderFilter) ? folderFilter : "all";
  const q = query.trim().toLowerCase();
  // Folders start collapsed and a subfolder shows only inside an open parent (Q364); a search or the folder filter opens them all, so no match hides.
  const searching = !!q || activeFilter !== "all";
  const isFolded = (folder: string) => !searching && !res.isOpen(folder);
  const parentFolded = (folder: string) => {
    const parts = mineOf(folder)?.split("/") ?? [];
    return !searching && parts.slice(0, -1).some((_, i) => !res.isOpen(`${OWN}${parts.slice(0, i + 1).join("/")}`));
  };
  const visible = [...groups]
    .filter(([folder]) => activeFilter === "all" || folder === activeFilter)
    .filter(([folder]) => !parentFolded(folder))
    .map(([folder, paths]) => [folder, paths.filter((p) => !q || p.toLowerCase().includes(q))] as const)
    // An empty folder of the user's stays in sight while nothing is searched, so textures can be dropped into it.
    .filter(([folder, paths]) => paths.length > 0 || ((folder.startsWith(OWN) || folder === BUBBLES) && !q));
  // A selection the folder filter or the search hides is dropped (KUYRUK 142, as 112).
  const order = visible.filter(([folder]) => !isFolded(folder)).flatMap(([, paths]) => paths);
  const sel = useSelection(order, { selector: ".texcell[data-path]", attr: "data-path" });
  const { current, chosen } = sel;
  const drawer = useDrawer();
  const drop = useFolderDrop("textures", res.moveInto);
  // A long list draws only the rows in view (Q285): each group is a heading line and lines of `columns` textures.
  const listRef = useRef<HTMLDivElement>(null);
  const columns = useColumns(listRef, 84, 6, true);
  const lines = visible.flatMap(([folder, paths]) => {
    const rows = isFolded(folder) ? 0 : Math.ceil(paths.length / columns);
    return [{ folder, paths, row: -1, last: rows === 0 }, ...Array.from({ length: rows }, (_, row) => ({ folder, paths, row, last: row === rows - 1 }))];
  });
  const virtual = useVirtualRows({ count: lines.length, list: listRef, estimate: 96 });
  const drawn = virtual.enabled ? virtual.items.map((item) => item.index) : [];
  // The texture the selection moved to (the details panel shows it) is scrolled to when its line is not drawn.
  useEffect(() => {
    if (!virtual.enabled || !current) return;
    const at = lines.findIndex((line) => line.row >= 0 && line.paths.slice(line.row * columns, (line.row + 1) * columns).includes(current));
    if (at >= 0) virtual.scrollTo(at);
  }, [current]); // eslint-disable-line react-hooks/exhaustive-deps
  const drafts = newDraftPaths(snapshot.dir).filter((p) => !snapshot.textures.includes(p));
  const [exported, setExported] = useState<string>();
  const users = current ? usage.get(current) ?? [] : [];
  const inUse = chosen.some((p) => usage.has(p));

  const importInto = async (folder: string) => onChanged(await api.importTextures(snapshot.dir, folder));
  const remove = async () => {
    if (!chosen.length) return;
    for (const path of chosen) onChanged(await api.deleteTexture(snapshot.dir, path));
    sel.clear();
  };

  /** The selection, in the inspector (Q284). */
  const hint = (text: string) => <p className="hint">{text}</p>;
  const sections: DockSection[] = [
    { id: "res.texture", icon: "image", title: t("group.texture"), body: chosen.length > 1 ? (
      <>
        <p className="hint">{t("resources.selectedCount", { count: chosen.length, items: t("resources.item.textures") })}</p>
        <ul className="plain">{chosen.map((p) => <li key={p}>{fileName(p)}</li>)}</ul>
      </>
    ) : current ? (
      <div className="form">
        <FormRow label={t("resources.preview")}>
          <span className="slot big"><Texture dir={snapshot.dir} path={current} size={64} /></span>
        </FormRow>
        <FormRow label={t("resources.file")}><div className="fval"><code>{fileName(current)}</code></div></FormRow>
        <FormRow label={t("resources.path")}><input value={current} readOnly /></FormRow>
        <button type="button" className="abtn" onClick={async () => setExported(await api.exportTexture(snapshot.dir, current))}>{t("resources.export")}</button>
        {exported && <p className="hint">{t("resources.exported", { file: exported })}</p>}
      </div>
    ) : hint(t("resources.selectHint")) },
    { id: "res.usedBy", icon: "usages", title: t("group.usedBy"), badge: current && users.length ? String(users.length) : undefined, body: current && chosen.length === 1 ? (
      users.length ? <ul className="plain">{users.map((name, i) => <li key={i}>{name}</li>)}</ul> : hint(t("resources.unused"))
    ) : hint(t("resources.selectHint")), defaultOpen: false },
  ];

  const groupClass = (folder: string) => `tgroup ${mineOf(folder) !== undefined ? "own" : ""} ${drop.over === folder ? "dropping" : ""}`;
  const groupProps = (folder: string) => {
    const mine = mineOf(folder);
    return { style: mine ? { marginLeft: (mine.split("/").length - 1) * 16 } : undefined, ...drop.bind(folder, mine ?? "") };
  };
  /** The heading of a group with its hints; a group with no texture says so (the windowed list draws it as one line). */
  const groupHead = (folder: string, paths: string[]) => {
    const mine = mineOf(folder);
    return (
      <>
        {res.heading({ path: mine, label: mine ? folderName(mine) : groupTitle(folder), locked: mine === undefined, chosen, onFocus: sel.clear,
          fold: { open: !isFolded(folder), count: paths.length, onToggle: (open) => res.setOpen([folder], open) } })}
        {folder === BUBBLES && !isFolded(folder) && <p className="hint nomargin">{t("resources.bubblesHint")}</p>}
        {virtual.enabled && paths.length === 0 && folder !== BUBBLES && !isFolded(folder) && <p className="hint nomargin">{t("resources.folderEmpty")}</p>}
      </>
    );
  };
  /** One texture; `place` is its position in its group while only some of the group is drawn. */
  const textureCell = (path: string, place?: number, size?: number) => (
    <button key={path} role="option" aria-selected={chosen.includes(path)} aria-posinset={place} aria-setsize={size} draggable data-path={path}
      onDragStart={(e) => drop.dragStart(e, path, sel)}
      className={`texcell ${chosen.includes(path) ? "sel" : ""}`} onClick={(e) => sel.pick(path, e)} onDoubleClick={() => onEdit(path)}
      title={path}>
      <span className="slot"><LazyTexture dir={snapshot.dir} path={path} size={48} /></span>
      <span className="texname">{fileName(path)}</span>
    </button>
  );
  return (
    <>
      <ContextLead><ActionButton icon="plus" label={t("resources.create")} tone="primary" onClick={onCreate} /></ContextLead>
      <FindBar query={query} onQuery={setQuery} placeholder={t("resources.search")}
        meta={t("resources.count", { count: snapshot.textures.length })}
        actions={<>
          <div className="menuwrap">
            <ActionButton icon="import" popup pressed={importing} label={t("resources.import")} onClick={() => setImporting(!importing)} />
            {importing && (
              <MenuList onClose={() => setImporting(false)}
                items={[...folders.map((f) => ({ label: t("resources.importInto", { folder: `textures/${f}` }), onClick: () => importInto(f) })),
                  { label: t("resources.addBubble"), onClick: () => importInto(BUBBLES) },
                  { label: t("paint.importAnimMenu"), onClick: () => setImportingAnimated(true) }]} />
            )}
          </div>
          {res.toolbar(chosen)}
          <DrawerToggle open={drawer.open} onToggle={drawer.toggle} />
        </>}>
        <FindSelect icon="filter" label={t("find.show")} value={activeFilter} onChange={setFolderFilter} options={[
          { value: "all", label: t("resources.allFolders") },
          // Only folders that hold textures, so a filter never empties the list; "item" and "items" read the same title.
          ...[...groups].filter(([f, paths]) => paths.length || f.startsWith(OWN))
            .map(([f, paths]) => ({ value: f, label: f.startsWith(OWN) ? `${f.slice(OWN.length)} (${paths.length})` : `${groupTitle(f)} · ${f ? `textures/${f}` : "textures"} (${paths.length})` })),
        ]} />
      </FindBar>
      {res.hint}
      {importingAnimated && (
        <ImportAnimatedDialog snapshot={snapshot} folders={folders} onCancel={() => setImportingAnimated(false)}
          onImported={(next) => (setImportingAnimated(false), onChanged(next))} />
      )}
      <TabsRow tabs={tabs} actions={chosen.length > 0 && <>
        <ActionButton icon="edit" label={t("resources.edit")} disabled={!current} onClick={() => current && onEdit(current)} />
        <ActionButton icon="usages" label={t("resources.searchUsages")} disabled={!current || users.length === 0}
          onClick={() => current && onSearchUsages(current)} />
        {res.moveButton(chosen)}
        <ActionButton icon="trash" label={t("resources.delete")} tone="danger" disabled={inUse}
          title={inUse ? t("resources.inUse") : undefined} onClick={remove} />
      </>} />
      <ViewShell sections={sections} inspectorLabel={t("dock.inspector")} inspectorClass="resinsp" drawer={drawer.open} onCloseDrawer={drawer.close}>
        <div className="scrollarea texarea" ref={sel.area} onMouseDown={sel.startBox}>
          {sel.box && <div className="selbox" style={sel.box} />}
          {snapshot.textures.length === 0 && <p className="empty-note">{t("resources.empty")}</p>}
          {snapshot.textures.length > 0 && visible.length === 0 && <p className="empty-note">{t("resources.noMatch")}</p>}
          {drafts.length > 0 && (
            <div className="tgroup">
              <h3 className="gtitle">{t("resources.drafts")}</h3>
              <div className="texgrid" role="list">
                {drafts.map((path) => (
                  <button key={path} className="texcell draft" onClick={() => onEdit(path)} title={`${path} · ${t("resources.draftHint")}`}>
                    <span className="slot"><span className="texname">{t("resources.draft")}</span></span>
                    <span className="texname">{fileName(path)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {res.folderError && <p className="ferr">{res.folderError}</p>}
          <div ref={listRef} style={virtual.enabled ? { paddingTop: virtual.before, paddingBottom: virtual.after } : undefined}>
          {virtual.enabled ? (
            <>
              {groupRuns(drawn.map((at) => ({ at, ...lines[at] }))).map((run) => (
                <div key={run[0].at} className={groupClass(run[0].folder)} data-group={run[0].folder} {...groupProps(run[0].folder)}
                  style={{ ...groupProps(run[0].folder).style, marginBottom: 0 }}>
                  {run.map(({ at, folder, paths, row, last }) => row < 0 ? (
                    <div key={at} ref={virtual.measure} data-index={at} style={{ paddingBottom: last ? 6 : 0 }}>{groupHead(folder, paths)}</div>
                  ) : (
                    <div key={at} ref={virtual.measure} data-index={at} className="texgrid" role="listbox" aria-multiselectable aria-label={t("resources.tab.textures")}
                      style={{ gridTemplateColumns: `repeat(${columns}, 84px)`, paddingBottom: last ? 12 : 6 }}>
                      {paths.slice(row * columns, (row + 1) * columns).map((path, i) => textureCell(path, row * columns + i + 1, paths.length))}
                    </div>
                  ))}
                </div>
              ))}
            </>
          ) : visible.map(([folder, paths]) => (
            <div key={folder} className={groupClass(folder)} data-group={folder} {...groupProps(folder)}>
              {groupHead(folder, paths)}
              {!isFolded(folder) && (
                <div className="texgrid" role="listbox" aria-multiselectable aria-label={t("resources.tab.textures")}>
                  {paths.length === 0 && folder !== BUBBLES && <p className="hint nomargin">{t("resources.folderEmpty")}</p>}
                  {paths.map((path) => textureCell(path))}
                </div>
              )}
            </div>
          ))}
          </div>
          {res.dialogs}
        </div>
      </ViewShell>
    </>
  );
}

/** Consecutive lines of one group, so the windowed list keeps a group's heading and rows under one `.tgroup`. */
function groupRuns<L extends { folder: string }>(lines: L[]): L[][] {
  const runs: L[][] = [];
  for (const line of lines) {
    const last = runs[runs.length - 1];
    if (last && last[0].folder === line.folder) last.push(line);
    else runs.push([line]);
  }
  return runs;
}

/** The own folder a group key names (`@folder:Blocks/Decor` is "Blocks/Decor"); undefined for a disk folder's group. */
const mineOf = (folder: string) => (folder.startsWith(OWN) ? folder.slice(OWN.length) : undefined);

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** Folders with a title of their own, by each name they go by; a folder name is never made plural in code (Q501: "entitys"). */
const GROUP_TITLES = {
  block: "block", blocks: "block", item: "item", items: "item", entity: "entity", entities: "entity", particle: "particle", particles: "particle",
  screens: "screens", armor: "armor", painting: "painting", paintings: "painting", effect: "effect", mob_effect: "effect",
} as const;

/** "block" -> "Textures for blocks"; root files -> "Other textures"; a folder of the project's own keeps its name. */
function groupTitle(folder: string): string {
  if (folder === BUBBLES) return t("resources.bubbleIcons");
  if (!folder) return t("resources.otherTextures");
  const known = Object.hasOwn(GROUP_TITLES, folder) ? GROUP_TITLES[folder as keyof typeof GROUP_TITLES] : undefined;
  return known ? t(`resources.group.${known}`) : t("resources.texturesFor", { folder });
}

/** "textures/item/ruby.png" -> group "item"; files directly under textures/ go to "". */
function groupByFolder(paths: string[]): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const path of paths) {
    const parts = path.split("/");
    const name = parts.length > 2 ? parts.slice(1, -1).join("/") : "";
    groups.set(name, [...(groups.get(name) ?? []), path]);
  }
  return new Map([...groups].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b))));
}

function usageByTexture(snapshot: ProjectSnapshot): Map<string, string[]> {
  // Q331: GUI and overlay widget images count, as in every delete guard (src/ir/textureUse.ts).
  const usage = new Map<string, string[]>();
  const names = new Map(allElements(snapshot).map(({ typeId, element }) => [`${typeId}/${element.id}`, elementName(typeId, element)]));
  for (const [path, who] of texturesInUse(snapshot.project.elements, typeOf)) usage.set(path, who.map((key) => names.get(key) ?? key));
  if (snapshot.project.mod.logo) usage.set(snapshot.project.mod.logo, [...(usage.get(snapshot.project.mod.logo) ?? []), t("resources.logo")]);
  return usage;
}
