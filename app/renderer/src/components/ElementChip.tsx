import type { ProjectSnapshot } from "../../../shared/api.ts";
import { spriteFor } from "../catalog.ts";
import { elementName, elementTexture } from "../model.ts";
import { t } from "../strings.ts";
import { typeOf } from "../types.ts";
import { Sprite } from "./Sprite.tsx";
import { Texture } from "./Texture.tsx";

/** What a call's target is in the open project: an element, a texture or something else (a language, a file). */
function describe(snapshot: ProjectSnapshot, target: string): { thumb: React.ReactNode; name: string; type: string; openable: boolean } {
  if (snapshot.textures.includes(target)) {
    return { thumb: <Texture dir={snapshot.dir} path={target} size={20} />, name: target.slice(target.lastIndexOf("/") + 1).replace(/\.png$/, ""), type: t("agents.chip.texture"), openable: true };
  }
  const slash = target.indexOf("/");
  const typeId = target.slice(0, slash), id = target.slice(slash + 1);
  const element = slash > 0 ? snapshot.project.elements[typeId]?.find((e) => e.id === id) : undefined;
  if (!element) return { thumb: <Sprite name="list" size={20} />, name: target, type: "", openable: false };
  const texture = elementTexture(snapshot, typeId, element);
  return {
    thumb: texture ? <Texture dir={snapshot.dir} path={texture} size={20} /> : <Sprite name={spriteFor(typeId)} size={20} />,
    name: elementName(typeId, element), type: typeOf(typeId)?.name ?? typeId, openable: true,
  };
}

/**
 * An element or resource a step touched (Q428): its picture, name and type; a click opens it. A target the project does
 * not have (deleted since, a language code, a file) is shown by its text and does not open.
 */
export function ElementChip({ snapshot, target, onOpen }: { snapshot: ProjectSnapshot; target: string; onOpen: (target: string) => void }) {
  const { thumb, name, type, openable } = describe(snapshot, target);
  return (
    <button type="button" className="elchip" data-target={target} disabled={!openable} title={target} onClick={() => onOpen(target)}>
      <span className="elthumb">{thumb}</span>
      <span className="elname">{name}</span>
      {type && <span className="eltype">{type}</span>}
    </button>
  );
}
