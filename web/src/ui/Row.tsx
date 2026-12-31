// A line in a list: icon, label, then a value and a chevron or a switch. What it does decides what it is.
import type { ReactNode } from "react";
import { usePressed, type ButtonProps } from "./Button";
import { Icon, type IconName } from "./icons";
import { Ring, Tick } from "./press";

export type RowProps = Omit<ButtonProps, "value" | "onChange"> & {
  icon?: IconName;
  label: ReactNode;
  value?: ReactNode;
  /** A second, small line under the label. */
  hint?: ReactNode;
  /** Given: the row is a switch, and onChange hears the new setting. */
  checked?: boolean;
  onChange?(checked: boolean): unknown;
  /** The row is a link. */
  href?: string;
  danger?: boolean;
  /** Shown by default when the row opens something. */
  chevron?: boolean;
};

export function Row({ icon, label, value, hint, checked, onChange, href, danger, chevron, onClick, busy, className = "", ...rest }: RowProps) {
  const toggles = checked !== undefined;
  const { shown, props } = usePressed({ onClick: toggles ? () => onChange?.(!checked) : onClick, busy });
  // A switch shows its result itself.
  const mark = toggles ? null : shown === "busy" ? <Ring /> : shown === "done" ? <Tick /> : null;
  const inside = (
    <>
      {icon && <Icon name={icon} />}
      <span className="row__text">
        {label}
        {hint && <span className="row__hint">{hint}</span>}
      </span>
      {value !== undefined && <span className="row__value">{value}</span>}
      {toggles ? <span className="switch__track" aria-hidden="true"><span className="switch__thumb" /></span>
        : mark ?? (chevron ?? (!!(onClick || href) && !danger) ? <span className="row__end"><Icon name="next" size={20} /></span> : null)}
    </>
  );
  const kind = `row${danger ? " row--danger" : ""} ${className}`;
  if (href !== undefined) return <a href={href} className={kind} data-press="" onClick={onClick as never}>{inside}</a>;
  if (!toggles && !onClick) return <div className={kind}>{inside}</div>;
  return (
    <button type="button" {...rest} {...props} {...(toggles ? { role: "switch", "aria-checked": checked } : {})} className={kind}>
      {inside}
    </button>
  );
}

/** Rows that belong together, under a small muted heading. */
export function Rows({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="rows" aria-label={title}>
      {title && <h2 className="rows__title">{title}</h2>}
      {children}
    </section>
  );
}
