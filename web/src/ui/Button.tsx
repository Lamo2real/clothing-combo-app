import { useRef, type ButtonHTMLAttributes, type MouseEvent } from "react";
import { Icon, type IconName } from "./icons";
import { PressLabel, Ring, Tick, usePressState } from "./press";

export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> & {
  /** May return a promise: the button then shows busy, then done, or an error when it rejects or answers false. */
  onClick?(event: MouseEvent<HTMLButtonElement>): unknown;
  /** Shows the button as working and ignores taps. */
  busy?: boolean;
};

/** A busy button stays focusable, so it ignores taps instead of being disabled. */
export function usePressed({ onClick, busy }: Pick<ButtonProps, "onClick" | "busy">) {
  const { state, run } = usePressState();
  const running = useRef(false);
  const shown = busy ? "busy" : state;
  return {
    shown,
    props: {
      "data-press": "",
      "data-press-state": shown === "idle" ? undefined : shown,
      "aria-busy": shown === "busy" || undefined,
      "aria-disabled": shown === "busy" || undefined,
      onClick(event: MouseEvent<HTMLButtonElement>) {
        // preventDefault so a busy submit button does not send its form again.
        if (busy || running.current) return event.preventDefault();
        const result = onClick?.(event);
        if (typeof (result as PromiseLike<unknown> | undefined)?.then !== "function") return;
        running.current = true;
        const over = () => void (running.current = false);
        void run(() => result).then(over, over);
      },
    },
  };
}

export function Button({ variant = "outlined", icon, busy, busyLabel, doneLabel, className = "", children, onClick, ...rest }: ButtonProps & {
  /** primary: the one main action on a screen. outlined (the default) is the filled secondary, with no outline. */
  variant?: "primary" | "outlined" | "quiet" | "danger";
  icon?: IconName;
  busyLabel?: string;
  doneLabel?: string;
}) {
  const { shown, props } = usePressed({ onClick, busy });
  return (
    <button type="button" {...rest} {...props} className={`btn btn--${variant} ${className}`}>
      <PressLabel state={shown} icon={icon && <Icon name={icon} size={20} />} busy={busyLabel} done={doneLabel}>
        {children}
      </PressLabel>
    </button>
  );
}

/** An icon on its own always has a spoken name. */
export function IconButton({ icon, label, filled, size, busy, className = "", onClick, ...rest }:
  ButtonProps & { icon: IconName; label: string; filled?: boolean; size?: number }) {
  const { shown, props } = usePressed({ onClick, busy });
  return (
    <button type="button" {...rest} {...props} className={`icon-btn ${className}`} aria-label={label} title={label}>
      {shown === "busy" ? <Ring /> : shown === "done" ? <Tick /> : <Icon name={icon} filled={filled} size={size} />}
    </button>
  );
}
