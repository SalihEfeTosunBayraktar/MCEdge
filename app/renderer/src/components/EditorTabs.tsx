import { useState } from "react";
import type { ProjectSnapshot } from "../../../shared/api.ts";
import { spriteFor } from "../catalog.ts";
import { elementName, elementTexture, findElement } from "../model.ts";
import { t } from "../strings.ts";
import { typeOf } from "../types.ts";
import { Icon } from "./Icon.tsx";
import { Sprite } from "./Sprite.tsx";
import { Texture } from "./Texture.tsx";
import { ContextMenu, type MenuItem } from "./ui.tsx";

/**
 * Open editors (KUYRUK 130; Q352 replaced the tab row, Q357 moved the list to the left menu, Q358 grouped it under the
 * sections): every element, procedure and texture opened stays open, listed in the left menu. A tab key is "element:<type>/<id>" or "texture:<path>".
 */
export type TabKey = string;
export const elementTab = (typeId: string, id: string): TabKey => `element:${typeId}/${id}`;
export const textureTab = (path: string): TabKey => `texture:${path}`;

/** The element or texture a tab key names. */
export function parseTab(key: TabKey): { kind: "element"; typeId: string; id: string } | { kind: "texture"; path: string } | undefined {
  if (key.startsWith("texture:")) return { kind: "texture", path: key.slice(8) };
  const m = /^element:([^/]+)\/(.+)$/.exec(key);
  return m ? { kind: "element", typeId: m[1], id: m[2] } : undefined;
}

/** Whether what a tab names still exists in the project. */
export function tabExists(snapshot: ProjectSnapshot, key: TabKey): boolean {
  const tab = parseTab(key);
  if (!tab) return false;
  return tab.kind === "texture" ? snapshot.textures.includes(tab.path) : !!findElement(snapshot, tab);
}

function TabLabel({ snapshot, tabKey }: { snapshot: ProjectSnapshot; tabKey: TabKey }) {
  const tab = parseTab(tabKey)!;
  if (tab.kind === "texture") {
    return <><Texture dir={snapshot.dir} path={tab.path} size={16} /><span className="etname">{tab.path.slice(tab.path.lastIndexOf("/") + 1)}</span></>;
  }
  const element = findElement(snapshot, tab);
  const texture = element ? elementTexture(snapshot, tab.typeId, element) : "";
  return (
    <>
      {texture ? <Texture dir={snapshot.dir} path={texture} size={16} /> : <Sprite name={spriteFor(tab.typeId)} size={16} />}
      <span className="etname">{element ? elementName(tab.typeId, element) : tab.id}</span>
    </>
  );
}

/** The plain name of what a tab key names (for labels and tooltips). */
function tabName(snapshot: ProjectSnapshot, key: TabKey): string {
  const tab = parseTab(key);
  if (!tab) return key;
  if (tab.kind === "texture") return tab.path.slice(tab.path.lastIndexOf("/") + 1);
  const element = findElement(snapshot, tab);
  return element ? elementName(tab.typeId, element) : tab.id;
}

/**
 * The context bar above an editor (Q352, concept A): breadcrumb on the left (the section is the way back; an element an
 * editor was opened from sits between; then what is open, with its type) and the editor's own actions on the right. The
 * open editors are listed in the left menu (Q357); a section's own view has no bar, its find bar carries the crumb.
 */
