// Pixel maths on plain typed arrays: masks, hole and edge filling, resampling. No canvas, so it runs in Node.

/** RGBA, straight alpha, rows from the top: the layout of ImageData. */
export interface Raster { data: Uint8ClampedArray; width: number; height: number }

export interface Mask { data: Uint8Array; width: number; height: number }

export interface Box { x0: number; y0: number; x1: number; y1: number }

export const raster = (width: number, height: number): Raster => ({ data: new Uint8ClampedArray(width * height * 4), width, height });

/** 1 where the photo is at least half opaque. */
export function alphaMask(r: Raster, threshold = 128): Mask {
  const data = new Uint8Array(r.width * r.height);
  for (let i = 0; i < data.length; i++) data[i] = r.data[i * 4 + 3]! >= threshold ? 1 : 0;
  return { data, width: r.width, height: r.height };
}

/** Keeps the largest connected piece (and any at least `share` of its size): crumbs of background go. */
export function mainPieces(mask: Mask, share = 0.2): Mask {
  const { data, width: w, height: h } = mask;
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  const sizes = [0];
  for (let start = 0; start < data.length; start++) {
    if (!data[start] || label[start]) continue;
    const id = sizes.length;
    let top = 0, size = 0;
    stack[top++] = start;
    label[start] = id;
    while (top) {
      const i = stack[--top]!;
      size++;
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j >= 0 && j < data.length && data[j] && !label[j]) {
          label[j] = id;
          stack[top++] = j;
        }
      }
    }
    sizes.push(size);
  }
  const least = sizes.reduce((a, b) => Math.max(a, b), 0) * share;
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = label[i] && sizes[label[i]!]! >= least ? 1 : 0;
  return { data: out, width: w, height: h };
}

/** Fills background that does not touch the border: a logo the cut-out ate, a buttonhole. */
export function fillHoles(mask: Mask): Mask {
  const { data, width: w, height: h } = mask;
  const outside = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let top = 0;
  const push = (i: number) => {
    if (!data[i] && !outside[i]) {
      outside[i] = 1;
      stack[top++] = i;
    }
  };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (top) {
    const i = stack[--top]!;
    const x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < w * (h - 1)) push(i + w);
  }
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = outside[i] ? 0 : 1;
  return { data: out, width: w, height: h };
}

/** Shrinks the mask by r pixels (square element), which takes the halo of the old background with it. */
export function erode(mask: Mask, r: number): Mask {
  const { data, width: w, height: h } = mask;
  if (r <= 0) return mask;
  const mid = new Uint8Array(w * h), out = new Uint8Array(w * h);
  const pass = (src: Uint8Array, dst: Uint8Array, lines: number, length: number, step: number, stride: number) => {
    for (let l = 0; l < lines; l++) {
      let run = 0;
      for (let k = 0; k < length + r; k++) {
        run = k < length && src[l * stride + k * step] ? run + 1 : 0;
        const at = k - r;
        if (at >= 0 && at < length) dst[l * stride + at * step] = run >= 2 * r + 1 ? 1 : 0;
      }
    }
  };
  pass(data, mid, h, w, 1, w);
  pass(mid, out, w, h, w, 1);
  return { data: out, width: w, height: h };
}

export function bounds(mask: Mask): Box | null {
  const { data, width: w, height: h } = mask;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!data[y * w + x]) continue;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    y1 = y;
  }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

export function count(mask: Mask): number {
  let n = 0;
  for (let i = 0; i < mask.data.length; i++) n += mask.data[i]!;
  return n;
}

/**
 * Gives every pixel outside `known` the colour of the nearest known one, in place and opaque. It is both the
 * edge clamp of the photo (a sample just off the garment reads its edge) and the dilation of the atlas.
 * Two sweeps of nearest-source propagation: exact enough, and linear.
 */
