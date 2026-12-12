import { createElement } from "react";
import type { VectorIcon } from "./iconsVector.ts";

/** A vector icon (Q431): outline, 24x24 grid, drawn in currentColor; the Modern look's form of Icon, Sprite and AgentMark. */
export function VectorSvg({ icon, size, className, mark }: { icon: VectorIcon; size: number; className: string; mark?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-vector="" data-mark={mark}>
      {icon.map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs }))}
    </svg>
  );
}
