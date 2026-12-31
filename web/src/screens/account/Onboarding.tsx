// Two short steps for someone new, both skippable: a style, then the first photos.
import { useEffect, useRef, useState } from "react";
import { navigate } from "../../app/nav";
import { store, useStore } from "../../data/store";
import type { StyleId } from "../../shared/api";
import { Button } from "../../ui/Button";
import { STYLES } from "./styles";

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
    <div className="screen screen--narrow acct-intro">
      <p className="acct-intro__steps">
        <span className="visually-hidden">Step {step} of 2</span>
        <span aria-hidden="true" />
        <span aria-hidden="true" className={step === 2 ? undefined : "is-ahead"} />
      </p>
      <h1 key={step} ref={heading} tabIndex={-1} className="screen-title">{step === 1 ? "Pick your style" : "Add your clothes"}</h1>
      {step === 1 ? (
        <>
          <fieldset className="acct-styles">
            <legend className="visually-hidden">Style</legend>
            {STYLES.map((s) => (
              <label key={s.id} className="acct-styles__row" data-press="">
                <span className="acct-styles__art" aria-hidden="true">
                  {s.colours.map((c) => <span key={c} style={{ background: c }} />)}
                </span>
                <span className="acct-styles__words">
                  <span className="name">{s.name}</span>
                  <span className="meta">{s.text}</span>
                </span>
                <input type="radio" name="style" value={s.id} checked={style === s.id} onChange={() => setStyle(s.id)} />
              </label>
            ))}
          </fieldset>
          <div className="acct-intro__foot">
            <Button variant="primary" onClick={next}>Continue</Button>
            <Button variant="quiet" onClick={() => setStep(2)}>Skip for now</Button>
          </div>
        </>
      ) : (
        <>
          <div className="acct-intro__art">
            <p>Start with a top, trousers and shoes</p>
            <p className="meta">One piece at a time, flat, in daylight</p>
            <p className="meta">We fill in type and colour; you check them</p>
          </div>
          <div className="acct-intro__foot">
            <Button variant="primary" onClick={() => finish("/add")}>Add photos</Button>
            <Button variant="quiet" onClick={() => finish("/")}>Not now</Button>
          </div>
        </>
      )}
    </div>
  );
}
