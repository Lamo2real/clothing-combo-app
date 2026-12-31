// Three short steps for someone new: a style, how photos work, then the camera.
import { useEffect, useRef, useState } from "react";
import { navigate } from "../../app/nav";
import { store, useStore } from "../../data/store";
import type { StyleId } from "../../shared/api";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/icons";
import { STYLES } from "./styles";

const STEPS = [
  { icon: "sun", title: "Lay it flat in daylight", text: "One piece at a time, on a plain floor or bed." },
  { icon: "check", title: "Check what we found", text: "Type and colour are filled in for you. Correct anything that is wrong." },
  { icon: "today", title: "Get dressed", text: "Start with a top, trousers and shoes. Today shows an outfit." },
] as const;

export function Onboarding() {
  const saved = useStore((s) => s.me.style);
  const [style, setStyle] = useState<StyleId>(saved ?? "old-money");
  const [step, setStep] = useState<1 | 2>(1);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (step === 2) heading.current?.focus();
  }, [step]);

  const finish = (to: "/add" | "/") => {
    // First, or the app would send the unfinished user straight back here.
    void store.finishOnboarding();
    navigate(to);
  };
  const next = () => {
    void store.setStyle(style);
    setStep(2);
    scrollTo(0, 0);
  };

  return (
    <div className="screen screen--narrow">
      <header className="screen__head">
        <p className="caption">Step {step} of 2</p>
        <h1 key={step} ref={heading} tabIndex={-1} className="display">{step === 1 ? "Pick your style" : "How it works"}</h1>
      </header>
      {step === 1 ? (
        <>
          <fieldset className="acct-styles">
            <legend className="visually-hidden">Style</legend>
            {STYLES.map((s) => (
              <label key={s.id} className="acct-styles__card">
                <input type="radio" name="style" value={s.id} checked={style === s.id} onChange={() => setStyle(s.id)} />
                <span className="acct-styles__swatches" aria-hidden="true">
                  {s.colours.map((c) => <span key={c} style={{ background: c }} />)}
                </span>
                <span className="acct-styles__name title">{s.name}</span>
                <span className="secondary">{s.text}</span>
                <span className="acct-styles__tick" aria-hidden="true"><Icon name="check" size={18} /></span>
              </label>
            ))}
          </fieldset>
          <Button variant="primary" onClick={next}>Continue</Button>
          <Button variant="quiet" onClick={() => setStep(2)}>Skip for now</Button>
        </>
      ) : (
        <>
          <ul className="acct-how">
            {STEPS.map((s) => (
              <li key={s.title}>
                <Icon name={s.icon} size={28} />
                <div>
                  <h2>{s.title}</h2>
                  <p className="secondary">{s.text}</p>
                </div>
              </li>
            ))}
          </ul>
          <Button variant="primary" icon="camera" onClick={() => finish("/add")}>Open the camera</Button>
          <Button variant="quiet" onClick={() => finish("/")}>Not now</Button>
        </>
      )}
    </div>
  );
}
