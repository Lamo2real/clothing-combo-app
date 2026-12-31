// The seam to the 3D scene, which is loaded on demand (CONTRACTS.md section 7).
import { templateFor } from "../../scene/templates/styles";
import type { SceneGarment, SceneHandle, SceneOptions } from "../../shared/scene";
import type { Garment } from "../../shared/types";

export type SceneFactory = (canvas: HTMLCanvasElement, options: SceneOptions) => SceneHandle | Promise<SceneHandle>;

// A glob, so the app builds with or without the module.
const modules = import.meta.glob<{ createScene?: SceneFactory }>("../../scene/index.ts");

/** Null where there is no WebGL 2: the flat view stays. A scene that is missing is an error, so it gets said. */
export async function loadScene(): Promise<SceneFactory | null> {
  if (typeof WebGL2RenderingContext === "undefined") return null;
  const create = (await modules["../../scene/index.ts"]?.())?.createScene;
  if (!create) throw new Error("src/scene/index.ts with createScene is not part of this build");
  return create;
}

export function toScene(pieces: Garment[]): SceneGarment[] {
  return pieces.flatMap((g) => {
    const template = templateFor(g.sub);
    if (!template) return [];
    const { id, slot, sub, fit, texture, hex } = g;
    return [{ id, slot, sub, template, fit, texture, hex, atlasUrl: g.images?.atlas }];
  });
}