export function ContextBar({ snapshot, sectionName, active, backName, onShowSection, onBack }: {
  snapshot: ProjectSnapshot;
  sectionName: string;
  active: TabKey;
  /** Name of the element the shown editor was opened from; its crumb returns to it. */
  backName?: string;
  onShowSection: () => void;
  onBack: () => void;
}) {
  const current = parseTab(active);
  const typeName = current?.kind === "element" ? typeOf(current.typeId)?.name ?? current.typeId : t("ctx.texture");
  return (
    <div className="ctxbar" data-testid="context-bar">
      <nav aria-label={t("ctx.where")}>
        <ol className="crumbs">
          <li><button type="button" className="crumb" data-crumb="section" onClick={onShowSection}>{sectionName}</button></li>
          {backName && <li><button type="button" className="crumb" data-crumb="back" onClick={onBack}>{backName}</button></li>}
          <li className="here" aria-current="page" data-tab={active}>
            <TabLabel snapshot={snapshot} tabKey={active} />
            <span className="ctxtype">{typeName}</span>
          </li>
        </ol>
      </nav>
      <span className="grow" />
      {/* The open editor's own actions (Q352 phase 5: the GUI editor's undo, pages and preview). */}
      <div className="ctxtail" data-slot="tail" />
    </div>
  );
}

/** The rail section an open editor belongs to: elements, procedures and GUIs under Mod elements, textures under Resources. */
export const tabSection = (key: TabKey): "elements" | "resources" => (key.startsWith("texture:") ? "resources" : "elements");
/** The group of an open editor (Q358): its element type, or "texture". */
const tabGroup = (key: TabKey): string => {
  const tab = parseTab(key);
  return tab?.kind === "element" ? `element:${tab.typeId}` : "texture";
};

/** The icon of an open editor (its texture, else the sprite of its type) at a size. */
function TabIcon({ snapshot, tabKey, size }: { snapshot: ProjectSnapshot; tabKey: TabKey; size: number }) {
  const tab = parseTab(tabKey)!;
  if (tab.kind === "texture") return <Texture dir={snapshot.dir} path={tab.path} size={size} />;
  const element = findElement(snapshot, tab);
  const texture = element ? elementTexture(snapshot, tab.typeId, element) : "";
  return texture ? <Texture dir={snapshot.dir} path={texture} size={size} /> : <Sprite name={spriteFor(tab.typeId)} size={size} />;
}

/** Groups of the left menu (Q358) folded closed, kept on this machine ("mcedge.ui.editors.closed"). */
export function useClosedGroups(): [ReadonlySet<string>, (group: string) => void] {
  const KEY = "mcedge.ui.editors.closed";
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]); } catch { return new Set(); }
  });
  return [closed, (group) => {
    const next = new Set(closed);
    if (!next.delete(group)) next.add(group);
    setClosed(next);
    try { localStorage.setItem(KEY, JSON.stringify([...next])); } catch { /* not kept */ }
  }];
}

/**
 * The open editors of one rail section, under its tab (Q357, Q358): grouped by element type (textures as one group) like
 * the grouped apps of a taskbar. A group's tile shows up to four mini icons of its editors and their count, and folds
 * its entries in or out. Collapsed menu: tiles and entries are icons with the names as tooltips; expanded: the type
 * name and each editor's name. A click shows an editor; Delete, the x or a middle click closes it; the right-click menu
 * (Shift+F10) closes it, saves and closes it, closes the others, its group or all, and shows it in its section's list.
 */