export function fillFrom(r: Raster, known: Uint8Array): void {
  const { data, width: w, height: h } = r;
  const src = new Int32Array(w * h).fill(-1);
  const dist = new Float32Array(w * h).fill(Infinity);
  for (let i = 0; i < known.length; i++) if (known[i]) { src[i] = i; dist[i] = 0; }
  const take = (i: number, x: number, y: number, j: number) => {
    const s = src[j]!;
    if (s < 0) return;
    const dx = x - (s % w), dy = y - ((s / w) | 0);
    const d = dx * dx + dy * dy;
    if (d < dist[i]!) { dist[i] = d; src[i] = s; }
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!dist[i]) continue;
      if (x > 0) take(i, x, y, i - 1);
      if (y > 0) {
        take(i, x, y, i - w);
        if (x > 0) take(i, x, y, i - w - 1);
        if (x < w - 1) take(i, x, y, i - w + 1);
      }
    }
    for (let x = w - 2; x >= 0; x--) if (dist[y * w + x]) take(y * w + x, x, y, y * w + x + 1);
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (!dist[i]) continue;
      if (x < w - 1) take(i, x, y, i + 1);
      if (y < h - 1) {
        take(i, x, y, i + w);
        if (x > 0) take(i, x, y, i + w - 1);
        if (x < w - 1) take(i, x, y, i + w + 1);
      }
    }
    for (let x = 1; x < w; x++) if (dist[y * w + x]) take(y * w + x, x, y, y * w + x - 1);
  }
  for (let i = 0; i < src.length; i++) {
    const s = src[i]!;
    if (s >= 0 && s !== i) {
      data[i * 4] = data[s * 4]!;
      data[i * 4 + 1] = data[s * 4 + 1]!;
      data[i * 4 + 2] = data[s * 4 + 2]!;
    }
    data[i * 4 + 3] = 255;
  }
}

/** Bilinear RGB at pixel coordinates (pixel centres at .5), written into out[0..2]. */
export function bilinear(r: Raster, x: number, y: number, out: Float32Array | number[]): void {
  const { data, width: w, height: h } = r;
  const fx = Math.min(w - 1, Math.max(0, x - 0.5)), fy = Math.min(h - 1, Math.max(0, y - 0.5));
  const ix = Math.min(w - 2, fx | 0), iy = Math.min(h - 2, fy | 0);
  const tx = w > 1 ? fx - ix : 0, ty = h > 1 ? fy - iy : 0;
  const a = (Math.max(0, iy) * w + Math.max(0, ix)) * 4;
  const b = a + (w > 1 ? 4 : 0), c = a + (h > 1 ? w * 4 : 0), d = c + (b - a);
  for (let k = 0; k < 3; k++) {
    const top = data[a + k]! + (data[b + k]! - data[a + k]!) * tx;
    const bottom = data[c + k]! + (data[d + k]! - data[c + k]!) * tx;
    out[k] = top + (bottom - top) * ty;
  }
}

/** Box filter down by a whole factor, colours weighted by alpha so the background does not bleed in. */
export function shrinkBy(r: Raster, factor: number): Raster {
  if (factor <= 1) return r;
  const w = Math.max(1, Math.floor(r.width / factor)), h = Math.max(1, Math.floor(r.height / factor));
  const out = raster(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let cr = 0, cg = 0, cb = 0, ca = 0;
    for (let dy = 0; dy < factor; dy++) for (let dx = 0; dx < factor; dx++) {
      const i = ((y * factor + dy) * r.width + x * factor + dx) * 4;
      const a = r.data[i + 3]!;
      cr += r.data[i]! * a;
      cg += r.data[i + 1]! * a;
      cb += r.data[i + 2]! * a;
      ca += a;
    }
    const o = (y * w + x) * 4;
    if (ca) {
      out.data[o] = cr / ca;
      out.data[o + 1] = cg / ca;
      out.data[o + 2] = cb / ca;
    }
    out.data[o + 3] = ca / (factor * factor);
  }
  return out;
}

/** The mask turned by -angle about its centre (so a garment rotated by `angle` stands upright), on a canvas that holds all of it. */
export function turnMask(mask: Mask, angle: number): { mask: Mask; toSource(x: number, y: number): [number, number] } {
  const { data, width: w, height: h } = mask;
  const c = Math.cos(angle), s = Math.sin(angle);
  const W = Math.ceil(Math.abs(w * c) + Math.abs(h * s)), H = Math.ceil(Math.abs(w * s) + Math.abs(h * c));
  const toSource = (x: number, y: number): [number, number] => {
    const dx = x - W / 2, dy = y - H / 2;
    return [w / 2 + dx * c - dy * s, h / 2 + dx * s + dy * c];
  };
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const dy = y + 0.5 - H / 2;
    let sx = w / 2 + (0.5 - W / 2) * c - dy * s, sy = h / 2 + (0.5 - W / 2) * s + dy * c;
    for (let x = 0; x < W; x++, sx += c, sy += s) {
      if (sx >= 0 && sy >= 0 && sx < w && sy < h) out[y * W + x] = data[(sy | 0) * w + (sx | 0)]!;
    }
  }
  return { mask: { data: out, width: W, height: H }, toSource };
}
