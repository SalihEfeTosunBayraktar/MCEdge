import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { usePerformance } from "../preferences.ts";

/**
 * Element tile pictures of JSON models (KUYRUK 176): the model as the inventory shows it (its "gui" display, else a
 * block's), rendered once by one shared offscreen renderer into a small PNG and kept in memory, so a long element
 * list holds plain images, not a WebGL canvas per tile. A change under models/ or textures/ of the project drops its
 * pictures, and the tiles render them again.
 */

const cache = new Map<string, string>();
const listeners = new Set<() => void>();
/** Renders run one at a time on the shared renderer. */
let queue: Promise<unknown> = Promise.resolve();
/** Projects whose file changes the tiles already listen to. */
const watched = new Set<string>();

/** Drops a project's cached pictures, so its tiles render them again. */
export function invalidateThumbnails(dir: string): void {
  for (const key of [...cache.keys()]) if (key.startsWith(`${dir}|`)) cache.delete(key);
  listeners.forEach((l) => l());
}

/** Pictures rendered so far, for tests: window.mcedgeThumbnails.renders. */
const counter = { renders: 0 };
(globalThis as unknown as { mcedgeThumbnails: typeof counter }).mcedgeThumbnails = counter;

/**
 * Loads the picture renderer (three.js) while the welcome list is idle, so opening a project does not wait for it (Q339).
 * Skipped with 3D off; the import is shared with the first render.
 */
export function prefetchThumbnailRenderer(): void {
  const load = () => void import("./modelThumbnailRender.ts").catch(() => {});
  if ("requestIdleCallback" in window) window.requestIdleCallback(load, { timeout: 500 });
  else setTimeout(load, 50);
}

async function render(dir: string, modId: string, model: string, textures: string[], overrides: Record<string, string>): Promise<string> {
  // three.js loads with the first picture, not with the app.
  const { renderThumbnail } = await import("./modelThumbnailRender.ts");
  const url = await renderThumbnail(dir, modId, model, textures, overrides);
  if (url) counter.renders++;
  return url;
}

/**
 * The picture of a JSON model for a tile, or undefined while it renders (or when the model has no elements or
 * cannot be read): the tile shows its texture meanwhile.
 */
export function useModelThumbnail(dir: string, modId: string, model: string | undefined, textures: string[], overrides: Record<string, string> = {}): string | undefined {
  // Light mode with 3D off: no renderer, the tile keeps its texture (Q250).
  const key = model && usePerformance().render3d ? `${dir}|${model}|${JSON.stringify(overrides)}` : "";
  const [url, setUrl] = useState(key ? cache.get(key) : undefined);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    const listener = () => setRev((n) => n + 1);
    listeners.add(listener);
    if (!watched.has(dir)) {
      watched.add(dir);
      api.onFsChange((change) => {
        if (change.dir === dir && change.paths.some((p) => p.startsWith("models/") || p.startsWith("textures/"))) invalidateThumbnails(dir);
      });
    }
    return () => void listeners.delete(listener);
  }, [dir]);
  useEffect(() => {
    if (!key || !model) return setUrl(undefined);
    const known = cache.get(key);
    if (known !== undefined) return setUrl(known || undefined);
    let live = true;
    const job = queue.then(() => (cache.has(key) ? cache.get(key)! : render(dir, modId, model, textures, overrides)))
      .catch(() => "");
    queue = job;
    void job.then((made) => {
      cache.set(key, made);
      if (live) setUrl(made || undefined);
    });
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, rev]);
  return url;
}
