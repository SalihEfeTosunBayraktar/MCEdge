import { useEffect, useState } from "react";
import { timelineAt, timelineLengths, type Timing, type TransitionState } from "../../../../src/elements/transitions.ts";
import { onAnimationTick } from "../textures/animatedTexture.ts";
import { t } from "../strings.ts";

/**
 * The show / hide timeline of a preview (Q228): appear | hold | disappear segments, a playhead, Play / Pause, a scrubber
 * and a loop switch, playing the element's transitions as the game does (src/elements/transitions.ts). Shared by the
 * bubble (Q216) and hologram (Q288) previews; `testid` prefixes the test ids of its controls.
 */

const TICK_MS = 50;

/** Where the playhead is: resting (the element shown as it stays), playing from `base` (clock ms), or scrubbed to `age` ticks. */
type Run = { mode: "idle" } | { mode: "play"; base: number } | { mode: "scrub"; age: number };

export interface TransitionTimeline {
  /** Ticks since the element appeared on the timeline, undefined while resting. */
  age: number | undefined;
  phase: "appear" | "hold" | "disappear" | "gone";
  state: TransitionState;
  /** The animation clock (ms), for images that play while the preview shows. */
  now: number;
  view: React.ReactNode;
}

export function useTransitionTimeline(own: Timing, testid: string): TransitionTimeline {
  const [run, setRun] = useState<Run>({ mode: "idle" });
  const [loop, setLoop] = useState(false);
  const [now, setNow] = useState(() => performance.now());
  const lengths = timelineLengths(own);
  // The timeline the preview plays: an active time of 0 (until cleared) holds for a nominal while.
  const timing: Timing = { ...own, active: lengths.appear + lengths.hold };
  const age = run.mode === "play" ? (now - run.base) / TICK_MS : run.mode === "scrub" ? run.age : undefined;
  const timeline = age === undefined ? { phase: "hold" as const, state: { alpha: 1, scale: 1, offset: 0 } } : timelineAt(timing, age);

  useEffect(() => onAnimationTick(setNow), []);
  // At the end of the timeline: start again (loop) or rest.
  useEffect(() => {
    if (run.mode !== "play" || age === undefined || age < lengths.total) return;
    setRun(loop ? { mode: "play", base: run.base + lengths.total * TICK_MS } : { mode: "idle" });
  }, [now]);

  const playing = run.mode === "play";
  const phaseName = { appear: t("bubble.timeline.appear"), hold: t("bubble.timeline.hold"), disappear: t("bubble.timeline.disappear"), gone: t("bubble.timeline.gone") }[timeline.phase];
  const shownAge = age === undefined ? lengths.appear : Math.min(age, lengths.total);
  const view = (
    <div className="bubbletimeline" data-testid={`${testid}-timeline`} data-phase={age === undefined ? "idle" : timeline.phase} data-age={shownAge.toFixed(2)} data-lengths={JSON.stringify(lengths)}>
      <div className="tlbar" aria-hidden="true">
        {(["appear", "hold", "disappear"] as const).map((part) => (
          <span key={part} className={`tlseg ${part}${timeline.phase === part && age !== undefined ? " on" : ""}`} style={{ flexGrow: Math.max(lengths[part], lengths.total * 0.04) }}>{t(`bubble.timeline.${part}`)}</span>
        ))}
        <i className="tlhead" style={{ left: `${(shownAge / Math.max(1, lengths.total)) * 100}%` }} />
      </div>
      <div className="tlcontrols">
        <button type="button" className="abtn" data-testid={`${testid}-play`} onClick={() => (playing ? setRun({ mode: "scrub", age: Math.min(age ?? 0, lengths.total) }) : setRun({ mode: "play", base: performance.now() }))}>
          {playing ? t("bubble.timeline.pause") : t("bubble.timeline.play")}
        </button>
        <input type="range" data-testid={`${testid}-scrub`} aria-label={t("bubble.timeline.scrub")} min={0} max={lengths.total} step={0.5} value={shownAge}
          onChange={(e) => setRun({ mode: "scrub", age: Number(e.target.value) })} />
        <label className="check"><input type="checkbox" data-testid={`${testid}-loop`} checked={loop} onChange={(e) => setLoop(e.target.checked)} />{t("bubble.timeline.loop")}</label>
      </div>
      <p className="fhelp" data-testid={`${testid}-timeline-text`}>{t("bubble.timeline.summary", { phase: phaseName, age: shownAge.toFixed(1), appear: lengths.appear, hold: lengths.hold, disappear: lengths.disappear })}</p>
    </div>
  );
  return { age, phase: timeline.phase, state: timeline.state, now, view };
}