export function SectionEditors({ snapshot, section, sectionName, tabs, active, wide, closed, onToggleGroup, onShow, onClose, onSaveClose, onReveal }: {
  snapshot: ProjectSnapshot;
  section: string;
  sectionName: string;
  /** Every open editor (all sections), in the order they were opened. */
  tabs: TabKey[];
  active?: TabKey;
  wide: boolean;
  closed: ReadonlySet<string>;
  onToggleGroup: (group: string) => void;
  onShow: (key: TabKey) => void;
  /** Closes these editors. */
  onClose: (keys: TabKey[]) => void;
  onSaveClose: (key: TabKey) => void;
  onReveal: (key: TabKey) => void;
}) {
  const [menu, setMenu] = useState<{ x: number; y: number; key?: TabKey; group: string }>();
  const mine = tabs.filter((key) => tabSection(key) === section);
  if (!mine.length) return null;
  const groups = new Map<string, TabKey[]>();
  for (const key of mine) groups.set(tabGroup(key), [...(groups.get(tabGroup(key)) ?? []), key]);
  const groupName = (group: string) => (group === "texture" ? t("ctx.textures") : typeOf(group.slice(8))?.name ?? group.slice(8));
  const items = (group: string, key?: TabKey): MenuItem[] => {
    const inGroup = groups.get(group) ?? [];
    return [
      ...(key ? [
        { label: t("ctx.close"), shortcut: key === active ? "Ctrl+W" : undefined, onClick: () => onClose([key]) },
        { label: t("ctx.saveClose"), onClick: () => onSaveClose(key) },
        { label: t("ctx.closeOthers"), onClick: tabs.length > 1 ? () => onClose(tabs.filter((k) => k !== key)) : undefined },
      ] : []),
      { label: t("ctx.closeGroup", { name: groupName(group) }), onClick: () => onClose(inGroup) },
      { label: t("ctx.closeAll"), onClick: () => onClose(tabs) },
      ...(key ? [{ label: "", separator: true }, { label: t("ctx.reveal", { section: sectionName }), onClick: () => onReveal(key) }] : []),
    ];
  };
  const openMenu = (e: React.MouseEvent | React.KeyboardEvent, group: string, key?: TabKey) => {
    e.preventDefault();
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setMenu("clientX" in e ? { x: e.clientX, y: e.clientY, key, group } : { x: box.right, y: box.top, key, group });
  };
  return (
    <div className="reditors" role="group" aria-label={t("ctx.openEditorsIn", { section: sectionName, n: mine.length })} data-testid="open-editors" data-section={section}>
      {[...groups].map(([group, keys]) => {
        const open = !closed.has(group);
        const label = t("ctx.group", { name: groupName(group), n: keys.length });
        return (
          <div key={group} className={`regroup ${open ? "open" : ""} ${active && keys.includes(active) ? "on" : ""}`} data-group={group}>
            <button type="button" className="regtile" aria-expanded={open} title={label} aria-label={label}
              onClick={() => onToggleGroup(group)} onContextMenu={(e) => openMenu(e, group)}
              onKeyDown={(e) => (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) && openMenu(e, group)}>
              {wide && <Icon name="chev" size={10} />}
              <span className={`minis n${Math.min(keys.length, 4)}`} aria-hidden="true">
                {keys.slice(0, 4).map((key) => <TabIcon key={key} snapshot={snapshot} tabKey={key} size={keys.length === 1 ? 16 : 10} />)}
              </span>
              {wide && <span className="regname">{groupName(group)}</span>}
              <span className="regcount" aria-hidden="true">{keys.length}</span>
            </button>
            {open && keys.map((key) => {
              const name = tabName(snapshot, key);
              return (
                <div key={key} className={`reditor ${key === active ? "on" : ""}`}
                  onMouseDown={(e) => e.button === 1 && e.preventDefault()}
                  onAuxClick={(e) => e.button === 1 && onClose([key])}>
                  <button type="button" className="reshow" data-tab={key} aria-current={key === active ? "true" : undefined} title={name}
                    onClick={() => onShow(key)} onContextMenu={(e) => openMenu(e, group, key)}
                    onKeyDown={(e) => {
                      if (e.key === "Delete") (e.preventDefault(), onClose([key]));
                      else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) openMenu(e, group, key);
                    }}>
                    <TabIcon snapshot={snapshot} tabKey={key} size={16} />
                    <span className="etname">{name}</span>
                  </button>
                  {wide && (
                    <button type="button" className="etclose" tabIndex={-1} title={t("ctx.closeEntry", { name })} aria-label={t("ctx.closeEntry", { name })}
                      onClick={() => onClose([key])}><Icon name="close" size={10} /></button>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={items(menu.group, menu.key)} onClose={() => setMenu(undefined)} />}
    </div>
  );
}
