// The photo baker. The pixel work runs in a Web Worker; where there is none with a canvas, it runs here.
import type { BakeInput, BakeResult, LandmarkGuess, TemplateId } from "../shared/scene";
import type { Jobs } from "./worker";

let worker: Worker | null = null;
let next = 0;
const waiting = new Map<number, { resolve(value: never): void; reject(error: Error): void }>();

function start(): Worker {
  const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  w.onmessage = ({ data }: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
    const job = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error === undefined) job?.resolve(data.result as never);
    else job?.reject(new Error(data.error));
  };
  w.onerror = () => {
    for (const job of waiting.values()) job.reject(new Error("bake failed"));
    waiting.clear();
    w.terminate();
    worker = null;
  };
  return w;
}

async function run<K extends keyof Jobs>(job: K, ...args: Parameters<Jobs[K]>): Promise<Awaited<ReturnType<Jobs[K]>>> {
  if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function") {
    const here = await import("./run");
    return (here[job] as (...a: unknown[]) => Promise<never>)(...args);
  }
  worker ??= start();
  return new Promise<never>((resolve, reject) => {
    waiting.set(++next, { resolve, reject });
    // The bitmaps are copied, not handed over: the caller still owns and closes them.
    worker!.postMessage({ id: next, job, args });
  });
}

/** Where the template's named points seem to be in a cut-out photo. Below 0.7 the user should check them. */
export const guessLandmarks = (template: TemplateId, side: "front" | "back", image: ImageBitmap): Promise<LandmarkGuess> =>
  run("guess", template, side, image);

/**
 * The atlas, the thumbnail and the colour of one garment from its cut-outs and points. A `sub` on the input
 * (data/bake.ts sends one) picks the sleeve and hem lengths the scene will draw it with.
 */
export const bakeGarment = (input: BakeInput): Promise<BakeResult> => run("bake", input);

/** "#rrggbb" of the cloth: background, shadow and small logos do not count. */
export const dominantColour = (image: ImageBitmap): Promise<string> => run("colour", image);
