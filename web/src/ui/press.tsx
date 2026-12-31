// One press system for every button and link. The press dips on pointer down and springs back (press.css adds a flat
// tint); usePressState + PressLabel show idle, busy, done and error. Decoration only: it never delays a handler and
// moves transform (scale, translate) alone. Reduced motion stills it (and press.css).
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { failed, haptic, successSound } from "./feedback";
import { reducedMotion } from "./reduced";

export const PRESS_IN_MS = 90;
export const PRESS_OUT_MS = 240;
export const PRESS_SCALE = 0.97;
export const PRESS_DONE_MS = 1600;
export const PRESS_ERROR_MS = 900;
const EASE_OUT = "cubic-bezier(.2,.7,.2,1)";
const EASE_SPRING = "cubic-bezier(.3,1.4,.5,1)";

const PRESSABLE = "[data-press], button, a[href], summary, [role=button], [role=tab], [role=switch], [role=menuitem]";

/** element.animate where there is one; motion is never worth an error. */
function animate(el: Element, frames: Keyframe[], options: KeyframeAnimationOptions): Animation | null {
  try {
    return typeof el.animate === "function" ? el.animate(frames, options) : null;
  } catch {
    return null;
  }
}

function pressable(target: EventTarget | null): HTMLElement | null {
  const el = target instanceof Element ? target.closest<HTMLElement>(PRESSABLE) : null;
  // Drag handles (data-sound="off" without data-press) are not buttons to dip.
  return el && !el.matches(":disabled, [aria-disabled='true'], [data-sound='off']:not([data-press])") ? el : null;
}

interface Held { el: HTMLElement; down: Animation | null; at: number }

/** One delegated listener for every press, by pointer or keyboard. Returns the way to take it off. */
export function installPress(root: Document = document): () => void {
  const held = new Map<number | "key", Held>();

  const release = (key: number | "key", cancelled: boolean) => {
    const h = held.get(key);
    if (!h) return;
    held.delete(key);
    // A tap quicker than the dip still shows the whole dip first.
    const delay = cancelled ? 0 : Math.max(0, PRESS_IN_MS - (Date.now() - h.at));
    const up = animate(h.el, [{ scale: String(PRESS_SCALE) }, { scale: "1" }],
      { duration: PRESS_OUT_MS, delay, easing: EASE_SPRING, fill: "forwards" });
    if (!up) return void h.down?.cancel();
    up.onfinish = () => {
      h.down?.cancel();
      up.cancel();
    };
  };

  const press = (key: number | "key", el: HTMLElement) => {
    release(key, true);
    if (reducedMotion()) return;
    const down = animate(el, [{ scale: "1" }, { scale: String(PRESS_SCALE) }],
      { duration: PRESS_IN_MS, easing: EASE_OUT, fill: "forwards" });
    held.set(key, { el, down, at: Date.now() });
  };

  const down = (e: PointerEvent) => {
    const el = e.button ? null : pressable(e.target);
    if (el) press(e.pointerId ?? 0, el);
  };
  const up = (e: PointerEvent) => release(e.pointerId ?? 0, false);
  const cancel = (e: PointerEvent) => release(e.pointerId ?? 0, true);
  const key = (e: KeyboardEvent) => {
    if (e.repeat || (e.key !== "Enter" && e.key !== " ")) return;
    const el = pressable(e.target);
    // Space scrolls past a link; it does not press it.
    if (!el || (e.key === " " && el.tagName === "A")) return;
    press("key", el);
    release("key", false);
  };

  const events: [string, (e: never) => void][] = [["pointerdown", down], ["pointerup", up], ["pointercancel", cancel], ["keydown", key]];
  const options = { capture: true, passive: true } as const;
  for (const [type, fn] of events) root.addEventListener(type, fn as EventListener, options);
  return () => events.forEach(([type, fn]) => root.removeEventListener(type, fn as EventListener, options));
}

export type PressState = "idle" | "busy" | "done" | "error";

/**
 * `run` moves a button through busy to done (the work really succeeded) or error (it rejected, threw or answered
 * false), with the sound and vibration. It hands back the work's own promise. A newer run owns the state.
 */
export function usePressState(): { state: PressState; run<T>(work: () => T | PromiseLike<T>): Promise<T> } {
  const [state, setState] = useState<PressState>("idle");
  const latest = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
    };
  }, []);

  const run = useCallback(<T,>(work: () => T | PromiseLike<T>): Promise<T> => {
    const id = ++latest.current;
    clearTimeout(timer.current);
    setState("busy");
    const end = (next: "done" | "error") => {
      if (latest.current !== id) return;
      // Heard even if the button has gone: what was asked for still happened, or did not.
      if (next === "error") failed();
      else {
        successSound();
        haptic("success");
      }
      if (!mounted.current) return;
      setState(next);
      timer.current = setTimeout(() => setState("idle"), next === "done" ? PRESS_DONE_MS : PRESS_ERROR_MS);
    };
    const result = new Promise<T>((resolve) => resolve(work()));
    // Also marks a rejection as seen, so `void run(...)` is safe.
    void result.then((value) => end(value === false ? "error" : "done"), () => end("error"));
    return result;
  }, []);

  return { state, run };
}

export const Ring = () => <span className="press-spinner" aria-hidden="true" />;

export const Tick = ({ draw = true }: { draw?: boolean }) => (
  <svg className={draw ? "press-tick press-tick--draw" : "press-tick"} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
    <path pathLength="1" d="M3 8.6 6.4 12 13 4.8" />
  </svg>
);

/**
 * A button's words through the four states, at one width. The ring or tick takes the icon's place. With no icon and no
 * busy or done words it lies over the unseen words; busy and done words hold their room from the start (press.css).
 */
export function PressLabel({ state, icon, busy, done, children }: {
  state: PressState; icon?: ReactNode; busy?: string; done?: string; children?: ReactNode;
}) {
  const word = state === "busy" ? busy : state === "done" ? done : undefined;
  const mark = state === "busy" ? <Ring /> : state === "done" ? <Tick /> : null;
  const over = !!mark && !icon && word === undefined;
  return (
    <span className="press-label" data-busy={busy} data-done={done} aria-live={busy || done ? "polite" : undefined}>
      <span className="press-label__now">
        {over ? <span className="press-label__under">{children}</span> : <>{mark ?? icon}{word ?? children}</>}
        {over && <span className="press-label__over">{mark}</span>}
      </span>
    </span>
  );
}
