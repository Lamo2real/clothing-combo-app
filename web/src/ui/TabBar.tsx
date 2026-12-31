// The phone's bar (icons only) and the computer's rail (icons and words).
import type { MouseEvent } from "react";
import { Icon, type IconName } from "./icons";

export interface Tab { href: string; label: string; icon: IconName }

export function TabBar({ tabs, current, vertical = false, onSelect, onIntent }: {
  tabs: readonly Tab[];
  current: string;
  /** The desktop rail. */
  vertical?: boolean;
  onSelect(href: string): void;
  /** A finger or pointer is on a tab: the moment to fetch what it opens. */
  onIntent?(href: string): void;
}) {
  const open = (href: string) => (e: MouseEvent) => {
    // Leave "open in a new tab" to the browser.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onSelect(href);
  };
  return (
    <nav className={vertical ? "nav nav--rail" : "nav"} aria-label="Main">
      <div className="nav__list">
        {tabs.map((t) => (
          <a
            key={t.href}
            href={t.href}
            className="nav__tab"
            aria-current={t.href === current ? "page" : undefined}
            aria-label={vertical ? undefined : t.label}
            title={vertical ? undefined : t.label}
            onClick={open(t.href)}
            onPointerDown={() => onIntent?.(t.href)}
          >
            <Icon name={t.icon} filled={t.href === current} />
            {vertical && <span>{t.label}</span>}
          </a>
        ))}
      </div>
    </nav>
  );
}
