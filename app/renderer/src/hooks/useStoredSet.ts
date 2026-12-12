import { useRef, useState } from "react";

/**
 * A set of names (the expanded folders of a list) kept in localStorage on this machine; unavailable storage just does not keep it.
 * The setter takes the new set or a function of the latest one, so several changes in one event (all folders opened at once) add up.
 */
export function useStoredSet(name: string): [ReadonlySet<string>, (next: Set<string> | ((was: ReadonlySet<string>) => Set<string>)) => void] {
  const key = `mcedge.ui.${name}`;
  const read = (): Set<string> => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
      return new Set(Array.isArray(saved) ? saved.filter((v): v is string => typeof v === "string") : []);
    } catch {
      return new Set();
    }
  };
  // The key names the project, so a change of project reads that project's set.
  const [state, setState] = useState<{ key: string; value: Set<string> }>(() => ({ key, value: read() }));
  const latest = useRef(state);
  if (state.key === key) latest.current = state;
  else if (latest.current.key !== key) latest.current = { key, value: read() };
  return [latest.current.value, (next) => {
    const value = typeof next === "function" ? next(latest.current.value) : next;
    latest.current = { key, value };
    setState(latest.current);
    try {
      localStorage.setItem(key, JSON.stringify([...value]));
    } catch { /* not kept */ }
  }];
}
