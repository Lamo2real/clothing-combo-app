// What can be done with a chosen file before it is queued: is it a photo we can use, when was it taken, a small copy.
import { fit } from "../../data/resize";

export const MAX_FILE_BYTES = 40 * 1024 * 1024;
const MIN_EDGE = 64;
const THUMB_EDGE = 360;

export type Read = { thumb: Blob; time: number } | { problem: string };

export const isHeic = (name: string, type: string) => /\.hei[cf]$/i.test(name) || /image\/hei[cf]/i.test(type);

/** The camera's own time from a JPEG, or nothing. Only the order and the gaps matter, so no time zone. */
export function exifTime(bytes: ArrayBuffer): number | undefined {
  const view = new DataView(bytes);
  try {
    if (view.getUint16(0) !== 0xffd8) return;
    let at = 2;
    while (view.getUint16(at) !== 0xffe1 || view.getUint32(at + 4) !== 0x45786966) {
      const marker = view.getUint16(at);
      if (marker === 0xffda || marker >> 8 !== 0xff) return;
      at += 2 + view.getUint16(at + 2);
    }
    const tiff = at + 10;
    const little = view.getUint16(tiff) === 0x4949;
    const u16 = (o: number) => view.getUint16(tiff + o, little);
    const u32 = (o: number) => view.getUint32(tiff + o, little);
    const find = (dir: number, tag: number) => {
      for (let i = 0, n = u16(dir); i < n; i++) if (u16(dir + 2 + i * 12) === tag) return dir + 2 + i * 12;
    };
    const text = (entry: number, length: number) =>
      String.fromCharCode(...new Uint8Array(bytes, tiff + (u32(entry + 4) > 4 ? u32(entry + 8) : entry + 8), length));
    const pointer = find(u32(4), 0x8769);
    if (pointer === undefined) return;
    const exif = u32(pointer + 8);
    const taken = find(exif, 0x9003);
    if (taken === undefined) return;
    const parts = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(text(taken, 19));
    if (!parts) return;
    const [y, mo, d, h, mi, s] = parts.slice(1).map(Number) as [number, number, number, number, number, number];
    const sub = find(exif, 0x9291);
    const fraction = sub === undefined ? 0 : Number(`0.${parseInt(text(sub, Math.min(3, u32(sub + 4))), 10) || 0}`);
    return Date.UTC(y, mo - 1, d, h, mi, s) + Math.round(fraction * 1000);
  } catch {
    // Cut short or not what it says: no time.
  }
}

async function small(image: ImageBitmap): Promise<Blob> {
  const size = fit(image.width, image.height, THUMB_EDGE);
  const canvas = Object.assign(document.createElement("canvas"), size);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.drawImage(image, 0, 0, size.width, size.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode failed"))), "image/jpeg", 0.8));
}

/** Decoding is the only honest test of a photo: an extension or a type can say anything. */
export async function readPhoto(file: Blob, name: string, modified: number): Promise<Read> {
  if (file.size > MAX_FILE_BYTES) return { problem: "This photo is larger than 40 MB. Export a smaller copy." };
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return {
      problem: isHeic(name, file.type)
        ? "This browser cannot open HEIC photos. Save it as JPEG, or add it from your iPhone."
        : "This file could not be read. Choose a JPEG or PNG photo.",
    };
  }
  try {
    if (Math.min(image.width, image.height) < MIN_EDGE) return { problem: "This photo is too small." };
    const thumb = await small(image);
    return { thumb, time: exifTime(await file.slice(0, 256 * 1024).arrayBuffer()) ?? modified };
  } catch {
    return { problem: "This photo could not be opened. It may be too large for this device." };
  } finally {
    image.close();
  }
}
