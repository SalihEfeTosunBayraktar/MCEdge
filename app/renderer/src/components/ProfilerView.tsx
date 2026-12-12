import { useCallback, useEffect, useState } from "react";
import type { Comparison, Hint, ProfileReport, ProfileTarget, ReportEntry, StuckReport } from "../../../shared/api.ts";
import settings from "../../../../config/profile.json" with { type: "json" };
import { api } from "../api.ts";
import { t, type StringKey } from "../strings.ts";
import { Icon } from "./Icon.tsx";

const LED = { high: "failed", medium: "waiting", low: "" } as const;
const SHOWN_ROWS = 8;
const errorText = (e: unknown) => {
  const message = e instanceof Error ? e.message : String(e);
  return message.includes("serverNotReady") ? t("profile.serverNotReady") : message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
};
const targetLabel = (target: ProfileTarget) => `${target.engine} ${t(target.side === "server" ? "profile.server" : "profile.client")}${target.player ? ` (${target.player})` : ""}`;

/** One hint: its text from profile.hint.<id>, and the element to open when it names one. */
function HintRow({ hint, onOpen }: { hint: Hint; onOpen: (target: string) => void }) {
  return (
    <li data-testid="prof-hint" data-id={hint.id}>
      <i className={`led ${LED[hint.level]}`} />
      <span>{t(`profile.hint.${hint.id}` as StringKey, hint.values)}</span>
      {hint.target && <button type="button" className="linkbtn" onClick={() => onOpen(hint.target!)}>{hint.target}{hint.block ? ` > ${hint.block}` : ""}</button>}
    </li>
  );
}

/** The numbers of a report in one row of chips. */
function Summary({ report }: { report: ProfileReport }) {
  const chips: [StringKey, string][] = [
    ["profile.samples", String(report.samples)],
    ["profile.modShare", `${report.modPct} %`],
    ...(report.ticks ? [["profile.ticks", t("profile.ticksValue", { mspt: report.ticks.mspt, tps: report.ticks.tps, p99: report.ticks.p99 ?? report.ticks.worst })] as [StringKey, string]] : []),
    ...(report.frames ? [["profile.frames", t("profile.framesValue", { fps: report.frames.fps, low: report.frames.low1Fps, p99: report.frames.p99Ms, stutters: report.frames.stutters })] as [StringKey, string]] : []),
    ["profile.gc", t("profile.gcValue", { count: report.gc.count, ms: report.gc.longestMs })],
    ...(report.heapMb.afterGc !== undefined ? [["profile.heap", `${report.heapMb.afterGc} MB`] as [StringKey, string]] : []),
    ["profile.allocation", `${report.allocation.mbPerSecond} MB/s`],
    ["profile.cpu", `${report.cpu.jvmPct} %`],
  ];
  return (
    <div className="prof-chips" data-testid="prof-summary">
      {chips.map(([key, value]) => <span key={key} className="prof-chip"><span className="dim">{t(key)}</span> {value}</span>)}
    </div>
  );
}

