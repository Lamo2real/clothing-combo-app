// Colour maths: sRGB and Oklab, the garment's dominant colour, gentle light flattening.
import type { Mask, Raster } from "./raster";

export const LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

/** Linear 0..1 back to sRGB 0..255. */
export const encoded = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055);

export function oklab(r: number, g: number, b: number): [number, number, number] {
  const lr = LINEAR[r]!, lg = LINEAR[g]!, lb = LINEAR[b]!;
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034958 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export const toHex = (rgb: readonly number[]) => "#" + rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1] ?? 0;

/**
 * The colour a person would name the garment by: the densest cluster in Oklab, lightness counting half, so
 * that a shadow or a fold does not split the cloth and a small logo never wins. For a stripe or a check it
 * is the commonest of its colours, not their average. `mask` should already be clear of the photo's edge.
 */
export function dominantColourOf(r: Raster, mask: Mask): string {
  let total = 0;
  for (let i = 0; i < mask.data.length; i++) total += mask.data[i]!;
  if (!total) return "#808080";
  const step = Math.max(1, Math.floor(total / 12000));
  const px: number[] = [], lab: number[] = [];
  for (let i = 0, seen = 0; i < mask.data.length; i++) {
    if (!mask.data[i] || seen++ % step) continue;
    const R = r.data[i * 4]!, G = r.data[i * 4 + 1]!, B = r.data[i * 4 + 2]!;
    px.push(R, G, B);
    const [L, a, b] = oklab(R, G, B);
    lab.push(L * 0.5, a, b);
  }
  const n = lab.length / 3;
  const near = (c: number[], i: number, radius: number) => {
    const dL = lab[i * 3]! - c[0]!, da = lab[i * 3 + 1]! - c[1]!, db = lab[i * 3 + 2]! - c[2]!;
    return dL * dL + da * da + db * db < radius * radius;
  };
  let seed = [lab[0]!, lab[1]!, lab[2]!], most = -1;
  for (let k = 0; k < 160; k++) {
    const at = Math.floor(((k + 0.5) / 160) * n) * 3;
    const c = [lab[at]!, lab[at + 1]!, lab[at + 2]!];
    let hits = 0;
    for (let i = 0; i < n; i += 4) if (near(c, i, 0.035)) hits++;
    if (hits > most) { most = hits; seed = c; }
  }
  let members: number[] = [];
  for (let pass = 0; pass < 3; pass++) {
    members = [];
    const sum = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      if (!near(seed, i, 0.055)) continue;
      members.push(i);
      for (let k = 0; k < 3; k++) sum[k] = sum[k]! + lab[i * 3 + k]!;
    }
    if (!members.length) break;
    seed = sum.map((v) => v / members.length);
  }
  if (!members.length) members = Array.from({ length: n }, (_, i) => i);
  return toHex([0, 1, 2].map((k) => median(members.map((i) => px[i * 3 + k]!))));
}

/**
 * Evens out the room's light in place: each pixel is divided by the heavily blurred brightness around it,
 * against the garment's median, by at most `limit`. Only brightness changes, never hue.
 */
export function flattenLight(r: Raster, mask: Mask, limit = 0.15): void {
  const { width: w, height: h, data } = r;
  const cell = Math.max(1, Math.ceil(Math.max(w, h) / 96));
  const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
  const sum = new Float32Array(gw * gh), weight = new Float32Array(gw * gh);
  for (let y = 0; y < h; y++) {
    const row = ((y / cell) | 0) * gw;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask.data[i]) continue;
      const g = row + ((x / cell) | 0);
      sum[g] = sum[g]! + 0.2126 * LINEAR[data[i * 4]!]! + 0.7152 * LINEAR[data[i * 4 + 1]!]! + 0.0722 * LINEAR[data[i * 4 + 2]!]!;
      weight[g] = weight[g]! + 1;
    }
  }
  // The blur is wide against any check or stripe: a tenth of the picture either way, three times.
  const radius = Math.max(2, Math.round(Math.max(gw, gh) * 0.07));
  const blurred = (src: Float32Array) => {
    let a = src;
    for (let pass = 0; pass < 6; pass++) {
      const across = pass % 2 === 0;
      const out = new Float32Array(gw * gh);
      const lines = across ? gh : gw, length = across ? gw : gh, step = across ? 1 : gw, stride = across ? gw : 1;
      for (let l = 0; l < lines; l++) {
        let acc = 0;
        for (let k = -radius; k < length; k++) {
          if (k + radius < length) acc += a[l * stride + (k + radius) * step]!;
          if (k - radius - 1 >= 0) acc -= a[l * stride + (k - radius - 1) * step]!;
          if (k >= 0) out[l * stride + k * step] = acc;
        }
      }
      a = out;
    }
    return a;
  };
  const bs = blurred(sum), bw = blurred(weight);
  const local = new Float32Array(gw * gh);
  for (let i = 0; i < local.length; i++) local[i] = bw[i]! > 1e-6 ? bs[i]! / bw[i]! : 0;
  const inside: number[] = [];
  for (let i = 0; i < local.length; i++) if (weight[i]) inside.push(local[i]!);
  const target = median(inside);
  if (!(target > 0)) return;

  const scale = new Float32Array(gw * gh);
  for (let i = 0; i < scale.length; i++) scale[i] = local[i]! > 0 ? Math.min(1 + limit, Math.max(1 - limit, target / local[i]!)) : 1;
  // Looked up through a table: the pow of the sRGB curve is too slow for two million pixels.
  const table = Uint8ClampedArray.from({ length: 4096 }, (_, i) => encoded(i / 4095));
  for (let y = 0; y < h; y++) {
    const fy = Math.min(gh - 1, Math.max(0, (y + 0.5) / cell - 0.5)), iy = Math.min(gh - 2, fy | 0), ty = gh > 1 ? fy - iy : 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask.data[i]) continue;
      const fx = Math.min(gw - 1, Math.max(0, (x + 0.5) / cell - 0.5)), ix = Math.min(gw - 2, fx | 0), tx = gw > 1 ? fx - ix : 0;
      const a = Math.max(0, iy) * gw + Math.max(0, ix), b = a + (gw > 1 ? 1 : 0), c = a + (gh > 1 ? gw : 0), d = c + (b - a);
      const top = scale[a]! + (scale[b]! - scale[a]!) * tx;
      const gain = top + (scale[c]! + (scale[d]! - scale[c]!) * tx - top) * ty;
      for (let k = 0; k < 3; k++) data[i * 4 + k] = table[Math.min(4095, (LINEAR[data[i * 4 + k]!]! * gain * 4095 + 0.5) | 0)]!;
    }
  }
}
