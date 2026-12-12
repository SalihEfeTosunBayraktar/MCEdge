import { useState } from "react";
import type { FieldDef } from "../../../../src/elements/model.ts";
import { FONT_LIMITS, fontKindOf, fontNameOf, type FontSettings } from "../../../../src/resources/fontTypes.ts";
import type { ProjectSnapshot } from "../../../shared/api.ts";
import { api } from "../api.ts";
import { FieldList } from "../components/ElementFields.tsx";
import { FormGroup, FormRow } from "../components/ui.tsx";
import { PixelText } from "../gui/PixelText.tsx";
import { t, type StringKey } from "../strings.ts";
import { useFontSource, useFontState } from "./textFont.ts";

const PREVIEW_SCALE = 2;

/**
 * Resources > Fonts (Q359): the selected font drawn as the game would at GUI scale 2 (a sample line the user can change,
 * the letters and digits), and its settings, saved to fonts.json as they change.
 */
export function FontDetails({ snapshot, path, onChanged }: { snapshot: ProjectSnapshot; path: string; onChanged: (s: ProjectSnapshot) => void }) {
  const name = fontNameOf(path);
  const kind = fontKindOf(path);
  const settings = snapshot.fontSettings[name];
  const { font, failed } = useFontState(useFontSource(snapshot), name);
  const [sample, setSample] = useState(t("font.sampleText"));
  const [error, setError] = useState<string>();
  if (!settings) return null;
  const f = (key: string, label: StringKey, help: StringKey | undefined, extra: Partial<FieldDef>): FieldDef =>
    ({ key, type: "number", label: t(label), ...(help ? { help: t(help) } : {}), ...extra });
  const fields: FieldDef[] = kind === "ttf" ? [
    f("size", "font.size", "font.sizeHelp", { min: FONT_LIMITS.size[0], max: FONT_LIMITS.size[1], step: 0.5 }),
    f("oversample", "font.oversample", "font.oversampleHelp", { min: FONT_LIMITS.oversample[0], max: FONT_LIMITS.oversample[1], step: 0.5 }),
    f("shiftX", "font.shiftX", "font.shiftHelp", { min: FONT_LIMITS.shift[0], max: FONT_LIMITS.shift[1], step: 0.5 }),
    f("shiftY", "font.shiftY", "font.shiftHelp", { min: FONT_LIMITS.shift[0], max: FONT_LIMITS.shift[1], step: 0.5 }),
    { key: "skip", type: "text", label: t("font.skip"), help: t("font.skipHelp") },
  ] : [
    f("height", "font.height", "font.heightHelp", { type: "integer", min: FONT_LIMITS.height[0], max: FONT_LIMITS.height[1], step: 1 }),
    f("ascent", "font.ascent", "font.ascentHelp", { type: "integer", min: 0, max: settings.height, step: 1 }),
  ];
  const values: Record<string, unknown> = { ...settings, shiftX: settings.shift[0], shiftY: settings.shift[1] };
  const change = async (key: string, value: unknown) => {
    if (value === undefined || value === null || (typeof value === "number" && !Number.isFinite(value))) return;
    const next: Partial<FontSettings> = key === "shiftX" ? { shift: [Number(value), settings.shift[1]] }
      : key === "shiftY" ? { shift: [settings.shift[0], Number(value)] } : { [key]: value };
    try {
      onChanged(await api.saveFontSettings(snapshot.dir, name, next));
      setError(undefined);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const ctx = { snapshot, typeId: "font", engineName: "", issues: new Map<string, string[]>() };
  const line = (text: string) => <div className="fontline" style={font && { paddingTop: font.above * PREVIEW_SCALE, paddingBottom: font.below * PREVIEW_SCALE }}><PixelText text={text} color="#ffffff" zoom={PREVIEW_SCALE} font={font} shadow /></div>;
  return (
    <>
      <FormGroup title={t("font.preview")}>
        <div className="fontpreview" data-font={name} data-loaded={font ? "1" : "0"}>
          {font ? <>{line(sample || " ")}{line("ABCDEFGHIJKLM abcdefghijklm")}{line("NOPQRSTUVWXYZ nopqrstuvwxyz 0123456789")}</>
            : failed && <p className="ferr">{t("font.unreadable")}</p>}
        </div>
        <FormRow label={t("font.sample")}><input className="fontsampleinput" value={sample} spellCheck={false} onChange={(e) => setSample(e.target.value)} /></FormRow>
        <p className="hint">{t("font.previewHint", { scale: PREVIEW_SCALE })}</p>
      </FormGroup>
      <FormGroup title={t("font.settings")}>
        <FormRow label={t("font.kind")}><div className="fval">{t(`font.kind.${kind}`)}</div></FormRow>
        <div className="fontsettings"><FieldList fields={fields} scope={{ fields, values }} ctx={ctx} prefix="" coveragePrefix="" onChange={(key, value) => void change(key, value)} /></div>
        {error && <p className="ferr">{error}</p>}
      </FormGroup>
    </>
  );
}
