// The 3D scene is not built yet: this stands in for it, keeping to the contract in src/shared/scene.ts.
import type { SceneGarment, SceneHandle, SceneOptions } from "../../src/shared/scene";

export function standInScene() {
  const calls = {
    outfits: [] as { garments: SceneGarment[]; direction: number }[],
    prefetched: [] as SceneGarment[][][],
    turned: [] as number[],
    faced: [] as string[],
    focused: [] as string[],
    disposed: 0,
  };
  let options: SceneOptions | undefined;
  const create = (_canvas: HTMLCanvasElement, given: SceneOptions): SceneHandle => {
    options = given;
    return {
      async setOutfit(garments, direction) {
        calls.outfits.push({ garments, direction });
        return { ms: 1, pending: [] };
      },
      prefetch: (outfits) => void calls.prefetched.push(outfits),
      rotateBy: (degrees) => void calls.turned.push(degrees),
      faceTo: (view) => void calls.faced.push(view),
      focus: (area) => void calls.focused.push(area),
      setTheme: () => {},
      setBottomInset: () => {},
      resize: () => {},
      stats: () => ({ frames: 0, triangles: 0, drawCalls: 0, tier: "low" }),
      dispose: () => void calls.disposed++,
    };
  };
  return { calls, create, lose: () => options?.onUnavailable() };
}
