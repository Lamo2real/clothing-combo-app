// A dialog: a sheet from the bottom on phones, a centred card on wide screens. It can be dragged down, closed with
// Escape or a tap outside, keeps focus inside and gives it back afterwards.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IconButton } from "./Button";
import { jump, reducedMotion, spring } from "./motion";

const FOCUSABLE = "button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";
/** The open dialogs, the top one last. */
const stack: HTMLElement[] = [];

export function trapTab(e: { key: string; shiftKey: boolean; preventDefault(): void }, box: HTMLElement): void {
  if (e.key !== "Tab") return;
  const all = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const first = all[0], last = all[all.length - 1];
  if (!first || !last) return e.preventDefault();
  const at = document.activeElement;
  if (e.shiftKey && (at === first || at === box || !box.contains(at))) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (at === last || !box.contains(at))) {
    e.preventDefault();
    first.focus();
  }
}

export interface SheetProps {
  open: boolean;
  onClose(): void;
  title: string;
  children?: ReactNode;
}

export function Sheet(props: SheetProps) {
  const [mounted, setMounted] = useState(props.open);
  if (props.open && !mounted) setMounted(true);
  return mounted ? createPortal(<Panel {...props} onGone={() => setMounted(false)} />, document.body) : null;
}

function Panel({ open, onClose, onGone, title, children }: SheetProps & { onGone(): void }) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; at: number; dy: number } | null>(null);
  const openNow = useRef(open);
  const entered = useRef(false);
  const close = useRef(onClose);
  useEffect(() => void (close.current = onClose));

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const root = document.getElementById("root");
    const box = panel.current!;
    stack.push(box);
    if (root) root.inert = true;
    document.documentElement.classList.add("no-scroll");
    (box.querySelector<HTMLElement>("[data-autofocus]") ?? box).focus({ preventScroll: true });
    // What had focus can go away while the sheet is open (Edit swaps the buttons for a form): keys still work.
    const lost = (e: globalThis.KeyboardEvent) => {
      if (e.target !== document.body || stack.at(-1) !== box) return;
      if (e.key === "Escape") close.current();
      else trapTab(e, box);
    };
    document.addEventListener("keydown", lost);
    return () => {
      document.removeEventListener("keydown", lost);
      stack.splice(stack.indexOf(box), 1);
      if (!stack.length) {
        if (root) root.inert = false;
        document.documentElement.classList.remove("no-scroll");
      }
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    openNow.current = open;
    const box = panel.current!, shade = scrim.current!;
    const wide = typeof matchMedia === "function" && matchMedia("(min-width: 900px)").matches;
    // With reduced motion it only fades.
    const hidden = reducedMotion() ? { y: 0, yp: 0, opacity: 0 } : wide ? { y: 24, yp: 0, opacity: 0 } : { y: 0, yp: 100, opacity: 1 };
    const shown = { y: 0, yp: 0, opacity: 1 };
    if (open) {
      void spring(box, shown, entered.current ? {} : { from: hidden });
      void spring(shade, { opacity: 1 }, entered.current ? {} : { from: { opacity: 0 } });
      entered.current = true;
    } else {
      void spring(shade, { opacity: 0 });
      void spring(box, hidden).then((arrived) => arrived && !openNow.current && onGone());
    }
    // onGone is new on every render but always does the same thing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const start = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as Element).closest("button")) return;
    drag.current = { y: e.clientY, at: e.timeStamp, dy: 0 };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!drag.current) return;
    drag.current.dy = Math.max(0, e.clientY - drag.current.y);
    jump(panel.current!, { y: drag.current.dy });
  };
  const end = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const flung = d.dy > 24 && d.dy / Math.max(1, e.timeStamp - d.at) > 0.6;
    if (d.dy > 120 || flung) onClose();
    // If the owner kept it open, it settles back.
    requestAnimationFrame(() => openNow.current && void spring(panel.current!, { y: 0 }));
  };
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
    } else trapTab(e, panel.current!);
  };

  return (
    <div className="sheet-layer" onKeyDown={keys}>
      <div ref={scrim} className="scrim" onClick={onClose} />
      <div ref={panel} className="sheet" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}>
        <header className="sheet__head" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
          <span className="sheet__grip" aria-hidden="true" />
          <h2 id={id} className="title">{title}</h2>
          <IconButton icon="close" label="Close" onClick={onClose} />
        </header>
        <div className="sheet__body">{children}</div>
      </div>
    </div>
  );
}
