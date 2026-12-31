// What stands in front of the backdrop: the flat view first, then the live mannequin fades in over it. Nothing here
// is ever waited for by a button.
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import type { SceneHandle } from "../../shared/scene";
import type { Garment } from "../../shared/types";
import { Icon, IconButton, reducedMotion, useTheme } from "../../ui";
import { Flat, type View } from "./Flat";
import { loadScene, toScene } from "./scene";

export type Area = "full" | "torso" | "legs" | "feet";

/** A tap moves less than this and lasts no longer than this; two of them this close together are a double tap. */
const TAP = { px: 10, ms: 300, between: 320, apart: 32 };

interface Tap { x: number; y: number; at: number }

/** Watches only: nothing is held back or delayed, so one finger turns the figure as soon as it moves. */
function useDoubleTap(double: () => void) {
  const down = useRef<(Tap & { id: number }) | null>(null);
  const last = useRef<Tap | null>(null);
  return {
    onPointerDown(e: PointerEvent) {
      const onFigure = e.button <= 0 && !(e.target as Element).closest("button, a, [role=dialog]");
      down.current = onFigure && !down.current ? { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp } : null;
    },
    onPointerUp(e: PointerEvent) {
      const from = down.current;
      down.current = null;
      if (!from || from.id !== e.pointerId) return;
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > TAP.px || e.timeStamp - from.at > TAP.ms) return void (last.current = null);
      const before = last.current;
      if (before && e.timeStamp - before.at < TAP.between && Math.hypot(e.clientX - before.x, e.clientY - before.y) < TAP.apart) {
        last.current = null;
        double();
      } else last.current = { x: e.clientX, y: e.clientY, at: e.timeStamp };
    },
    onPointerCancel() {
      down.current = null;
    },
  };
}

export function Stage({ pieces, neighbours, turn, area, onDoubleTap, inert, children }: {
  /** Empty when there is no outfit. */
  pieces: Garment[];
  /** Outfits that may come next, to be made ready ahead. */
  neighbours: Garment[][];
  turn: -1 | 0 | 1;
  area: Area;
  onDoubleTap(): void;
  /** Under the open sheet. */
  inert: boolean;
  /** What lies in the stage's top left corner. */
  children: ReactNode;
}) {
  const theme = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [scene, setScene] = useState<SceneHandle | null>(null);
  const [live, setLive] = useState(false);
  const [view, setView] = useState<View>("front");
  const [broken, setBroken] = useState(false);
  const [pop, setPop] = useState(0);
  const shown = useRef("");
  const themeAtStart = useRef(theme);
  const tap = useDoubleTap(() => {
    if (!pieces.length) return;
    setPop((n) => n + 1);
    onDoubleTap();
  });

  useEffect(() => {
    let gone = false;
    let made: SceneHandle | null = null;
    const lost = () => {
      gone = true;
      made?.dispose();
      made = null;
      setScene(null);
      setLive(false);
    };
    void (async () => {
      const create = await loadScene();
      if (!create || gone) return;
      const handle = await create(canvas.current!, { theme: themeAtStart.current, reducedMotion: reducedMotion(), onUnavailable: lost });
      if (gone) return handle.dispose();
      made = handle;
      setScene(handle);
    })().catch((e: unknown) => {
      console.error("The 3D view could not be started.", e);
      setBroken(true);
      lost();
    });
    return () => {
      gone = true;
      made?.dispose();
      shown.current = "";
    };
  }, []);

  // Everything the scene draws from, so a late atlas or a changed colour is picked up.
  const wearing = JSON.stringify(toScene(pieces));
  useEffect(() => {
    if (!scene || wearing === "[]") return;
    const ids = pieces.map((g) => g.id).join();
    const direction = shown.current && shown.current !== ids ? turn : 0;
    shown.current = ids;
    let stale = false;
    scene.setOutfit(JSON.parse(wearing), direction).then(
      () => !stale && setLive(true),
      (e: unknown) => {
        console.error("The 3D view could not draw this outfit.", e);
        if (!stale) setLive(false);
      },
    );
    return () => void (stale = true);
    // `wearing` stands for the pieces.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, wearing]);

  const coming = JSON.stringify(neighbours.map(toScene));
  useEffect(() => {
    if (scene && coming !== "[]") scene.prefetch(JSON.parse(coming));
  }, [scene, coming]);
  useEffect(() => scene?.setTheme(theme), [scene, theme]);
  useEffect(() => scene?.focus(area), [scene, area]);
  useEffect(() => {
    if (!scene || typeof ResizeObserver !== "function") return;
    const watch = new ResizeObserver(() => scene.resize());
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, [scene]);

  const dressed = pieces.length > 0;
  const on = live && dressed;
  return (
    <div ref={box} className={`stage${on ? " stage--live" : ""}`} inert={inert} {...tap}>
      {dressed && <Flat pieces={pieces} view={view} />}
      {broken && dressed && <p className="stage__note meta" role="status">The 3D view is not available, so the pieces are shown flat</p>}
      <canvas
        ref={canvas}
        className="stage__canvas"
        role="img"
        aria-label={`Mannequin wearing: ${pieces.map((g) => g.name).join(", ")}`}
        aria-hidden={!on}
      />
      {pop > 0 && (
        <span key={pop} className="stage__pop" aria-hidden="true" onAnimationEnd={() => setPop(0)}>
          <Icon name="heart" size={96} filled />
        </span>
      )}
      <div className="today__top">{children}</div>
      {dressed && (
        <div className="stage__controls">
          {/* Not "Back": that is the button for the outfit before. */}
          <IconButton
            icon="turn"
            label="Turn around"
            className="stage__turn"
            aria-pressed={view === "back"}
            onClick={() => {
              const next = view === "front" ? "back" : "front";
              setView(next);
              scene?.faceTo(next);
            }}
          />
          {/* A drag does this; these show only to the keyboard, and a screen reader finds them. */}
          {on && <IconButton icon="rotateLeft" label="Rotate left" className="stage__by" onClick={() => scene?.rotateBy(-45)} />}
          {on && <IconButton icon="rotateRight" label="Rotate right" className="stage__by" onClick={() => scene?.rotateBy(45)} />}
        </div>
      )}
    </div>
  );
}
