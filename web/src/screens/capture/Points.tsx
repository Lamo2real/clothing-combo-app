// Drag the points onto the photo. A round loupe shows what is under the finger; arrow keys move a focused point.
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Landmarks, Pt } from "../../shared/scene";
import { pointLabel } from "./shapes";

const REACH = 44;
const ZOOM = 3;
const LOUPE = 120;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const percent = (v: number) => `${(v * 100).toFixed(2)}%`;

export function PointEditor({ src, points, outline, onChange, onError }: {
  src: string;
  points: Landmarks;
  outline: string[];
  onChange(points: Landmarks): void;
  onError(): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState(0.8);
  const [drag, setDrag] = useState<{ name: string; width: number; height: number; dx: number; dy: number }>();

  const move = (name: string, to: Pt) => onChange({ ...points, [name]: { x: clamp(to.x), y: clamp(to.y) } });
  const at = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, width: r.width, height: r.height };
  };
  const down = (e: PointerEvent) => {
    const p = at(e);
    let best: { name: string; far: number; dx: number; dy: number } | undefined;
    for (const [name, pt] of Object.entries(points)) {
      const dx = pt.x - p.x, dy = pt.y - p.y;
      const far = Math.hypot(dx * p.width, dy * p.height);
      if (far <= REACH && (!best || far < best.far)) best = { name, far, dx, dy };
    }
    if (!best) return;
    e.preventDefault();
    box.current!.setPointerCapture?.(e.pointerId);
    box.current!.querySelector<HTMLElement>(`[data-point="${best.name}"]`)?.focus({ preventScroll: true });
    setDrag({ name: best.name, width: p.width, height: p.height, dx: best.dx, dy: best.dy });
  };
  const moving = (e: PointerEvent) => {
    if (!drag) return;
    const p = at(e);
    // The point keeps its distance from the finger, so it does not jump.
    move(drag.name, { x: p.x + drag.dx, y: p.y + drag.dy });
  };
  const keys = (name: string) => (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.02 : 0.005;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!by) return;
    e.preventDefault();
    const p = points[name]!;
    move(name, { x: p.x + by[0]!, y: p.y + by[1]! });
  };
  const loupe = drag && points[drag.name];
  const line = outline.flatMap((n) => (points[n] ? [`${points[n].x},${points[n].y}`] : [])).join(" ");

  return (
    <div
      ref={box}
      className="points"
      style={{ aspectRatio: ratio, width: `min(100%, ${(48 * ratio).toFixed(1)}dvh)` }}
      onPointerDown={down}
      onPointerMove={moving}
      onPointerUp={() => setDrag(undefined)}
      onPointerCancel={() => setDrag(undefined)}
    >
      <img
        src={src}
        alt="The item with its points"
        draggable={false}
        onLoad={(e) => e.currentTarget.naturalWidth && setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
        onError={onError}
      />
      <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"><polygon points={line} /></svg>
      {Object.entries(points).map(([name, p]) => (
        <button
          key={name}
          type="button"
          data-point={name}
          data-sound="off"
          className={drag?.name === name ? "points__dot points__dot--held" : "points__dot"}
          style={{ left: percent(p.x), top: percent(p.y) }}
          aria-label={`${pointLabel(name)}: ${Math.round(p.x * 100)} across, ${Math.round(p.y * 100)} down`}
          title={pointLabel(name)}
          onKeyDown={keys(name)}
        />
      ))}
      {drag && loupe && (
        <div
          className={`points__loupe points__loupe--${loupe.x < 0.5 ? "right" : "left"}`}
          aria-hidden="true"
          style={{
            backgroundImage: `url("${src}")`,
            backgroundSize: `${drag.width * ZOOM}px ${drag.height * ZOOM}px`,
            backgroundPosition: `${LOUPE / 2 - loupe.x * drag.width * ZOOM}px ${LOUPE / 2 - loupe.y * drag.height * ZOOM}px`,
          }}
        >
          <span>{pointLabel(drag.name)}</span>
        </div>
      )}
    </div>
  );
}
