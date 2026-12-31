// A row that shows the value; the device's own list of options lies over it unseen.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icons";

export function Choice({ label, value, onChange, children, swatch }: {
  label: string;
  value: string;
  onChange(value: string): void;
  /** The <option>s. */
  children: ReactNode;
  swatch?: string;
}) {
  const select = useRef<HTMLSelectElement>(null);
  const [shown, setShown] = useState("");
  useLayoutEffect(() => setShown(select.current!.selectedOptions[0]?.textContent ?? ""), [value, children]);
  return (
    <div className="row row--pick">
      <span className="row__text" aria-hidden="true">{label}</span>
      {swatch && <span className="dot" style={{ background: swatch }} aria-hidden="true" />}
      <span className="row__value" aria-hidden="true">{shown}</span>
      <span className="row__end"><Icon name="next" size={20} /></span>
      <select ref={select} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>
    </div>
  );
}
