import type { ButtonHTMLAttributes } from "react";
import { Icon, type IconName } from "./icons";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** primary: the one main action on a screen. */
  variant?: "primary" | "outlined" | "quiet" | "danger";
  icon?: IconName;
  /** Shows the button as working and ignores taps. */
  busy?: boolean;
};

export function Button({ variant = "outlined", icon, busy, className = "", children, disabled, onClick, ...rest }: Props) {
  return (
    <button
      type="button"
      {...rest}
      data-press=""
      className={`btn btn--${variant} ${className}`}
      disabled={disabled}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      onClick={busy ? undefined : onClick}
    >
      {icon && <Icon name={icon} size={20} />}
      {children}
    </button>
  );
}

/** An icon on its own always has a spoken name. */
export function IconButton({ icon, label, filled, className = "", ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string; filled?: boolean }) {
  return (
    <button type="button" {...rest} data-press="" className={`icon-btn ${className}`} aria-label={label} title={label}>
      <Icon name={icon} filled={filled} />
    </button>
  );
}
