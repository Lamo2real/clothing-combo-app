// The segmented control, the phone's bar (icons only) and the desktop rail (icons and words): one indicator slides to
// whatever is chosen.
import { useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent } from "react";
import { Icon, type IconName } from "./icons";
import { jump, spring } from "./motion";

/** The indicator is one segment wide (or tall), so moving it is a translate by whole multiples of itself. */
function useSlide(index: number, vertical: boolean) {
  const ref = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const to = vertical ? { xp: 0, yp: Math.max(0, index) * 100 } : { xp: Math.max(0, index) * 100, yp: 0 };
    if (placed.current) void spring(el, to);
    else jump(el, to);
    placed.current = true;
  }, [index, vertical]);
  return ref;
}

export function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange(value: T): void;
}) {
  const index = options.findIndex((o) => o.value === value);
  const indicator = useSlide(index, false);
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    const to = (index + by + options.length) % options.length;
    onChange(options[to]!.value);
    e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]")[to]?.focus();
  };
  return (
    <div className="segmented" role="radiogroup" aria-label={label} onKeyDown={keys}>
      <span ref={indicator} className="segmented__indicator" style={{ width: `calc((100% - 8px) / ${options.length})` }} aria-hidden="true" />
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={i === Math.max(0, index) ? 0 : -1}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export interface Tab { href: string; label: string; icon: IconName }

export function TabBar({ tabs, current, vertical = false, onSelect }: {
  tabs: readonly Tab[];
  current: string;
  /** The desktop rail. */
  vertical?: boolean;
  onSelect(href: string): void;
}) {
  const index = tabs.findIndex((t) => t.href === current);
  const indicator = useSlide(index, vertical);
  const open = (href: string) => (e: MouseEvent) => {
    // Leave "open in a new tab" to the browser.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onSelect(href);
  };
  return (
    <nav className={vertical ? "tabs tabs--rail" : "tabs"} aria-label="Main">
      <div className="tabs__list">
        <span
          ref={indicator}
          className="tabs__indicator"
          style={vertical ? undefined : { width: `${100 / tabs.length}%` }}
          hidden={index < 0}
          aria-hidden="true"
        />
        {tabs.map((t) => (
          <a
            key={t.href}
            href={t.href}
            className="tabs__tab"
            aria-current={t.href === current ? "page" : undefined}
            aria-label={vertical ? undefined : t.label}
            title={vertical ? undefined : t.label}
            onClick={open(t.href)}
          >
            <Icon name={t.icon} size={vertical ? 24 : 28} />
            {vertical && <span>{t.label}</span>}
          </a>
        ))}
      </div>
    </nav>
  );
}
