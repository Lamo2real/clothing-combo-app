// Photos are resized to 1600 px JPEG before they leave the phone. Re-encoding also drops EXIF, location included.
import type { Resized } from "./uploads";

export const MAX_EDGE = 1600;

export function fit(width: number, height: number, edge = MAX_EDGE): { width: number; height: number } {
  const scale = Math.min(1, edge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Runs in the worker, or on the page where there is no OffscreenCanvas. */
export async function shrink(file: Blob): Promise<Resized> {
  // The hash is of the original file, so the same photo is recognised however it was resized.
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  const sha256 = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  const { width, height } = fit(image.width, image.height);
  const offscreen = typeof OffscreenCanvas === "function";
  const canvas = offscreen ? new OffscreenCanvas(width, height) : Object.assign(document.createElement("canvas"), { width, height });
  const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);
  image.close();
  const options = { type: "image/jpeg", quality: 0.85 };
  const blob = "convertToBlob" in canvas
    ? await canvas.convertToBlob(options)
    : await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode failed"))), options.type, options.quality));
  return { blob, sha256 };
}

export function resizer(): (file: Blob) => Promise<Resized> {
  if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function") return shrink;
  let worker: Worker | null = null;
  let next = 0;
  const waiting = new Map<number, { resolve(r: Resized): void; reject(e: Error): void }>();
  return (file) =>
    new Promise((resolve, reject) => {
      if (!worker) {
        worker = new Worker(new URL("./resize.worker.ts", import.meta.url), { type: "module" });
        worker.onmessage = ({ data }: MessageEvent<{ id: number; result?: Resized }>) => {
          const job = waiting.get(data.id);
          waiting.delete(data.id);
          if (data.result) job?.resolve(data.result);
          else job?.reject(new Error("resize failed"));
        };
        worker.onerror = () => {
          for (const job of waiting.values()) job.reject(new Error("resize failed"));
          waiting.clear();
          worker?.terminate();
          worker = null;
        };
      }
      waiting.set(++next, { resolve, reject });
      worker.postMessage({ id: next, file });
    });
}
