// The button that sends a form. The work starts in onSubmit, not in the button's onClick, so the form drives the shared
// feedback: ring while it is sent, then a tick or a nudge.
import type { ButtonHTMLAttributes } from "react";
import { PressLabel, type PressState } from "../../ui/press";

export function Submit({ state, variant = "primary", children, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { state: PressState; variant?: "primary" | "danger" }) {
  return (
    <button {...rest} type="submit" className={`btn btn--${variant}`} data-press=""
      data-press-state={state === "idle" ? undefined : state} aria-busy={state === "busy" || undefined}
      aria-disabled={state === "busy" || undefined}>
      <PressLabel state={state}>{children}</PressLabel>
    </button>
  );
}
