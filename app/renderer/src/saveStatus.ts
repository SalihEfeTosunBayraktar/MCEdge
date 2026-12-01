import { useSyncExternalStore } from "react";

/** Number of editors with an unsaved change; the status bar shows "Saving..." while it is above zero. */
let pending = 0;
const listeners = new Set<() => void>();

export function beginSave(): () => void {
  pending++;
  listeners.forEach((l) => l());
  return () => {
    pending--;
    listeners.forEach((l) => l());
  };
}

export function useSaving(): boolean {
  return useSyncExternalStore(
    (listener) => (listeners.add(listener), () => listeners.delete(listener)),
    () => pending > 0,
  );
}

/** A save that failed (Q334): the reason from the main process and a way to try again. */
export interface SaveFailure {
  message: string;
  retry: () => void;
}
const failures = new Set<SaveFailure>();
let failure: SaveFailure | undefined;
const refresh = () => {
  failure = [...failures][0];
  listeners.forEach((l) => l());
};

/** Shows `f` in the status bar until the returned function is called (the save worked, or the view closed). */
export function reportSaveFailure(f: SaveFailure): () => void {
  failures.add(f);
  refresh();
  return () => (failures.delete(f), refresh());
}

export function useSaveFailure(): SaveFailure | undefined {
  return useSyncExternalStore(
    (listener) => (listeners.add(listener), () => listeners.delete(listener)),
    () => failure,
  );
}
