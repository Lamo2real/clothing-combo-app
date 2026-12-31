// One dressed figure, ready to draw: each garment's cloth as its own geometry (its atlas), and all the
// buttons, soles and buckles gathered into two more, which keeps an outfit under 15 draw calls.
import { BufferAttribute, BufferGeometry, Color } from "three";
import type { SceneGarment } from "../shared/scene";
import { buildOutfit, type MaterialSpec } from "./templates";

export interface LookPart {
  garment: SceneGarment;
  cloth: MaterialSpec;
  geometry: BufferGeometry;
}

export interface Look {
  key: string;
  parts: LookPart[];
  detail: BufferGeometry | null;
  metal: BufferGeometry | null;
  mannequin: BufferGeometry;
  mannequinMaterial: { color: string; roughness: number; metalness: number };
  triangles: number;
  /** For each geometry that reaches the ground, only its low triangles: all the wet patch can show. */
  reflected: Map<BufferGeometry, BufferGeometry>;
  dispose(): void;
}

/** Nothing higher than this shows in the wet ground. */
export const REFLECTED_BELOW = 0.45;

/** Everything about an outfit that changes its shape or colour; a late atlas does not. */
export const lookKey = (garments: readonly SceneGarment[], detail: "high" | "low") =>
  detail + garments.map((g) => [g.id, g.slot, g.sub, g.template, g.fit, g.texture, g.hex].join(",")).sort().join("|");

type Range = { geometry: BufferGeometry; start: number; count: number; tint?: Color };

/**
 * On the low tier's 15 draw calls (with the body, buttons, buckles, floor and shadow) there is room for
 * ten garments of their own. Past that, the smallest things give up their photo for their plain colour
 * and are drawn with the buttons.
 */
const LOW_PARTS = 10;
const SMALL: readonly SceneGarment["template"][] = ["socks", "tie", "cap", "scarf"];

function rangeOf(geometry: BufferGeometry, material: number): Range | null {
  const g = geometry.groups.find((x) => x.materialIndex === material);
  return g ? { geometry, start: g.start, count: g.count } : null;
}

/** The cloth of one garment, sharing its vertices. */
function view({ geometry, start, count }: Range): BufferGeometry {
  const out = new BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) out.setAttribute(name, attribute);
  const index = geometry.index!.array as Uint16Array | Uint32Array;
  out.setIndex(new BufferAttribute(index.subarray(start, start + count), 1));
  return out;
}

function lowPart(geometry: BufferGeometry): BufferGeometry | null {
  const position = geometry.getAttribute("position");
  const index = geometry.index!.array;
  const keep: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t]!, b = index[t + 1]!, c = index[t + 2]!;
    if (Math.min(position.getY(a), position.getY(b), position.getY(c)) < REFLECTED_BELOW) keep.push(a, b, c);
  }
  if (!keep.length) return null;
  const out = new BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) out.setAttribute(name, attribute);
  out.setIndex(keep);
  return out;
}

const COPIED = ["position", "normal", "color"] as const;

/** Copies the triangles of several ranges into one geometry. */
function merge(ranges: Range[]): BufferGeometry | null {
  if (!ranges.length) return null;
  const data: number[][] = COPIED.map(() => []);
  const index: number[] = [];
  for (const { geometry, start, count, tint: tinted } of ranges) {
    const seen = new Map<number, number>();
    const from = geometry.index!.array;
    for (let i = start; i < start + count; i++) {
      const old = from[i]!;
      let id = seen.get(old);
      if (id === undefined) {
        id = data[0]!.length / 3;
        seen.set(old, id);
        COPIED.forEach((name, k) => {
          const a = geometry.getAttribute(name);
          const tint = name === "color" && tinted ? tinted : null;
          data[k]!.push(a.getX(old) * (tint?.r ?? 1), a.getY(old) * (tint?.g ?? 1), a.getZ(old) * (tint?.b ?? 1));
        });
      }
      index.push(id);
    }
  }
  const out = new BufferGeometry();
  COPIED.forEach((name, k) => out.setAttribute(name, new BufferAttribute(new Float32Array(data[k]!), 3)));
  out.setIndex(index);
  return out;
}

export function buildLook(garments: readonly SceneGarment[], detail: "high" | "low"): Look {
  const outfit = buildOutfit(garments, { detail });
  const byId = new Map(garments.map((g) => [g.id, g]));
  const parts: LookPart[] = [];
  const details: Range[] = [], metals: Range[] = [];
  const folded = new Set<string>();
  if (detail === "low") {
    let over = outfit.garments.filter((p) => rangeOf(p.geometry, 0)).length - LOW_PARTS;
    for (const template of SMALL) {
      const part = over > 0 && outfit.garments.find((p) => p.template === template);
      if (part) {
        folded.add(part.id);
        over--;
      }
    }
  }
  for (const part of outfit.garments) {
    const cloth = rangeOf(part.geometry, 0);
    if (cloth && folded.has(part.id)) details.push({ ...cloth, tint: new Color(byId.get(part.id)!.hex) });
    else if (cloth) parts.push({ garment: byId.get(part.id)!, cloth: part.materials[0], geometry: view(cloth) });
    const d = rangeOf(part.geometry, 1), m = rangeOf(part.geometry, 2);
    if (d) details.push(d);
    if (m) metals.push(m);
  }
  const extra = [merge(details), merge(metals)] as const;
  // The body's vertices belong to every outfit: only the triangle list is this one's own.
  const mannequin = new BufferGeometry();
  for (const [name, attribute] of Object.entries(outfit.mannequin.attributes)) mannequin.setAttribute(name, attribute);
  mannequin.setIndex(outfit.mannequin.index);
  const reflected = new Map<BufferGeometry, BufferGeometry>();
  for (const whole of [mannequin, ...parts.map((p) => p.geometry), ...extra]) {
    const low = whole && lowPart(whole);
    if (whole && low) reflected.set(whole, low);
  }
  return {
    reflected,
    key: lookKey(garments, detail),
    parts,
    detail: extra[0],
    metal: extra[1],
    mannequin,
    mannequinMaterial: outfit.mannequinMaterial,
    triangles: outfit.triangles,
    dispose() {
      // The vertices go with the whole geometries below, so these give up only their triangle lists.
      for (const low of reflected.values()) {
        for (const name of Object.keys(low.attributes)) low.deleteAttribute(name);
        low.dispose();
      }
      for (const p of parts) p.geometry.dispose();
      for (const g of extra) g?.dispose();
      for (const name of Object.keys(mannequin.attributes)) mannequin.deleteAttribute(name);
      mannequin.dispose();
    },
  };
}
