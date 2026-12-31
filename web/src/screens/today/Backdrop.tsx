// Two layers, so that one tone cross-fades into the next by opacity alone.
import { useState, type CSSProperties } from "react";
import type { Tone } from "./tone";

const paint = (t: Tone) => ({ "--base": t.base, "--patch": t.patch }) as CSSProperties;

export function Backdrop({ tone }: { tone: Tone }) {
  const [at, setAt] = useState({ n: 0, tone, under: tone });
  if (at.tone.base !== tone.base || at.tone.patch !== tone.patch) setAt({ n: at.n + 1, tone, under: at.tone });
  return (
    <div className="backdrop" aria-hidden="true">
      <div className="backdrop__tone" style={paint(at.under)} />
      <div key={at.n} className={`backdrop__tone${at.n ? " backdrop__tone--new" : ""}`} style={paint(at.tone)} />
    </div>
  );
}
