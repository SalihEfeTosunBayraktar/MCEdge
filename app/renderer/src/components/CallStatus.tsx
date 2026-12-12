export type CallState = "running" | "done" | "read" | "failed";

/** One 14 px status icon of an agent call (Q428): a turning arc while it runs, a check, a cross, or an eye for a read. */
export function CallStatus({ state, label }: { state: CallState; label: string }) {
  return (
    <svg className={`callstatus ${state}`} width={14} height={14} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="square" role="img" aria-label={label} data-state={state}>
      {state === "running" && <path className="spin" d="M8 2.5a5.5 5.5 0 1 1-5.5 5.5" />}
      {state === "done" && <path d="M3 8.5l3.2 3.2L13 4.8" />}
      {state === "failed" && <path d="M4 4l8 8M12 4l-8 8" />}
      {state === "read" && <><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" /><circle cx={8} cy={8} r={1.8} /></>}
    </svg>
  );
}
