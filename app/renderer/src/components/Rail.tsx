import { Fragment } from "react";
import { hidden } from "../experience.ts";
import { t } from "../strings.ts";
import { Icon, type IconName } from "./Icon.tsx";

export const SECTIONS = ["elements", "resources", "tags", "variables", "localization", "git", "settings"] as const;
/** Sections of code project mode. */
export const CODE_SECTIONS = ["code", "git"] as const;
export type Section = (typeof SECTIONS)[number] | (typeof CODE_SECTIONS)[number];

const ICONS: Record<Section, IconName> = {
  elements: "tiles", resources: "image", tags: "tag", variables: "vars", localization: "translate", git: "branch", settings: "gear",
  code: "code",
};
/** Sections that exist in the catalog but are not built yet. */
const DISABLED: Section[] = [];

/** Sections kept apart at the bottom of the rail: version control and the settings. */
const SECONDARY: Section[] = ["git", "settings"];

/** Section rail: icons only (the names are tooltips); the settings sections sit apart at the bottom. */
export function Rail({ active, onSelect, sections: all = SECTIONS, editors }: {
  active: Section; onSelect: (section: Section) => void; sections?: readonly Section[];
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
    <nav className="rail" aria-label={t("rail.label")}>
      {/* The project sections and the open editors scroll when they do not fit; the settings stay at the bottom. */}
      <div className="rmain">
        {sections.filter((section) => !SECONDARY.includes(section)).map((section) => [tab(section), <Fragment key={`${section}:editors`}>{editors?.(section)}</Fragment>])}
      </div>
      {rest.length > 0 && <i className="rgap" />}
      {rest.map(tab)}
    </nav>
  );
}
