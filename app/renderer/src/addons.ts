import { useEffect, useState } from "react";
import type { AddonsState } from "../../../src/addons/manager.ts";
import { api } from "./api.ts";

/**
 * The add-ons and the slots they provide now (Q291), kept current by the main process's add-on events: a slot's UI is
 * shown only while it is listed here. `progress` holds the latest download progress per add-on id.
 */
export function useAddons(): { state?: AddonsState; progress: Record<string, { received: number; total: number }> } {
  const [state, setState] = useState<AddonsState>();
  const [progress, setProgress] = useState<Record<string, { received: number; total: number }>>({});
  useEffect(() => {
    let live = true;
    const load = () => void api.addons().then((next) => live && setState(next));
    load();
    const off = api.onAddonEvent((event) => {
      if (event.type === "changed") load();
      else setProgress((p) => ({ ...p, [event.id]: { received: event.received, total: event.total } }));
    });
    return () => (live = false, off());
  }, []);
  return { state, progress };
}