function ReportView({ report, onOpen }: { report: ProfileReport; onOpen: (target: string) => void }) {
  return (
    <>
      <Summary report={report} />
      {report.hints.length > 0 && <ul className="prof-hints">{report.hints.map((h, i) => <HintRow key={i} hint={h} onOpen={onOpen} />)}</ul>}
      <div className="prof-tables">
        <table data-testid="prof-elements">
          <thead><tr><th>{t("profile.element")}</th><th>{t("profile.share")}</th><th>{t("profile.self")}</th></tr></thead>
          <tbody>
            {report.elements.length === 0 && <tr><td colSpan={3} className="dim">{t("profile.noElements")}</td></tr>}
            {report.elements.slice(0, SHOWN_ROWS).map((e) => (
              <tr key={e.element}><td><button type="button" className="linkbtn" onClick={() => onOpen(e.element)}>{e.element}</button></td><td>{e.pct} %</td><td>{e.selfPct} %</td></tr>
            ))}
            {report.blocks.slice(0, SHOWN_ROWS).map((b) => (
              <tr key={`${b.element}|${b.block}`} className="dim"><td>{b.element} &gt; {b.block}</td><td>{b.pct} %</td><td /></tr>
            ))}
          </tbody>
        </table>
        <table data-testid="prof-hot">
          <thead><tr><th>{t("profile.hot", { thread: report.mainThread })}</th><th>{t("profile.share")}</th></tr></thead>
          <tbody>{report.hot.slice(0, SHOWN_ROWS).map((m) => <tr key={m.method}><td><code>{m.method}</code></td><td>{m.pct} %</td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}

function ThreadsView({ dump, onOpen }: { dump: StuckReport; onOpen: (target: string) => void }) {
  const threads = [...(dump.main ? [dump.main] : []), ...dump.modThreads];
  return (
    <div data-testid="prof-threads">
      <p>{t("profile.threadCount", { n: dump.threads })}</p>
      {dump.deadlock && <pre className="error-text">{t("profile.deadlock")}{"\n"}{dump.deadlock.join("\n")}</pre>}
      {threads.map((thread) => (
        <details key={thread.name} open={thread === dump.main}>
          <summary>
            <span className="eng">{thread.name}</span> <span className="dim">{thread.state}</span>
            {thread.origin && <button type="button" className="linkbtn" onClick={() => onOpen(thread.origin!.element)}>{thread.origin.element}{thread.origin.block ? ` > ${thread.origin.block}` : ""}</button>}
          </summary>
          <pre className="log">{thread.frames.map((f) => `${f.cls}.${f.method}${f.line ? `:${f.line}` : ""}`).join("\n")}</pre>
        </details>
      ))}
    </div>
  );
}

function CompareView({ comparison, onOpen }: { comparison: Comparison; onOpen: (target: string) => void }) {
  const change = (before: number, after: number) => (before ? `${Math.round(((after - before) / before) * 100)} %` : "");
  return (
    <div className="prof-tables" data-testid="prof-compare">
      <table>
        <thead><tr><th /><th>{comparison.before.at.slice(11, 19)}</th><th>{comparison.after.at.slice(11, 19)}</th><th /></tr></thead>
        <tbody>
          {comparison.numbers.map((n) => <tr key={n.id}><td>{t(`profile.number.${n.id}` as StringKey)}</td><td>{n.before}</td><td>{n.after}</td><td className="dim">{change(n.before, n.after)}</td></tr>)}
        </tbody>
      </table>
      <table>
        <thead><tr><th>{t("profile.element")}</th><th>{t("profile.before")}</th><th>{t("profile.after")}</th></tr></thead>
        <tbody>
          {comparison.elements.slice(0, SHOWN_ROWS).map((e) => (
            <tr key={e.element}><td><button type="button" className="linkbtn" onClick={() => onOpen(e.element)}>{e.element}</button></td><td>{e.before} %</td><td>{e.after} %</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Shown = { kind: "report"; report: ProfileReport } | { kind: "threads"; dump: StuckReport } | { kind: "compare"; comparison: Comparison };

/**
 * Profiler panel (Q384): measures a client or server this app runs with Java Flight Recorder (where its time goes, by
 * element and procedure block; tick and frame times; GC, heap, allocation, CPU), a thread dump of a stuck game, the saved
 * reports of out/profiles and the comparison of two, and the project's own hints before any run.
 */
export function ProfilerView({ dir, onOpen, onRunClient }: { dir: string; onOpen: (target: string) => void; onRunClient: () => void }) {
  const [targets, setTargets] = useState<ProfileTarget[]>([]);
  const [key, setKey] = useState("");
  const [seconds, setSeconds] = useState(settings.seconds[0]);
  const [reports, setReports] = useState<ReportEntry[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [hints, setHints] = useState<Hint[]>([]);
  const [shown, setShown] = useState<Shown>();
  const [busy, setBusy] = useState<"measure" | "threads">();
  const [error, setError] = useState<string>();

  const refresh = useCallback(() => void api.profileReports(dir).then(setReports), [dir]);
  useEffect(() => (refresh(), void api.profileHints(dir).then(setHints)), [dir, refresh]);
  useEffect(() => {
    const poll = () => void api.profileTargets().then((list) => (setTargets(list), setKey((k) => (list.some((x) => x.key === k) ? k : list[0]?.key ?? ""))));
    poll();
    const timer = setInterval(poll, 2500);
    return () => clearInterval(timer);
  }, []);

  const run = async (kind: "measure" | "threads") => {
    setBusy(kind);
    setError(undefined);
    try {
      if (kind === "measure") {
        setShown({ kind: "report", report: await api.profileMeasure(dir, key, seconds) });
        refresh();
      } else setShown({ kind: "threads", dump: await api.profileThreads(dir, key) });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(undefined);
    }
  };
  const open = async (file: string) => setShown({ kind: "report", report: await api.profileRead(dir, file) });
  const pick = (file: string) => setPicked((p) => (p.includes(file) ? p.filter((f) => f !== file) : [...p, file].slice(-2)));
  const compare = async () => {
    // Older first: the list is newest first.
    const [after, before] = reports.filter((r) => picked.includes(r.file)).map((r) => r.file);
    setShown({ kind: "compare", comparison: await api.profileCompare(dir, before, after) });
  };

  return (
    <div className="scn-view prof-view" data-testid="profiler">
      <aside className="scn-files">
        <h4>{t("profile.reports")}</h4>
        <ul>
          {reports.length === 0 && <li className="dim">{t("profile.noReports")}</li>}
          {reports.map((r) => (
            <li key={r.file} className="prof-report">
              <input type="checkbox" checked={picked.includes(r.file)} aria-label={t("profile.pick")} onChange={() => pick(r.file)} />
              <button type="button" data-testid="prof-report" onClick={() => void open(r.file)}>
                <span className="eng">{r.at.slice(5, 16).replace("T", " ")}</span>
                <span className="dim">{r.engine} {t(r.side === "server" ? "profile.server" : "profile.client")}</span>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="mbtn" data-testid="prof-compare-btn" disabled={picked.length !== 2} onClick={() => void compare()}>{t("profile.compare")}</button>
      </aside>
      <div className="scn-main">
        <div className="scn-bar">
          <select value={key} data-testid="prof-target" aria-label={t("profile.target")} disabled={!targets.length} onChange={(e) => setKey(e.target.value)}>
            {!targets.length && <option value="">{t("profile.nothingRuns")}</option>}
            {targets.map((target) => <option key={target.key} value={target.key}>{targetLabel(target)}</option>)}
          </select>
          <select value={seconds} aria-label={t("profile.seconds")} onChange={(e) => setSeconds(Number(e.target.value))}>
            {settings.seconds.map((s) => <option key={s} value={s}>{t("profile.secondsValue", { n: s })}</option>)}
          </select>
          <button type="button" className="mbtn" data-testid="prof-measure" disabled={!key || !!busy} onClick={() => void run("measure")}><Icon name="play" size={12} /><span>{t("profile.measure")}</span></button>
          <button type="button" className="mbtn" data-testid="prof-dump" disabled={!key || !!busy} onClick={() => void run("threads")}><Icon name="search" size={12} /><span>{t("profile.threads")}</span></button>
          <button type="button" className="linkbtn" data-testid="prof-run-client" onClick={onRunClient}>{t("profile.runClient")}</button>
        </div>
        <div className="scn-result prof-result">
          {busy === "measure" && <p className="scn-running">{t("profile.measuring", { n: seconds })}</p>}
          {error && <p className="error-text" data-testid="prof-error">{error}</p>}
          {!shown && !busy && (
            <>
              <p className="dim">{t("profile.intro")}</p>
              <h4>{t("profile.projectHints")}</h4>
              {hints.length ? <ul className="prof-hints">{hints.map((h, i) => <HintRow key={i} hint={h} onOpen={onOpen} />)}</ul> : <p className="dim">{t("profile.noHints")}</p>}
            </>
          )}
          {shown?.kind === "report" && <ReportView report={shown.report} onOpen={onOpen} />}
          {shown?.kind === "threads" && <ThreadsView dump={shown.dump} onOpen={onOpen} />}
          {shown?.kind === "compare" && <CompareView comparison={shown.comparison} onOpen={onOpen} />}
        </div>
      </div>
    </div>
  );
}
