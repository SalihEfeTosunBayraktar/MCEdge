import { useEffect, useRef, useState } from "react";
import type { MergeResult } from "../live/merge.ts";
import { same } from "../live/merge.ts";
import { onFlush } from "../leaving.ts";
import { reason } from "../ipcError.ts";
import { beginSave, reportSaveFailure } from "../saveStatus.ts";

const SAVE_DELAY_MS = 400;

/**
 * Local editable copy of `source` that is written back with `save` shortly after the last change.
 * A change still waiting when the editor closes, or when the window closes or the project is left, is saved right
 * away. Returns the draft, a setter, whether a save is pending, and `replace`, which swaps the draft without saving
 * (the new value is already on disk, e.g. an outside change merged in) and drops a save that was still waiting.
 *
 * A save that throws (the main process says why) does not stay "Saving...": the change stays waiting, the status bar
 * shows the reason with Retry (Q334), and the next change, Retry or closing the editor tries again.
 *
 * With `merge`, the draft follows `source` (Q332): an outside change (an agent over MCP) is merged into it, so the
 * user's edits not saved yet stay and the agent's arrive; `save` then gets the source the draft started from as
 * `base`, so the main process can merge an outside write it meets that this view has not seen yet.
 */
export function useAutosave<T>(
  source: T,
  save: (value: T, base: T) => Promise<void>,
  merge?: (base: T, mine: T, theirs: T) => MergeResult<T>,
): [T, (next: T) => void, boolean, (next: T) => void] {
  const [draft, setDraft] = useState(source);
  const [pending, setPending] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const unsaved = useRef<{ value: T } | undefined>(undefined);
  const inflight = useRef<Promise<void>>(undefined);
  const saveRef = useRef(save);
  saveRef.current = save;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  /** The source the draft was last in step with. */
  const base = useRef(source);

  const [failure, setFailure] = useState<string>();

  const run = (value: T) => {
    const saving = saveRef.current(value, base.current);
    inflight.current = saving;
    return saving;
  };
  /**
   * Saves `value`; a failure keeps it waiting (unless a newer change is) and is shown instead of "Saving...".
   * True when nothing is left waiting that this save should keep "Saving..." on for.
   */
  const attempt = async (value: T): Promise<boolean> => {
    try {
      await run(value);
      setFailure(undefined);
      return !unsaved.current;
    } catch (e) {
      if (!unsaved.current) unsaved.current = { value };
      setFailure(reason(e));
      return true;
    }
  };
  const retry = () => {
    clearTimeout(timer.current);
    const waiting = unsaved.current;
    if (!waiting) return setFailure(undefined);
    unsaved.current = undefined;
    setPending(true);
    void attempt(waiting.value).then((idle) => idle && setPending(false));
  };
  const retryRef = useRef(retry);
  retryRef.current = retry;
  useEffect(() => (pending ? beginSave() : undefined), [pending]);
  useEffect(() => (failure === undefined ? undefined : reportSaveFailure({ message: failure, retry: () => retryRef.current() })), [failure]);
  useEffect(() => () => {
    clearTimeout(timer.current);
    if (unsaved.current) run(unsaved.current.value).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Closing the window or leaving the project writes what is waiting now.
  useEffect(() => onFlush(async () => {
    clearTimeout(timer.current);
    const waiting = unsaved.current;
    unsaved.current = undefined;
    if (waiting) await attempt(waiting.value);
    else await inflight.current?.catch(() => undefined);
    setPending(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);

  const update = (next: T) => {
    setDraft(next);
    draftRef.current = next;
    setPending(true);
    unsaved.current = { value: next };
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const waiting = unsaved.current;
      unsaved.current = undefined;
      // A change made while this save was on its way has its own timer and keeps "Saving..." on.
      if (!waiting || (await attempt(waiting.value))) setPending(false);
    }, SAVE_DELAY_MS);
  };
  const replace = (next: T) => {
    clearTimeout(timer.current);
    unsaved.current = undefined;
    setPending(false);
    setDraft(next);
    draftRef.current = next;
    base.current = next;
  };

  useEffect(() => {
    if (!merge || same(source, base.current)) return;
    const result = merge(base.current, draftRef.current, source);
    base.current = source;
    if (same(result.value, source)) return replace(result.value);
    // The user's edits not on disk yet: a waiting save writes the merged copy; one on its way merges on disk.
    if (unsaved.current) update(result.value);
    else (setDraft(result.value), (draftRef.current = result.value));
    // Runs when the snapshot brings a new version of the source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);
  return [draft, update, pending, replace];
}
