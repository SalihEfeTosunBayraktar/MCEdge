import { Fragment } from "react";
import { hidden } from "../experience.ts";
import { t } from "../strings.ts";
import { Icon, type IconName } from "./Icon.tsx";

export const SECTIONS = ["elements", "resources", "tags", "variables", "localization", "git", "settings"] as const;
/** Sections of code project mode. */
export const CODE_SECTIONS = ["code", "git"] as const;
export type Section = (typeof SECTIONS)[number] | (typeof CODE_SECTIONS)[number];

const ICONS: Record<Section, IconName> = {
  elements: "tiles", resources: "image", tags: "tag", variables: "vars", localization: "globe", git: "branch", settings: "gear",
  code: "code",
};
/** Sections that exist in the catalog but are not built yet. */
const DISABLED: Section[] = [];

/** Sections kept apart at the bottom of the rail: version control and the settings. */
const SECONDARY: Section[] = ["git", "settings"];

/** Section rail: icons only (the names are tooltips) or icons with their names (the toggle on top, or Ctrl+\); the settings sections sit apart at the bottom. */
export function Rail({ active, onSelect, wide, onToggle, sections: all = SECTIONS, editors }: {
  active: Section; onSelect: (section: Section) => void; sections?: readonly Section[];
  /** Showing the section names (the state lives in App, stored as "rail.wide", so Ctrl+\ can flip it). */
  wide: boolean; onToggle: () => void;
  /** The open editors of a section, under its tab (Q357, Q358). */
  editors?: (section: Section) => React.ReactNode;
}) {
  const sections = all.filter((section) => !hidden("sections", section));
  const tab = (section: Section) => {
    const disabled = DISABLED.includes(section);
    return (
      <button key={section} data-section={section} className={`rtab ${section === active ? "on" : ""}`} disabled={disabled} aria-current={section === active ? "page" : undefined}
        title={disabled ? t("rail.soon") : t(`section.${section}`)} onClick={() => onSelect(section)}>
        <Icon name={ICONS[section]} />
        <span className="rlabel">{t(`section.${section}`)}</span>
      </button>
    );
  };
  const rest = sections.filter((section) => SECONDARY.includes(section));
  return (
    <nav className={`rail ${wide ? "wide" : ""}`} aria-label={t("rail.label")}>
      <button className="rtoggle" title={`${t(wide ? "rail.collapse" : "rail.expand")} (Ctrl+\\)`} aria-label={t(wide ? "rail.collapse" : "rail.expand")}
        aria-expanded={wide} aria-keyshortcuts="Control+Backslash" onClick={onToggle}>
        <Icon name="chev" size={14} />
        {wide && <span className="rtlabel">{t("rail.collapse")}</span>}
      </button>
      {/* The project sections and the open editors scroll when they do not fit; the settings stay at the bottom. */}
      <div className="rmain">
        {sections.filter((section) => !SECONDARY.includes(section)).map((section) => [tab(section), <Fragment key={`${section}:editors`}>{editors?.(section)}</Fragment>])}
      </div>
      {rest.length > 0 && <i className="rgap" />}
      {rest.map(tab)}
    </nav>
  );
}
