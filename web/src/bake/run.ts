// The canvas ends of the baker: bitmaps in, WebP out. Runs inside the worker, or on the page without one.
import type { BakeInput, BakeResult, LandmarkGuess, TemplateId } from "../shared/scene";
import { bakeAtlas, photoColour, thumbOf, type RasterSide } from "./atlas";
import { guessFromRaster } from "./landmarks";
import type { Raster } from "./raster";

type Canvas = OffscreenCanvas | HTMLCanvasElement;

const canvas = (width: number, height: number): Canvas =>
  typeof OffscreenCanvas === "function" ? new OffscreenCanvas(width, height) : Object.assign(document.createElement("canvas"), { width, height });

const context = (c: Canvas) => c.getContext("2d", { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;

function pixels(image: ImageBitmap, edge = 1600): Raster {
  const k = Math.min(1, edge / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * k)), height = Math.max(1, Math.round(image.height * k));
  const ctx = context(canvas(width, height));
  ctx.drawImage(image, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

/**
 * WebP where the browser can write it. Where it cannot (it silently writes PNG instead), `fallback` is used:
 * JPEG for the opaque atlas, which keeps it under the upload limit, PNG for the see-through thumbnail.
 */
async function encode(r: Raster, fallback: "image/jpeg" | "image/png"): Promise<Blob> {
  const c = canvas(r.width, r.height);
  context(c).putImageData(new ImageData(r.data as Uint8ClampedArray<ArrayBuffer>, r.width, r.height), 0, 0);
  const write = (type: string) =>
    "convertToBlob" in c
      ? c.convertToBlob({ type, quality: 0.9 })
      : new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("encode failed"))), type, 0.9));
  const webp = await write("image/webp");
  return webp.type === "image/webp" ? webp : write(fallback);
}

export async function guess(template: TemplateId, side: "front" | "back", image: ImageBitmap): Promise<LandmarkGuess> {
  return guessFromRaster(template, side, pixels(image, 800));
}

export async function bake(input: BakeInput): Promise<BakeResult> {
  const side = (s: BakeInput["front"]): RasterSide => ({ photo: pixels(s.image), landmarks: s.landmarks });
  const front = side(input.front);
  const { atlas, hex } = bakeAtlas({
    template: input.template, fit: input.fit, pattern: input.pattern, sub: input.sub, front, back: input.back && side(input.back),
  });
  const [atlasBlob, thumb] = await Promise.all([encode(atlas, "image/jpeg"), encode(thumbOf(front.photo), "image/png")]);
  return { atlas: atlasBlob, thumb, hex };
}

export async function colour(image: ImageBitmap): Promise<string> {
  return photoColour(pixels(image));
}
