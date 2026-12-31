// The signature moment: the button dips, a band of warm light crosses it and the tick arrives.
import { useState } from "react";
import { haptic, successSound } from "./feedback";
import { Icon } from "./icons";

export function WearButton({ wearing, onClick, failed, label = "Wear today", doneLabel = "Wearing today" }: {
  wearing: boolean;
  onClick(): void;
  /** The save was refused: the button shakes. Say why next to it. */
  failed?: boolean;
  label?: string;
  doneLabel?: string;
}) {
  // Counts real taps, so the light never plays just because the screen opened on a worn outfit.
  const [taps, setTaps] = useState(0);
  return (
    <button
      type="button"
      data-press=""
      data-sound="off"
      className={`btn btn--primary wear${wearing ? " wear--on" : ""}${failed ? " shake" : ""}`}
      onClick={() => {
        if (!wearing) {
          setTaps((n) => n + 1);
          successSound();
          haptic("wear");
        }
        onClick();
      }}
    >
      {taps > 0 && <span key={taps} className="wear__light" aria-hidden="true" />}
      <span className="wear__label" aria-hidden={wearing}>{label}</span>
      <span className="wear__label wear__label--done" aria-hidden={!wearing}>
        <span className="wear__tick"><Icon name="check" size={20} /></span>
        {doneLabel}
      </span>
    </button>
  );
}

/** Warm light behind the mannequin, once per change of `play`: the sun catching him. */
export function SunGlow({ play }: { play: number }) {
  return play > 0 ? <span key={play} className="sun-glow" aria-hidden="true" /> : null;
}
