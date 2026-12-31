import { useId, type InputHTMLAttributes, type ReactNode } from "react";

export function Field({ label, error, hint, ...input }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; hint?: string }) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className={`field${error ? " field--error" : ""}`}>
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={note ? `${id}-note` : undefined} {...input} />
      {note && <p id={`${id}-note`} className="field__note" role={error ? "alert" : undefined}>{note}</p>}
    </div>
  );
}

export function Switch({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange(checked: boolean): void; hint?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="switch" onClick={() => onChange(!checked)}>
      <span className="switch__text">
        {label}
        {hint && <span className="switch__hint">{hint}</span>}
      </span>
      <span className="switch__track" aria-hidden="true"><span className="switch__thumb" /></span>
    </button>
  );
}

/** A filter or a choice that can be switched on and off. */
export function Chip({ pressed, onClick, children }: { pressed?: boolean; onClick?(): void; children: ReactNode }) {
  return (
    <button type="button" data-press="" className="chip" aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  );
}
