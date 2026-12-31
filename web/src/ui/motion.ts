// A small spring for transform and opacity only. Calling it again while it moves changes the target and keeps the
// speed, so nothing has to finish before the next thing starts.

export interface Spring { stiffness: number; damping: number; mass?: number }
export const springs = {
  ui: { stiffness: 320, damping: 32 },
  soft: { stiffness: 170, damping: 24 },
  pop: { stiffness: 420, damping: 26 },
  press: { stiffness: 900, damping: 55 },
} satisfies Record<string, Spring>;

/** x, y in pixels; xp, yp in percent of the element. */
export interface Values { x?: number; y?: number; xp?: number; yp?: number; scale?: number; opacity?: number }
type Prop = keyof Values;

const IDENTITY: Record<Prop, number> = { x: 0, y: 0, xp: 0, yp: 0, scale: 1, opacity: 1 };
/** Close enough to stop: pixels and percent are coarser than scale and opacity. */
const PRECISION: Record<Prop, number> = { x: 0.1, y: 0.1, xp: 0.05, yp: 0.05, scale: 0.0005, opacity: 0.005 };

interface Body {
  value: Required<Values>;
  velocity: Required<Values>;
  target: Values;
  spring: Spring;
  resolve?: (reached: boolean) => void;
}

const bodies = new WeakMap<HTMLElement, Body>();
const moving = new Set<HTMLElement>();
let frame = 0;
let last = 0;

export const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function body(el: HTMLElement): Body {
  let b = bodies.get(el);
  if (!b) {
    b = { value: { ...IDENTITY }, velocity: { x: 0, y: 0, xp: 0, yp: 0, scale: 0, opacity: 0 }, target: {}, spring: springs.ui };
    bodies.set(el, b);
  }
  return b;
}

function paint(el: HTMLElement, { value: v, target }: Body): void {
  const still = v.x === 0 && v.y === 0 && v.xp === 0 && v.yp === 0 && v.scale === 1;
  el.style.transform = still ? "" : `translate3d(calc(${v.xp}% + ${v.x}px), calc(${v.yp}% + ${v.y}px), 0) scale(${v.scale})`;
  if ("opacity" in target) el.style.opacity = v.opacity === 1 ? "" : String(Math.max(0, Math.min(1, v.opacity)));
}

function step(time: number): void {
  const elapsed = Math.min(0.064, last ? (time - last) / 1000 : 1 / 60);
  last = time;
  for (const el of moving) {
    const b = bodies.get(el)!;
    const { stiffness, damping, mass = 1 } = b.spring;
    let resting = true;
    for (const [prop, to] of Object.entries(b.target) as [Prop, number][]) {
      // Small fixed steps keep stiff springs stable on slow frames.
      for (let left = elapsed; left > 0; left -= 0.004) {
        const dt = Math.min(left, 0.004);
        b.velocity[prop] += ((-stiffness * (b.value[prop] - to) - damping * b.velocity[prop]) / mass) * dt;
        b.value[prop] += b.velocity[prop] * dt;
      }
      if (Math.abs(b.value[prop] - to) > PRECISION[prop] || Math.abs(b.velocity[prop]) > PRECISION[prop] * 20) resting = false;
      else {
        b.value[prop] = to;
        b.velocity[prop] = 0;
      }
    }
    paint(el, b);
    if (resting) {
      moving.delete(el);
      b.resolve?.(true);
      b.resolve = undefined;
    }
  }
  frame = moving.size ? requestAnimationFrame(step) : 0;
  if (!frame) last = 0;
}

/** Puts an element somewhere at once, for dragging and for reduced motion. */
export function jump(el: HTMLElement, to: Values): void {
  const b = body(el);
  for (const [prop, value] of Object.entries(to) as [Prop, number][]) {
    b.value[prop] = value;
    b.velocity[prop] = 0;
    b.target[prop] = value;
  }
  paint(el, b);
}

/** Resolves true on arrival, false if another call took over. */
export function spring(el: HTMLElement, to: Values, options: { spring?: Spring; from?: Values } = {}): Promise<boolean> {
  const b = body(el);
  b.resolve?.(false);
  b.resolve = undefined;
  if (options.from) jump(el, options.from);
  b.spring = options.spring ?? springs.ui;
  const target: Values = { ...b.target, ...to };
  // With reduced motion things still fade, but never travel.
  if (reducedMotion()) {
    const { opacity, ...travel } = target;
    jump(el, travel);
    b.target = opacity === undefined ? {} : { opacity };
    if (opacity === undefined) return Promise.resolve(true);
  } else b.target = target;
  return new Promise((resolve) => {
    b.resolve = resolve;
    moving.add(el);
    frame ||= requestAnimationFrame(step);
  });
}

/** Every [data-press] control dips when held and springs back on release, by pointer or keyboard. */
export function installPress(root: Document = document): () => void {
  let held: HTMLElement | null = null;
  const release = () => {
    if (held) void spring(held, { scale: 1 });
    held = null;
  };
  const press = (target: EventTarget | null) => {
    const el = target instanceof Element ? target.closest<HTMLElement>("[data-press]") : null;
    if (!el || el.matches(":disabled, [aria-disabled='true']")) return;
    release();
    held = el;
    void spring(el, { scale: 0.97 }, { spring: springs.press });
  };
  const down = (e: PointerEvent) => e.button === 0 && press(e.target);
  const key = (e: KeyboardEvent) => !e.repeat && (e.key === "Enter" || e.key === " ") && press(e.target);
  const events: [string, EventListener][] = [
    ["pointerdown", down as EventListener], ["pointerup", release], ["pointercancel", release], ["dragstart", release],
    ["keydown", key as EventListener], ["keyup", release],
  ];
  for (const [name, fn] of events) root.addEventListener(name, fn, { passive: true });
  return () => events.forEach(([name, fn]) => root.removeEventListener(name, fn));
}
