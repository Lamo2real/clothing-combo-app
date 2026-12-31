// Weaves and knits as small tiling normal maps made here, so there is no image to fetch or license
// (mannequin-3d.md 5.8). Laid over uv1, which is in metres: a weave keeps its size on every garment.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from "three";
import type { TemplateId } from "../shared/scene";
import type { Texture as Cloth } from "../shared/types";

export type Weave =
  | "jersey" | "pique" | "poplin" | "oxford" | "twill" | "denim" | "hopsack" | "linen" | "felt" | "tweed"
  | "rib" | "knit" | "cord" | "suede" | "leather";

export interface FabricLook {
  weave: Weave;
  strength: number;
  roughness: number;
  /** A soft glancing light, for napped cloth (high tier only). */
  sheen: boolean;
}

const look = (weave: Weave, strength: number, roughness: number, sheen = false): FabricLook => ({ weave, strength, roughness, sheen });

const BY_TEXTURE: Partial<Record<Cloth, FabricLook>> = {
  pique: look("pique", 0.24, 0.9), knit: look("knit", 0.22, 0.93), "heavy knit": look("rib", 0.8, 0.95),
  hopsack: look("hopsack", 0.4, 0.85), linen: look("linen", 0.45, 0.88), flannel: look("felt", 0.16, 0.95, true),
  tweed: look("tweed", 0.55, 0.95), corduroy: look("cord", 0.75, 0.9), denim: look("denim", 0.5, 0.85),
  // Worsted suiting: a fine twill and a soft light along every turn of the cloth, or it reads as matte card.
  wool: look("twill", 0.26, 0.8, true), "heavy wool": look("felt", 0.35, 0.95), suede: look("suede", 0.3, 0.95, true),
  leather: look("leather", 0.3, 0.45), silk: look("twill", 0.12, 0.5),
};

export function fabricFor(template: TemplateId, sub: string, texture: Cloth): FabricLook {
  if (["loafer", "laceup", "boot", "sneaker", "belt"].includes(template)) {
    // A shoe or belt is leather or suede by its name, whatever its texture says.
    if (sub.includes("suede") || texture === "suede") return look("suede", 0.14, 0.95);
    // Grain seen from a few metres is all but invisible on a polished shoe: more read as creased foil.
    return look("leather", 0.09, template === "sneaker" ? 0.55 : 0.4);
  }
  if (template === "watch") return look("leather", 0.2, 0.35);
  const known = BY_TEXTURE[texture];
  if (known) return known;
  if (sub.includes("polo")) return look("pique", 0.35, 0.9);
  if (sub === "oxford shirt") return look("oxford", 0.35, 0.85);
  if (template === "shirt") return look("poplin", 0.15, 0.8);
  if (template === "tee" || template === "socks") return look("jersey", 0.2, 0.9);
  if (template === "trousers" || template === "shorts") return look("twill", 0.3, 0.85);
  if (template === "knit" || template === "cardigan") return look("knit", 0.45, 0.93);
  return look("twill", 0.25, 0.82);
}

/** Metres of cloth one tile covers. Larger than life, so that a weave is still seen at full figure. */
const TILE: Record<Weave, number> = {
  jersey: 0.042, pique: 0.038, poplin: 0.024, oxford: 0.032, twill: 0.032, denim: 0.04, hopsack: 0.048,
  linen: 0.064, felt: 0.08, tweed: 0.064, rib: 0.08, knit: 0.048, cord: 0.056, suede: 0.06, leather: 0.08,
};

export const WEAVE_SIZE = 128;

/**
 * What still reads of a cloth from across the room, where the weave itself has blurred away: the nap of
 * suede, the mottle of flannel, the flecks of tweed, the slubs of linen. `amount` is how far the colour
 * moves, lighter and darker alike, so that the average stays the garment's own.
 */
const GRAIN: Record<Weave, { amount: number; at: (x: number, y: number) => number }> = (() => {
  const mottle = (p: number, seed: number) => (x: number, y: number) => noise(x * p, y * p, p, seed) * 0.65 + noise(x * p * 4, y * p * 4, p * 4, seed + 1) * 0.35;
  const soft = { amount: 0.035, at: mottle(6, 20) };
  return {
    jersey: soft, pique: soft, poplin: { amount: 0.04, at: mottle(5, 22) }, oxford: { amount: 0.1, at: mottle(28, 24) },
    twill: soft, denim: { amount: 0.3, at: (x, y) => noise(x * 40, y * 5, 40, 26) * 0.6 + noise(x * 5, y * 5, 5, 27) * 0.4 },
    hopsack: { amount: 0.2, at: mottle(24, 28) }, linen: { amount: 0.11, at: (x, y) => noise(x * 4, y * 36, 4, 30) * 0.5 + noise(x * 36, y * 4, 36, 31) * 0.5 },
    felt: { amount: 0.11, at: mottle(14, 32) }, tweed: { amount: 0.55, at: mottle(30, 34) }, rib: soft, knit: { amount: 0.06, at: mottle(14, 36) },
    cord: soft, suede: { amount: 0.3, at: mottle(5, 38) }, leather: { amount: 0.05, at: mottle(5, 40) },
  };
})();

