import type { Element } from "../../../shared/api.ts";
import { t } from "../strings.ts";

/** Types without a name field whose title the game shows too (the screen's title, the entity's name). */
const SHOWN_IN_GAME = ["gui", "projectile"];

/**
 * The title of an element whose type has no name field: the only way to change the name MCEdge shows for it, so every
 * editor offers it (Q500: a duplicated procedure, GUI or overlay kept "… copy").
 */
export function TitleRow({ typeId, draft, onChange }: { typeId: string; draft: Element; onChange: (key: string, value: unknown) => void }) {
  return (
    <div className="frow efrow" data-field="title">
      <label>{t("field.title")}</label>
      <div className="fctl">
        <input value={draft.title ?? ""} placeholder={draft.id} aria-label={t("field.title")} onChange={(e) => onChange("title", e.target.value)} />
        <p className="fhelp">{t(SHOWN_IN_GAME.includes(typeId) ? "field.titleHelpInGame" : "field.titleHelp")}</p>
      </div>
    </div>
  );
}
