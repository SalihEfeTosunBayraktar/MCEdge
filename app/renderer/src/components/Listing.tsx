import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { language, t } from "../strings.ts";
import { Icon } from "./Icon.tsx";
import { DataTable, type Column } from "./ui.tsx";

/** An add-on or engine as the catalog and the Engines dialog show it: one list and one page for both. */
export interface Listing {
  kind: "addon" | "engine";
  id: string;
  name: string;
  author?: string;
  description: string;
  version?: string;
  features: string[];
  /** Where its logo comes from; without one the placeholder is shown. */
  logo?: string;
}

export const fileSize = (bytes: number): string =>
  bytes >= 1e9 ? t("engines.gb", { count: (bytes / 1e9).toLocaleString(language(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }) : bytes >= 1e6 ? t("engines.mb", { count: Math.round(bytes / 1e6) }) : t("listing.kb", { count: Math.max(1, Math.round(bytes / 1e3)) });

/** Pictures that loaded, by address, so the list and the page do not ask twice; a failed one is asked for again. */
const loaded = new Map<string, string>();

/** The logo as an image, or a neutral placeholder while it loads, when there is none and when it is refused. */
function Logo({ item, size }: { item: Listing; size: number }) {
  const key = `${item.kind}/${item.id}/${item.logo}`;
  const [, setDone] = useState<string>();
  useEffect(() => {
    if (!item.logo || loaded.has(key)) return;
    let gone = false;
    void api.logo(item.kind, item.id).then((url) => {
      if (url) loaded.set(key, url);
      if (!gone) setDone(key);
    }, () => undefined);
    return () => void (gone = true);
  }, [key, item.logo, item.kind, item.id]);
  const url = item.logo ? loaded.get(key) : undefined;
  return (
    <span className="listlogo" style={{ width: size, height: size }} data-testid={`logo-${item.id}`} data-state={url ? "image" : "placeholder"}>
      {url ? <img src={url} alt="" width={size} height={size} draggable={false} /> : <Icon name="cube" />}
    </span>
  );
}

/** The list: logo, name and short description, then author, version, state and what `extra` adds. Click or Enter opens an entry. */
export function ListingTable<R extends Listing>({ rows, nameLabel, state, extra = [], empty, label, onOpen }: {
  rows: R[];
  nameLabel: string;
  state: (row: R) => React.ReactNode;
  extra?: Column<R>[];
  empty: string;
  label?: string;
  onOpen: (id: string) => void;
}) {
  const [selected, setSelected] = useState<string>();
  return (
    <div className="listing">
      <DataTable rows={rows} rowKey={(r) => r.id} selected={selected} empty={empty} label={label} onActivate={onOpen}
        // The arrow keys only move the selection.
        onSelect={(id, event) => (event ? onOpen(id) : setSelected(id))}
        columns={[
          {
            label: nameLabel, width: extra.length ? "42%" : "52%",
            cell: (r) => <div className="listname"><Logo item={r} size={32} /><span><b>{r.name}</b><small>{r.description}</small></span></div>,
          },
          { label: t("settings.addon.col.author"), cell: (r) => <span className="dim">{r.author}</span> },
          { label: t("settings.addon.col.version"), cell: (r) => r.version },
          { label: t("settings.addon.col.state"), width: extra.length ? "22%" : "18%", cell: state },
          ...extra,
        ]} />
    </div>
  );
}

/** A line of a page's facts; one without a value is left out. */
export type Fact = [label: string, value: React.ReactNode];

export const WebLink = ({ url }: { url: string }) => (
  <button type="button" className="linkbtn" title={url} onClick={() => void api.openExternal(url)}>{url.replace(/^https:\/\/|\/$/g, "")}</button>
);

export const dateText = (day: string): string => new Date(`${day}T00:00`).toLocaleDateString(language());

/** The page of one entry: logo, name, author and state, description, features, `children` (an add-on's engines) and facts. */
export function ListingPage({ item, state, facts, error, testId, children }: { item: Listing; state: React.ReactNode; facts: Fact[]; error?: string; testId: string; children?: React.ReactNode }) {
  return (
    <article className="addonpage" data-testid={testId} aria-label={item.name}>
      <header>
        <Logo item={item} size={64} />
        <div>
          <h2>{item.name}</h2>
          <p className="dim">{item.author && `${item.author} · `}{state}</p>
        </div>
      </header>
      {error && <p className="ferr" role="alert" data-testid="listing-error">{error}</p>}
      <p>{item.description}</p>
      {item.features.length > 0 && (
        <>
          <h3>{t("addonCatalog.features")}</h3>
          <ul>{item.features.map((f) => <li key={f}>{f}</li>)}</ul>
        </>
      )}
      {children}
      <h3>{t("listing.details")}</h3>
      <dl className="facts">{facts.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </article>
  );
}
