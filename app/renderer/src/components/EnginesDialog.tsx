import { useCallback, useEffect, useRef, useState } from "react";
import type { EngineProgress, EngineStatus } from "../../../shared/api.ts";
import { api } from "../api.ts";
import { reason } from "../ipcError.ts";
import { language, t } from "../strings.ts";
import { fileSize as size, ListingPage, ListingTable, WebLink } from "./Listing.tsx";
import { ActionButton, Dialog, useDialogFocus } from "./ui.tsx";

/**
 * Build & run > Engines (docs/engines.md): the engines of this computer with their state and size, and a page per engine
 * with Download, Activate, Deactivate and Remove, as the add-on catalog shows add-ons. `start`: an engine whose download begins at once (a project that targets it was opened).
 */
export function EnginesDialog({ start, onChanged, onClose }: { start?: string; onChanged: () => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useDialogFocus(box);
  const [engines, setEngines] = useState<EngineStatus[]>();
  const [selected, setSelected] = useState<string | undefined>(start);
  const [progress, setProgress] = useState<EngineProgress>();
  const [working, setWorking] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string>();
  const load = useCallback(() => api.engineStatuses(language()).then(setEngines), []);
  const act = useCallback(async (work: () => Promise<void>) => {
    setWorking(true);
    setError(undefined);
    await work().catch((e) => setError(reason(e)));
    await load();
    setProgress(undefined);
    setWorking(false);
    onChanged();
    // onChanged is a new function on every render of the app.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);
  useEffect(() => api.onEngineProgress(setProgress), []);
  // Opening a page or going back takes the focused control away; the dialog keeps the focus, so Escape still closes it.
  useEffect(() => {
    if (box.current && !box.current.contains(document.activeElement)) (box.current.tabIndex = -1, box.current.focus());
  }, [selected]);
  const started = useRef(false);
  useEffect(() => {
    // A download goes on when the dialog is closed and opened again; its progress comes back with the next message.
    if (started.current) return;
    started.current = true;
    if (start) void act(() => api.downloadEngine(start));
    void load();
  }, [start, act, load]);
  const names = (ids: string[]) => ids.map((id) => (id === "java-editor" ? t("engines.javaEditor") : engines?.find((e) => e.id === id)?.name ?? id)).join(", ");
  const current = engines?.find((e) => e.id === selected);
  const stateText = (e: EngineStatus) => {
    if (progress?.engineId === e.id) return progress.step === "game" ? t("engines.state.game")
      : progress.step === "files" ? (progress.total ? t("engines.state.filesOf", { done: progress.done ?? 0, total: progress.total }) : t("engines.state.files"))
      : t("engines.state.downloading", { name: progress.name, mb: progress.mb });
    return t(!e.active ? "engines.state.inactive" : e.downloaded ? "engines.state.active" : "engines.state.notDownloaded");
  };
  const state = (e: EngineStatus) => <span className={e.active ? "" : "dim"} data-testid={`engine-state-${e.id}`}>{stateText(e)}</span>;
  const total = (e: EngineStatus) => e.size + e.sharedSize;
  const listing = (e: EngineStatus) => ({ ...e, kind: "engine" as const, version: e.loaderVersion });
  const back = () => (setSelected(undefined), setError(undefined));
  return (
    <div className="backdrop" onMouseDown={onClose}>
      <div ref={box} className="dialog enginesdlg" role="dialog" aria-label={t("engines.title")} data-testid="engines-dialog" onMouseDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === "Escape" && !removing && onClose()}>
        <div className="ptitle">{t("engines.title")}</div>
        {current ? (
          <div data-testid="engine-details">
            <div className="dlg-buttons">
              <ActionButton icon="back" label={t("engines.all")} onClick={back} />
              {(!current.active || !current.downloaded) && (
                <ActionButton icon="import" label={t(current.downloaded || (total(current) > 0 && current.userGradleHome) ? "engines.activate" : "engines.download")} disabled={working} onClick={() => void act(() => api.downloadEngine(current.id))} />
              )}
              {progress?.engineId === current.id && <ActionButton icon="stop" label={t("engines.cancel")} onClick={() => void api.cancelEngineDownload(current.id)} />}
              {current.active && <ActionButton icon="close" label={t("engines.deactivate")} disabled={working} onClick={() => void act(() => api.deactivateEngine(current.id))} />}
              {current.removable && <ActionButton icon="trash" label={t("engines.remove")} disabled={working} onClick={() => setRemoving(true)} />}
            </div>
            <ListingPage item={listing(current)} state={state(current)} error={error} testId="engine-page" facts={[
              [t("addonCatalog.col.loader"), current.project && `${current.project.name} ${current.loaderVersion}`],
              [t("listing.loaderLicense"), current.project?.license],
              [t("listing.loaderSite"), current.project && <WebLink url={current.project.homepage} />],
              [t("addonCatalog.col.minecraft"), current.minecraft],
              ["Java", String(current.java)],
              [t("listing.requires"), current.builtin && t("listing.withMcedge")],
              [t("engines.col.size"), total(current) ? t("listing.diskSize", { size: size(total(current)) }) : !current.downloadSize && t("engines.sizeUnknown")],
              [t("engines.toDownload"), current.downloadSize > 0 && t("engines.aboutSize", { size: size(current.downloadSize) })],
            ]} />
            {current.sharedSize > 0 && <p className="hint">{t("engines.shared", { size: size(current.sharedSize), names: names(current.sharedWith) })}</p>}
            {current.userGradleHome && <p className="hint">{t("engines.userGradle")}</p>}
          </div>
        ) : (
          <>
            <ListingTable rows={(engines ?? []).map(listing)} nameLabel={t("engines.col.engine")} state={state} empty={t("engines.loading")} label={t("engines.title")} onOpen={setSelected}
              extra={[{ label: t("engines.col.size"), width: "15%", cell: (e) => <span className="dim">{total(e) ? size(total(e)) : e.downloadSize ? t("engines.aboutSize", { size: size(e.downloadSize) }) : ""}</span> }]} />
            {error && <p className="error-text" role="alert">{error}</p>}
            <p className="hint">{t("engines.hint")}</p>
          </>
        )}
        <div className="dlg-buttons"><button type="button" className="abtn" onClick={onClose}><span>{t("dialog.close")}</span></button></div>
      </div>
      {removing && current && (
        <div onMouseDown={(e) => e.stopPropagation()}>
          <Dialog title={t("engines.removeTitle", { engine: current.name })} okLabel={t("engines.remove")} canOk danger onCancel={() => setRemoving(false)}
            onOk={() => (setRemoving(false), void act(() => api.removeEngine(current.id)))}>
            <p>{t("engines.removeText", { size: size(current.size) })}</p>
          </Dialog>
        </div>
      )}
    </div>
  );
}
