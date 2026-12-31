// The main action: it dips like every button and the tick draws itself once the outfit is worn.
import { useEffect, useRef, useState } from "react";
import { failed as buzz, haptic } from "./feedback";
import { Ring, Tick, usePressState } from "./press";

export function WearButton({ wearing, onClick, failed, label = "Wear today", doneLabel = "Wearing today" }: {
  wearing: boolean;
  /** May return a promise: a ring while it runs, a nudge when it rejects or answers false. */
  onClick(): unknown;
  /** The save was refused: the button nudges. Say why next to it. */
  failed?: boolean;
  label?: string;
  doneLabel?: string;
}) {
  // Counts real taps, so the tick never draws just because the screen opened on a worn outfit.
  const [taps, setTaps] = useState(0);
  const { state, run } = usePressState();
  const running = useRef(false);
  useEffect(() => {
    if (failed) buzz();
  }, [failed]);
  const shown = failed ? "error" : state;
  // "Wearing" shows only once the work really succeeded.
  const on = wearing && state !== "busy" && state !== "error";
  return (
    <button
      type="button"
      data-press="strong"
      data-press-state={shown === "idle" ? undefined : shown}
      aria-busy={state === "busy" || undefined}
      aria-disabled={state === "busy" || undefined}
      className={`btn btn--primary wear${on ? " wear--on" : ""}`}
      onClick={() => {
        if (running.current) return;
        if (!wearing) setTaps((n) => n + 1);
        const result = onClick();
        if (typeof (result as PromiseLike<unknown> | undefined)?.then === "function") {
          running.current = true;
          const over = () => void (running.current = false);
          void run(() => result).then(over, over);
        } else if (!wearing) haptic("success");
      }}
    >
      <span className="wear__label" aria-hidden={on}>
        {state === "busy" && <span className="press-beside"><Ring /></span>}
        {label}
      </span>
      <span className="wear__label wear__label--done" aria-hidden={!on}>
        <span className="wear__tick"><Tick key={`${taps}-${on}`} draw={taps > 0 && on} /></span>
        {doneLabel}
      </span>
    </button>
  );
}

/** Warm light behind the mannequin, once per change of `play`: the sun catching him. */
export function SunGlow({ play }: { play: number }) {
  return play > 0 ? <span key={play} className="sun-glow" aria-hidden="true" /> : null;
}
