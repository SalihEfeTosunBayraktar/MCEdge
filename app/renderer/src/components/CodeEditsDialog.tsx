import { useEffect, useState } from "react";
import type { CodeEdit, CodeEditResult, CodeEditView } from "../../../../src/generator/codeEdits.ts";
import type { ProjectSnapshot } from "../../../shared/api.ts";
import { api } from "../api.ts";
import { reason } from "../ipcError.ts";
import type { ElementRef } from "../model.ts";
import { t, type StringKey } from "../strings.ts";
import { Dialog } from "./ui.tsx";

/** First non-blank line of an edit's text, for its row. */
const firstLine = (text: string) => text.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? "";

/**
 * Code edits of an element's generated code (Q411): pick an engine and one of the files the element makes, change the
 * text, save. Only the changed lines are kept (anchored to the generated text around them), so regeneration keeps
 * them while the rest of the file follows the generator. The edits of the engine are listed with how they apply now;
 * a conflict shows the nearest generated text as a diff.
 */
export function CodeEditsDialog({ dir, target, name, onChanged, onClose }: { dir: string; target: ElementRef; name: string; onChanged: (next: ProjectSnapshot) => void; onClose: () => void }) {
  const [view, setView] = useState<CodeEditView>();
  const [path, setPath] = useState<string>();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string>();
  const file = view?.files.find((f) => f.path === path);
  const dirty = !!file && text !== file.current;

  const show = (next: CodeEditView, keep?: string) => {
    const chosen = next.files.find((f) => f.path === keep) ?? next.files[0];
    setView(next);
    setPath(chosen?.path);
    setText(chosen?.current ?? "");
  };
  const act = async (job: () => Promise<{ view: CodeEditView; snapshot?: ProjectSnapshot } | CodeEditView>, keep?: string) => {
    setBusy(true);
    setError(undefined);
    try {
      const result = await job();
      const next = "view" in result ? result.view : result;
      if ("view" in result && result.snapshot) onChanged(result.snapshot);
      show(next, keep);
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => void act(() => api.codeEdits(dir, target.typeId, target.id)), [dir, target.typeId, target.id]);

  const engine = view?.engine ?? "";
  // The edits that apply on this engine, with their place in the element's list.
  const here = (view?.edits ?? []).map((edit, index) => ({ edit, index })).filter(({ edit }) => !edit.engines || edit.engines.includes(engine));
  const resultOf = (index: number): CodeEditResult | undefined => view?.results.find((r) => r.index === index);
  const remove = (index: number) => act(() => api.setCodeEdits(dir, target.typeId, target.id, view!.edits.filter((_, i) => i !== index) as CodeEdit[], engine), path);
  const save = () => file && act(() => api.saveCodeEdits(dir, target.typeId, target.id, engine, file.path, text), file.path);

  return (
    <Dialog title={t("codeEdits.title", { name })} okLabel={t("codeEdits.save")} cancelLabel={t("codeEdits.close")} canOk={dirty && !busy} explicit={dirty} onOk={() => void save()} onCancel={onClose}>
      <div className="codeedits" data-testid="code-edits">
        <p className="dim">{t("codeEdits.lead")}</p>
        <div className="codeedits-pick">
          <label>
            <span>{t("codeEdits.engine")}</span>
            <select data-testid="code-edits-engine" value={engine} disabled={busy || dirty} onChange={(e) => void act(() => api.codeEdits(dir, target.typeId, target.id, e.target.value), path)}>
              {(view?.engines ?? []).map((id) => <option key={id} value={id}>{id}</option>)}
            </select>
          </label>
          <label className="grow">
            <span>{t("codeEdits.file")}</span>
            <select data-testid="code-edits-file" value={path ?? ""} disabled={busy || dirty || !view?.files.length} onChange={(e) => {
              const next = view!.files.find((f) => f.path === e.target.value)!;
              setPath(next.path);
              setText(next.current);
            }}>
              {(view?.files ?? []).map((f) => {
                const short = f.path.split("/").pop()!;
                return <option key={f.path} value={f.path} title={f.path}>{f.shared ? t("codeEdits.shared", { file: short }) : short}</option>;
              })}
            </select>
          </label>
        </div>
        {busy && !view ? <p className="dim" data-testid="code-edits-loading">{t("codeEdits.loading")}</p>
          : view && !view.files.length ? <p className="dim">{t("codeEdits.noFiles")}</p>
          : (
            <textarea className="codeedits-text" data-testid="code-edits-text" spellCheck={false} wrap="off" value={text} readOnly={busy}
              aria-label={file?.path ?? t("codeEdits.file")} onChange={(e) => setText(e.target.value)} />
          )}
        {dirty && <p className="dim" data-testid="code-edits-unsaved">{t("codeEdits.unsaved")}</p>}
        {busy && view && <p className="dim">{t("codeEdits.loading")}</p>}
        {error && <p className="ferr" role="alert">{error}</p>}
        <div className="codeedits-h">{t("codeEdits.list")}</div>
        <div className="codeedits-list" data-testid="code-edits-list">
          {!here.length && <p className="dim">{t("codeEdits.none")}</p>}
          {here.map(({ edit, index }) => {
            const result = resultOf(index);
            const status = result?.status ?? "absent";
            return (
              <div key={index} className={`codeedit ${status}`} data-testid="code-edit-row" data-status={status}>
                <div className="codeedit-head">
                  <span className={`codeedit-status ${status}`}>{t(`codeEdits.status.${status}` as StringKey)}</span>
                  <code className="codeedit-what" title={edit.file}>
                    {edit.append !== undefined ? t("codeEdits.kind.append", { text: firstLine(edit.append) }) : t("codeEdits.kind.replace", { text: firstLine(edit.find ?? "") })}
                  </code>
                  <span className="dim codeedit-file">{edit.file.split("/").pop()}</span>
                  <button type="button" className="abtn" title={t("codeEdits.removeHint")} disabled={busy} onClick={() => void remove(index)}>{t("codeEdits.remove")}</button>
                </div>
                {result?.status === "conflict" && (
                  <div className="codeedit-why" data-testid="code-edit-conflict">
                    <div>{result.reason === "notFound"
                      ? t(result.near ? "codeEdits.reason.notFound" : "codeEdits.reason.notFoundNone", { line: result.near?.line ?? 0 })
                      : t(`codeEdits.reason.${result.reason}` as StringKey, { found: result.found ?? 0, expected: result.expected ?? 1 })}</div>
                    {result.near && (
                      <div className="lockdiff">
                        {result.near.lost.map((l) => <div key={`l${l.line}`} className="lockline lost">− {l.text}</div>)}
                        {result.near.added.map((l) => <div key={`a${l.line}`} className="lockline added"><span className="dim">{l.line}</span> + {l.text}</div>)}
                      </div>
                    )}
                  </div>
                )}
                {result?.status === "locked" && <div className="codeedit-why dim">{t("codeEdits.lockedNote")}</div>}
              </div>
            );
          })}
        </div>
      </div>
    </Dialog>
  );
}
