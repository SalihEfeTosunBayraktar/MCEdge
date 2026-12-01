import { useEffect, useState } from "react";
import type { LiveState } from "../../../shared/api.ts";

/** The windows the live views measure an agent's activity in: the highlight (20 s) and the agent being at work (60 s). */
const WINDOWS_MS = [20_000, 60_000];

/**
 * The clock of the live co-editing views (Q303). It does not tick: it moves on only when something that depends on it
 * flips (an entry leaves the 20 s or 60 s window, midnight for the day folders) or the live state changes, so an idle app
 * does not re-render. The old 5 s interval re-rendered the whole app at idle.
 */
export function useNow(live: LiveState): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const current = Date.now();
    setNow(current);
    const stamps = [...live.entries.map((e) => Date.parse(e.at)), ...(live.agent ? [Date.parse(live.agent.at)] : [])].filter((t) => Number.isFinite(t));
    const midnight = new Date(current);
    midnight.setHours(24, 0, 0, 0);
    const flips = [midnight.getTime(), ...stamps.flatMap((t) => WINDOWS_MS.map((w) => t + w + 1))].filter((t) => t > current);
    if (!flips.length) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(...flips) - current);
    return () => clearTimeout(timer);
  }, [live]);
  return now;
}
