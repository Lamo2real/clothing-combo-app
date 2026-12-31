// The sky and what stands in front of it: the flat view first, then the live mannequin fades in over it. Nothing here
// is ever waited for by a button.
import { useEffect, useRef, useState } from "react";
import type { SceneHandle } from "../../shared/scene";
import type { Garment } from "../../shared/types";
import { IconButton, SunGlow, reducedMotion, useTheme } from "../../ui";
import { Flat, Form, type View } from "./Flat";
import { loadScene, toScene } from "./scene";

export type Area = "full" | "torso" | "legs" | "feet";

export function Stage({ pieces, neighbours, turn, inset, area, glow }: {
  /** Empty when there is no outfit. */
  pieces: Garment[];
  /** Outfits that may come next, to be made ready ahead. */
  neighbours: Garment[][];
  turn: -1 | 0 | 1;
  /** Height of the sheet lying over the bottom of the stage. */
  inset: number;
  area: Area;
  glow: number;
}) {
  const theme = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [scene, setScene] = useState<SceneHandle | null>(null);
  const [live, setLive] = useState(false);
  const [view, setView] = useState<View>("front");
  const [broken, setBroken] = useState(false);
  const shown = useRef("");
  const themeAtStart = useRef(theme);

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
  useEffect(() => scene?.setBottomInset(inset), [scene, inset]);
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
    <div ref={box} className={`stage${on ? " stage--live" : ""}`} data-inset={inset}>
      <SunGlow play={glow} />
      {dressed ? <Flat pieces={pieces} view={view} /> : <Form />}
      {broken && dressed && <p className="stage__note caption" role="status">The 3D view is not available, so the pieces are shown flat.</p>}
      <canvas
        ref={canvas}
        className="stage__canvas"
        role="img"
        aria-label={`Mannequin wearing: ${pieces.map((g) => g.name).join(", ")}`}
        aria-hidden={!on}
      />
      {dressed && (
        <div className="stage__controls">
          {on && <IconButton icon="rotateLeft" label="Rotate left" onClick={() => scene?.rotateBy(-45)} />}
          {/* Not "Back": that is the button for the outfit before. */}
          <button
            type="button"
            className="icon-btn stage__turn"
            data-press=""
            aria-label="Turn around"
            title="Turn around"
            aria-pressed={view === "back"}
            onClick={() => {
              const next = view === "front" ? "back" : "front";
              setView(next);
              scene?.faceTo(next);
            }}
          >
            <svg className="icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 9h15l-3.5-3.500M20 15H5l3.500 3.500" />
            </svg>
          </button>
          {on && <IconButton icon="rotateRight" label="Rotate right" onClick={() => scene?.rotateBy(45)} />}
        </div>
      )}
    </div>
  );
}