export const grainOf = (weave: Weave) => GRAIN[weave].amount;

/** Value noise that repeats every `period` cells. */
function noise(x: number, y: number, period: number, seed: number): number {
  const hash = (i: number, j: number) => {
    const n = Math.sin((((i % period) + period) % period) * 127.1 + (((j % period) + period) % period) * 311.7 + seed * 74.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  return (hash(i, j) * (1 - sx) + hash(i + 1, j) * sx) * (1 - sy) + (hash(i, j + 1) * (1 - sx) + hash(i + 1, j + 1) * sx) * sy;
}

const wave = (t: number) => Math.sin(t * Math.PI * 2);
const bumps = (t: number) => Math.abs(Math.sin(t * Math.PI));

/** Height of the cloth at (x, y), both 0 to 1 across one tile; every pattern repeats at 1. */
const HEIGHT: Record<Weave, (x: number, y: number) => number> = {
  jersey: (x, y) => bumps(x * 10 + 0.25 * bumps(y * 14)) * 0.7 + bumps(y * 14) * 0.3,
  pique: (x, y) => bumps(x * 8 + Math.floor(y * 8) * 0.5) * bumps(y * 8),
  poplin: (x, y) => 0.5 + 0.5 * (wave(x * 12) * wave(y * 12) > 0 ? wave(x * 12) ** 2 : -(wave(y * 12) ** 2)),
  oxford: (x, y) => ((Math.floor(x * 8) + Math.floor(y * 8)) % 2 ? bumps(x * 16) : bumps(y * 16)),
  twill: (x, y) => 0.5 + 0.5 * wave((x + y) * 8),
  denim: (x, y) => 0.5 + 0.4 * wave((x + y * 2) * 8) + 0.3 * (noise(x * 48, y * 16, 16, 3) - 0.5),
  hopsack: (x, y) => ((Math.floor(x * 10) + Math.floor(y * 10)) % 2 ? bumps(x * 10) : bumps(y * 10) * 0.8),
  linen: (x, y) => noise(x * 4, y * 40, 4, 1) * 0.5 + noise(x * 40, y * 4, 40, 2) * 0.5,
  felt: (x, y) => noise(x * 24, y * 24, 24, 4) * 0.6 + noise(x * 64, y * 64, 64, 5) * 0.4,
  tweed: (x, y) => noise(x * 20, y * 20, 20, 6) * 0.6 + 0.4 * (0.5 + 0.5 * wave((x + (Math.floor(x * 8) % 2 ? y : -y)) * 8)),
  rib: (x, y) => bumps(x * 8) ** 0.6 * 0.8 + 0.2 * bumps(y * 16 + (Math.floor(x * 8) % 2) * 0.5),
  knit: (x, y) => bumps(x * 8 + 0.3 * (noise(x * 4, y * 16, 4, 10) - 0.5)) * 0.65 + 0.2 * bumps(y * 12 + Math.abs(((x * 8) % 1) - 0.5)) + 0.25 * noise(x * 32, y * 32, 32, 11),
  cord: (x) => bumps(x * 12) ** 0.5,
  suede: (x, y) => noise(x * 40, y * 40, 40, 7),
  leather: (x, y) => noise(x * 14, y * 14, 14, 8) * 0.7 + noise(x * 42, y * 42, 42, 9) * 0.3,
};

/** RGBA tangent-space normals for one tile; `strength` is left to the material's normalScale. */
export function weaveNormals(weave: Weave, size = WEAVE_SIZE): Uint8Array {
  const h = HEIGHT[weave];
  const data = new Uint8Array(size * size * 4);
  const at = (i: number, j: number) => h((((i % size) + size) % size) / size, (((j % size) + size) % size) / size);
  const grain = GRAIN[weave].at;
  let mean = 0;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) mean += grain(i / size, j / size) / (size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const dx = (at(i + 1, j) - at(i - 1, j)) * 2.2, dy = (at(i, j + 1) - at(i, j - 1)) * 2.2;
      const l = Math.hypot(dx, dy, 1), k = (j * size + i) * 4;
      data[k] = Math.round(127.5 - (dx / l) * 127.5);
      data[k + 1] = Math.round(127.5 - (dy / l) * 127.5);
      data[k + 2] = Math.round(127.5 + (1 / l) * 127.5);
      // The grain, round a middle of one half: the material spreads it over a larger patch of the cloth.
      data[k + 3] = Math.round(255 * Math.min(1, Math.max(0, 0.5 + (grain(i / size, j / size) - mean))));
    }
  }
  return data;
}

const textures = new Map<Weave, DataTexture>();

/** One texture for each weave, shared by every material and kept for the life of the page. */
export function weaveTexture(weave: Weave): DataTexture {
  let t = textures.get(weave);
  if (!t) {
    t = new DataTexture(weaveNormals(weave), WEAVE_SIZE, WEAVE_SIZE);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.magFilter = LinearFilter;
    t.minFilter = LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.channel = 1;
    t.repeat.setScalar(1 / TILE[weave]);
    t.needsUpdate = true;
    textures.set(weave, t);
  }
  return t;
}
