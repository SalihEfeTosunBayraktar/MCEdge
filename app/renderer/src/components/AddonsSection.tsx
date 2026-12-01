import { useEffect, useState } from "react";
import type { AddonListing, AddonsState } from "../../../../src/addons/manager.ts";
import type { AddonResult } from "../../../shared/api.ts";
import { api } from "../api.ts";
import { useAddons } from "../addons.ts";
import { t, type StringKey } from "../strings.ts";
import { Icon } from "./Icon.tsx";
import { FormRow } from "./ui.tsx";

const mb = (bytes: number) => Math.round(bytes / (1024 * 1024));

/**
 * Settings > Add-ons (Q291, docs/MODULES.md 13.4): the add-ons MCEdge offers and the installed ones. Install asks for
 * the folder and shows the licences first, then downloads with progress and Cancel; a cancelled download resumes.
 */
export function AddonsSection() {
  const { state, progress } = useAddons();
  if (!state) return null;
  return (
    <>
      <p className="hint">{t("addons.hint")}</p>
      {!state.addons.length && <p className="hint" data-testid="addons-none">{t("addons.none")}</p>}
      {state.addons.map((addon) => <AddonRow key={addon.id} addon={addon} state={state} progress={progress[addon.id]} />)}
    </>
  );
}

function AddonRow({ addon, state, progress }: { addon: AddonListing; state: AddonsState; progress?: { received: number; total: number } }) {
  const [installing, setInstalling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState<string>();
  const act = async (work: () => Promise<AddonResult<unknown>>) => {
    setBusy(true);
    setNote(undefined);
    const result = await work();
    setBusy(false);
    if (!result.ok) setNote(result.cancelled ? t("addons.cancelled") : t("addons.failed", { message: result.error ?? "" }));
    return result.ok;
  };
  const { installed } = addon;
  const status = installed
    ? (installed.healthy ? (addon.running ? t("addons.running") : t("addons.installed", { version: installed.version })) : t("addons.broken", { message: installed.message ?? "" }))
    : t("addons.notInstalled");
  return (
    <div className="addon" data-addon={addon.id}>
      <div className="addon-head">
        <b>{addon.name}</b>
        <span className="addon-version">{addon.version}</span>
        <span className={`addon-status${installed && !installed.healthy ? " bad" : ""}`} data-testid="addon-status">{status}</span>
      </div>
      {addon.description && <p className="hint nomargin">{addon.description}</p>}
      <p className="hint nomargin">
        {t("addons.size", { download: addon.downloadMb, disk: addon.diskMb })}
        {addon.vramMb ? ` ${t("addons.vram", { vram: addon.vramMb })}` : ""}
        {addon.mcedge ? ` ${t("addons.mcedge", { version: addon.mcedge })}` : ""}
      </p>
      {installed && <p className="hint nomargin addon-folder">{installed.folder}</p>}
      {addon.blocked && !installed && <p className="ferr">{t(`addons.blocked.${addon.blocked}` as StringKey)}</p>}
      {progress && busy && (
        <div className="addon-progress">
          <progress value={progress.received} max={progress.total || 1} />
          <span>{t("addons.progress", { received: mb(progress.received), total: mb(progress.total) })}</span>
          <button type="button" className="abtn" onClick={() => void api.cancelAddon(addon.id)}><span>{t("addons.cancel")}</span></button>
        </div>
      )}
      {!(progress && busy) && installing && !installed && (
        <InstallPanel addon={addon} defaultFolder={addon.partial?.parent ?? state.defaultFolder} busy={busy} onCancel={() => setInstalling(false)}
          onInstall={(folder) => void act(() => api.installAddon(addon.id, folder)).then(() => setInstalling(false))} />
      )}
      {!(progress && busy) && !installing && (
        <div className="addon-actions">
          {!installed && !addon.blocked && (
            <button type="button" className="abtn" disabled={busy} onClick={() => setInstalling(true)}>
              <Icon name="import" /><span>{addon.partial ? t("addons.resume") : t("addons.install")}</span>
            </button>
          )}
          {!installed && addon.partial && <span className="hint nomargin">{t("addons.partial", { mb: mb(addon.partial.bytes) })}</span>}
          {installed && addon.update && (
            <button type="button" className="abtn" disabled={busy} onClick={() => void act(() => api.updateAddon(addon.id))}>
              <span>{t("addons.update", { version: addon.update })}</span>
            </button>
          )}
          {installed && <button type="button" className="abtn" disabled={busy} onClick={() => void act(() => api.checkAddon(addon.id))}><span>{t("addons.check")}</span></button>}
          {installed && !confirm && <button type="button" className="abtn" disabled={busy} onClick={() => setConfirm(true)}><span>{t("addons.uninstall")}</span></button>}
          {installed && confirm && (
            <>
              <span className="hint nomargin">{t("addons.uninstallConfirm", { folder: installed.folder })}</span>
              <button type="button" className="abtn danger" disabled={busy} onClick={() => void act(() => api.uninstallAddon(addon.id)).then(() => setConfirm(false))}>
                <span>{t("addons.uninstallYes")}</span>
              </button>
              <button type="button" className="abtn" onClick={() => setConfirm(false)}><span>{t("addons.keep")}</span></button>
            </>
          )}
        </div>
      )}
      {note && <p className="ferr" data-testid="addon-note">{note}</p>}
    </div>
  );
}

/** The folder (with its drive's free space) and the licences, accepted before anything downloads. */
function InstallPanel({ addon, defaultFolder, busy, onInstall, onCancel }: {
  addon: AddonListing;
  defaultFolder: string;
  busy: boolean;
  onInstall: (folder: string) => void;
  onCancel: () => void;
}) {
  const [folder, setFolder] = useState(defaultFolder);
  const [free, setFree] = useState<number>();
  const [accepted, setAccepted] = useState(!addon.licenses.length);
  useEffect(() => void api.addonFreeSpace(folder).then(setFree, () => setFree(undefined)), [folder]);
  const browse = async () => {
    const picked = await api.pickFolder(folder);
    if (picked) setFolder(picked);
  };
  const enough = free === undefined || free >= addon.diskMb;
  return (
    <div className="addon-install">
      <FormRow label={t("addons.folder")}>
        <div className="fpair">
          <input className="bbpath" value={folder} spellCheck={false} data-testid="addon-folder" onChange={(e) => setFolder(e.target.value)} />
          <button type="button" className="abtn" onClick={browse}><Icon name="folder" /><span>{t("prefs.browse")}</span></button>
        </div>
        {free !== undefined && <p className={enough ? "hint nomargin" : "ferr"}>{t(enough ? "addons.free" : "addons.noSpace", { free, disk: addon.diskMb })}</p>}
      </FormRow>
      {addon.licenses.length > 0 && (
        <FormRow label={t("addons.licenses")} top>
          <div className="addon-licenses">
            {addon.licenses.map((l) => <details key={l.name} open><summary>{l.name}</summary><pre>{l.text}</pre></details>)}
            <label className="check"><input type="checkbox" checked={accepted} data-testid="addon-accept" onChange={(e) => setAccepted(e.target.checked)} />{t("addons.accept")}</label>
          </div>
        </FormRow>
      )}
      <div className="addon-actions">
        <button type="button" className="abtn primary" disabled={!accepted || !enough || !folder.trim() || busy} onClick={() => onInstall(folder.trim())}>
          <span>{t("addons.start")}</span>
        </button>
        <button type="button" className="abtn" onClick={onCancel}><span>{t("addons.cancel")}</span></button>
      </div>
    </div>
  );
}
