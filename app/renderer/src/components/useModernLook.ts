import { useSyncExternalStore } from "react";

/**
 * Whether the Modern look is on (Q431): the look is the `data-look` attribute of the root element (preferences.ts), so one
 * MutationObserver, shared by every icon, tells the icons when it changes; an icon re-renders only if the answer changed.
 */
const listeners = new Set<() => void>();
let observer: MutationObserver | undefined;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!observer) {
    observer = new MutationObserver(() => listeners.forEach((l) => l()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-look"] });
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      observer?.disconnect();
      observer = undefined;
    }
  };
}

const snapshot = () => document.documentElement.dataset.look === "modern";

export const useModernLook = (): boolean => useSyncExternalStore(subscribe, snapshot);
