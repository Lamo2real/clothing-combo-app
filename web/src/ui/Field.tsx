import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { Row } from "./Row";

export function Field({ label, error, hint, trailing, ...input }: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string;
  hint?: string;
  /** A control inside the end of the field, such as show password. */
  trailing?: ReactNode;
}) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className={`field${error ? " field--error" : ""}`}>
      <label htmlFor={id}>{label}</label>
      <div className="field__box">
        <input id={id} aria-invalid={error ? true : undefined} aria-describedby={note ? `${id}-note` : undefined} {...input} />
        {trailing}
      </div>
      {note && <p id={`${id}-note`} className="field__note" role={error ? "alert" : undefined}>{note}</p>}
    </div>
  );
}

export function Switch({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange(checked: boolean): unknown; hint?: string }) {
  return <Row label={label} hint={hint} checked={checked} onChange={onChange} />;
}

/** A filter or a choice that can be switched on and off. */
export function Chip({ pressed, onClick, children }: { pressed?: boolean; onClick?(): void; children: ReactNode }) {
  return (
    <button type="button" data-press="" className="chip" aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  );
}
