import { useEffect, useState } from "react";
import type { CatalogListing, CatalogState } from "../../../../src/ir/addonCatalog.ts";
import type { AddonResult, EngineInfo } from "../../../shared/api.ts";
import { api } from "../api.ts";
import { TabsRow } from "../dock/Dock.tsx";
import { language, t } from "../strings.ts";
import { setTypeCatalog } from "../types.ts";
import { dateText, fileSize, ListingPage, ListingTable, WebLink } from "./Listing.tsx";
import { ActionButton, FindBar } from "./ui.tsx";

/**
 * The project add-on catalog (Q455), opened from Workspace settings > Add-ons: a list of the built-in, catalog and installed
 * add-ons, and a page per add-on with its author, features and the engines and Minecraft versions it supports, where it
 * is installed, updated or removed. An install is for this computer; each project turns the add-on on in Add-ons.
 */
export function AddonCatalog({ tabs, onBack }: { tabs: React.ReactNode; onBack: () => void }) {
  const [state, setState] = useState<CatalogState>();
  const [engines, setEngines] = useState<EngineInfo[]>([]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();
  const load = async (refresh = false) => setState(await api.addonCatalog(language(), refresh));
  useEffect(() => {
    void load();
    void api.listEngines().then(setEngines);
  }, []);
  const act = async (work: () => Promise<AddonResult>) => {
    setBusy(true);
    setNote(undefined);
    const result = await work();
    // The add-on's fields join (or leave) the element types, so the catalog of types is loaded again.
    if (result.ok) setTypeCatalog(await api.elementTypes(language()));
    else setNote(t("addonCatalog.failed", { message: result.error ?? "" }));
    await load();
    setBusy(false);
  };
  const all = state?.addons ?? [];
  const q = query.trim().toLowerCase();
  const rows = all.filter((a) => !q || a.name.toLowerCase().includes(q) || a.author.toLowerCase().includes(q));
  const current = all.find((a) => a.id === open);
  const stateOf = (a: CatalogListing) => t(a.builtin ? "addonCatalog.state.builtin" : a.update ? "addonCatalog.state.update"
    : a.installed ? "addonCatalog.state.installed" : a.tooOld ? "addonCatalog.state.tooOld" : "addonCatalog.state.available");
  const meta = !state ? t("addonCatalog.loading") : state.error
    ? t(state.fetchedAt ? "addonCatalog.offline" : "addonCatalog.unreachable", { date: new Date(state.fetchedAt ?? 0).toLocaleString(language()) })
    : t("addonCatalog.count", { count: all.length });
  const actions = current ? (
    <>
      <ActionButton icon="back" label={t("addonCatalog.backToList")} onClick={() => (setOpen(undefined), setNote(undefined))} />
      {!current.builtin && !current.installed && current.inCatalog && (
        <ActionButton icon="import" label={t("addonCatalog.install")} disabled={busy || current.tooOld} onClick={() => void act(() => api.installCatalogAddon(current.id))} />
      )}
      {current.update && (
        <ActionButton icon="up" label={t("addonCatalog.update", { version: current.update })} disabled={busy || current.tooOld} onClick={() => void act(() => api.updateCatalogAddon(current.id))} />
      )}
      {current.installed && <ActionButton icon="trash" label={t("addonCatalog.remove")} disabled={busy} onClick={() => void act(() => api.removeCatalogAddon(current.id))} />}
    </>
  ) : (
    <>
      <ActionButton icon="back" label={t("addonCatalog.back")} onClick={onBack} />
      <ActionButton icon="redo" label={t("addonCatalog.refresh")} onClick={() => void load(true)} />
    </>
  );
  return (
    <>
      <FindBar query={query} onQuery={setQuery} placeholder={t("addonCatalog.search")} meta={meta} disabled={!!current} />
      <TabsRow tabs={tabs} actions={actions} />
      <div className="split drawerview">
        <div className="scrollarea">
          {current ? <AddonPage addon={current} engines={engines} state={stateOf(current)} mcedge={state!.mcedge} note={note} /> : (
            <>
              <ListingTable rows={rows.map((a) => ({ ...a, kind: "addon" as const }))} nameLabel={t("settings.addon.col.name")} state={stateOf} empty={t("addonCatalog.none")} onOpen={setOpen} />
              {state?.error && <p className="hint" data-testid="catalog-error">{state.error}</p>}
              <p className="hint">{t("addonCatalog.hint")}</p>
            </>
          )}
        </div>
      </div>
    </>
  );
}

/** One add-on's page: who made it, what it brings, and which engines (loader and Minecraft version) it supports. */
function AddonPage({ addon, engines, state, mcedge, note }: { addon: CatalogListing; engines: EngineInfo[]; state: string; mcedge: string; note?: string }) {
  const min = addon.mcedge?.replace(/^>=\s*/, "");
  const sizes = [addon.downloadSize && t("listing.downloadSize", { size: fileSize(addon.downloadSize) }), addon.diskSize && t("listing.diskSize", { size: fileSize(addon.diskSize) })];
  return (
    <ListingPage item={{ ...addon, kind: "addon" }} state={state} error={note} testId="addon-page" facts={[
      [t("settings.addon.col.version"), addon.version],
      [t("listing.updated"), addon.updated && dateText(addon.updated)],
      [t("listing.requires"), addon.builtin ? t("listing.withMcedge") : min && t("addonCatalog.mcedge", { min, current: mcedge })],
      [t("engines.col.size"), sizes.filter(Boolean).join(", ")],
      [t("listing.license"), addon.license],
      [t("listing.homepage"), addon.homepage && <WebLink url={addon.homepage} />],
    ]}>
      <p className="hint">{t(addon.builtin ? "addonCatalog.builtinNote" : addon.installed ? "addonCatalog.installedNote" : "addonCatalog.installNote")}</p>
      <h3>{t("addonCatalog.engines")}</h3>
      <table className="grid" data-testid="addon-engines">
        <thead><tr><th>{t("addonCatalog.col.loader")}</th><th>{t("addonCatalog.col.minecraft")}</th><th>{t("addonCatalog.col.supported")}</th></tr></thead>
        <tbody>
          {engines.map((e) => (
            <tr key={e.id}>
              <td>{e.name.replace(` ${e.minecraft}`, "")}</td>
              <td>{e.minecraft}</td>
              <td className={addon.engines.includes(e.id) ? "" : "dim"}>{t(addon.engines.includes(e.id) ? "addonCatalog.yes" : "addonCatalog.no")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ListingPage>
  );
}
