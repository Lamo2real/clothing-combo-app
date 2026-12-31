// Demo outfits for the dev harness (web/dev/scene.html), taken from the passing fixtures of
// docs/research/style.md section 6, with stripe, check and weave atlases drawn here. Not in the app.
import { PALETTE } from "../engine/palette";
import type { SceneGarment } from "../shared/scene";
import type { Fit, Slot, Texture } from "../shared/types";
import { Y0, segPoint } from "./body";
import { flatPattern, templateFor } from "./templates";
import { topStyle } from "./templates/styles";
import { torsoShape } from "./templates/tops";

export interface Weaving {
  kind: "stripe" | "check" | "herringbone" | "twill" | "hopsack" | "denim" | "flannel";
  /** The second yarn. */
  with?: string;
}

export interface DemoGarment extends SceneGarment {
  weaving?: Weaving;
}

export interface DemoOutfit {
  name: string;
  garments: DemoGarment[];
}

const hexOf = (colour: string) => PALETTE.find((p) => p.name === colour)!.hex;

interface Extra { fit?: Fit; texture?: Texture; weaving?: Weaving }

function piece(slot: Slot, sub: string, colour: string, extra: Extra = {}): DemoGarment {
  const fit = extra.fit ?? "straight", texture = extra.texture ?? "smooth";
  const id = [sub, colour, fit, texture, extra.weaving?.kind ?? "plain"].join("-").replaceAll(" ", "_");
  return { id, slot, sub, template: templateFor(sub)!, fit, texture, hex: hexOf(colour), weaving: extra.weaving };
}

const base = (sub: string, colour: string, extra?: Extra) => piece("base", sub, colour, extra);
const mid = (sub: string, colour: string, extra?: Extra) => piece("mid", sub, colour, extra);
const outer = (sub: string, colour: string, extra?: Extra) => piece("outer", sub, colour, extra);
const coat = (sub: string, colour: string, extra?: Extra) => piece("coat", sub, colour, extra);
const legs = (sub: string, colour: string, extra?: Extra) => piece("bottom", sub, colour, extra);
const shoes = (sub: string, colour: string) =>
  piece("shoes", sub, colour, { texture: sub.includes("suede") ? "suede" : sub.startsWith("running") ? "smooth" : "leather" });
const belt = (sub: string, colour: string) => piece("belt", sub, colour, { texture: sub.startsWith("suede") ? "suede" : "leather" });
const socks = (colour: string) => piece("socks", "socks", colour);
const tie = (sub: string, colour: string) => piece("accessory", sub, colour, { texture: sub === "tie" ? "silk" : "knit" });
// The colour of a watch's photo is its strap's, mostly.
const watch = () => piece("watch", "dress watch", "dark brown");

const flannel: Extra = { texture: "flannel", weaving: { kind: "flannel" } };
const hopsack: Extra = { texture: "hopsack", weaving: { kind: "hopsack" } };
const denim: Extra = { texture: "denim", weaving: { kind: "denim" } };

export const DEMO: DemoOutfit[] = [
  { name: "Cream knit, navy trousers", garments: [
    base("knit polo", "cream", { texture: "knit" }), legs("chinos", "navy", { fit: "wide" }),
    shoes("suede loafers", "dark brown"), belt("suede belt", "dark brown"), watch()] },
  { name: "Summer linen", garments: [
    base("linen shirt", "light blue", { texture: "linen" }), legs("linen trousers", "tan", { fit: "relaxed", texture: "linen" }),
    shoes("suede loafers", "brown"), belt("suede belt", "brown")] },
  { name: "Suede blouson, stone chinos", garments: [
    base("oxford shirt", "light blue"), mid("fine knit sweater", "navy", { texture: "knit" }),
    outer("blouson", "tobacco", { texture: "suede" }), legs("chinos", "stone"), shoes("suede chukka", "dark brown")] },
  { name: "Tobacco hopsack, cream trousers", garments: [
    base("long-sleeve knit polo", "navy", { texture: "knit" }), outer("unstructured blazer", "tobacco", hopsack),
    legs("chinos", "cream", { fit: "wide" }), shoes("leather loafers", "dark brown"), belt("leather belt", "dark brown"), watch()] },
  { name: "Navy jacket, grey flannel", garments: [
    base("oxford shirt", "light blue"), outer("sport coat", "navy", hopsack), legs("flannel trousers", "mid grey", { ...flannel, fit: "wide" }),
    shoes("leather loafers", "dark brown"), belt("leather belt", "dark brown"), socks("mid grey")] },
  { name: "Stripe and check", garments: [
    base("oxford shirt", "white", { weaving: { kind: "stripe", with: "#5d7fae" } }),
    outer("sport coat", "navy", { texture: "wool", weaving: { kind: "check", with: "#8c9bb8" } }),
    legs("chinos", "beige"), shoes("leather loafers", "brown"), belt("leather belt", "brown"), watch()] },
  { name: "Camel overcoat", garments: [
    base("oxford shirt", "white"), mid("fine knit sweater", "mid grey", { texture: "knit" }),
    coat("wool overcoat", "camel", { texture: "heavy wool", weaving: { kind: "herringbone" } }),
    legs("flannel trousers", "charcoal", flannel), shoes("derby", "dark brown"), belt("leather belt", "dark brown")] },
  { name: "Tweed for dinner", garments: [
    base("dress shirt", "light blue"), mid("fine knit sweater", "cream", { texture: "knit" }),
    outer("sport coat", "dark brown", { texture: "tweed", weaving: { kind: "herringbone", with: "#8a6b50" } }),
    legs("flannel trousers", "mid grey", flannel), shoes("chelsea boots", "dark brown")] },
  { name: "Midnight suit", garments: [
    base("dress shirt", "white"), tie("tie", "burgundy"), outer("suit jacket", "midnight navy", { texture: "wool" }),
    legs("suit trousers", "midnight navy", { texture: "wool" }), shoes("oxford shoes", "black"), belt("leather belt", "black"),
    socks("midnight navy"), watch()] },
  { name: "Beige linen suit", garments: [
    base("dress shirt", "white"), outer("linen suit jacket", "beige", { texture: "linen", fit: "relaxed" }),
    legs("linen trousers", "beige", { texture: "linen", fit: "relaxed" }), shoes("derby", "dark brown"), belt("leather belt", "dark brown")] },
  { name: "Charcoal and navy", garments: [
    base("dress shirt", "white"), tie("knit tie", "navy"), outer("suit jacket", "charcoal", flannel), legs("suit trousers", "charcoal", flannel),
    coat("wool overcoat", "navy", { texture: "heavy wool" }), shoes("oxford shoes", "black"), socks("charcoal")] },
  { name: "Trench, forest knit", garments: [
    base("oxford shirt", "white"), mid("fine knit sweater", "forest green", { texture: "knit" }),
    coat("trench coat", "beige", { weaving: { kind: "twill" } }), legs("chinos", "charcoal"), shoes("derby", "dark brown")] },
  { name: "Tobacco casual suit", garments: [
    base("knit polo", "light blue", { texture: "knit" }), outer("casual suit jacket", "tobacco"), legs("casual suit trousers", "tobacco"),
    shoes("suede loafers", "dark brown"), belt("suede belt", "dark brown")] },
  { name: "Cardigan for the journey", garments: [
    base("pique polo", "navy", { texture: "pique" }), mid("cardigan", "mid grey", { texture: "knit" }),
    legs("chinos", "stone", { fit: "relaxed" }), shoes("minimal leather sneakers", "white")] },
  { name: "Overshirt and denim", garments: [
    base("t-shirt", "white"), mid("overshirt", "olive", { fit: "relaxed", texture: "flannel" }), legs("jeans", "indigo denim", denim),
    shoes("suede chukka", "brown"), watch()] },
  { name: "Warm evening", garments: [
    base("knit polo", "white", { texture: "knit" }), legs("tailored shorts", "navy"), shoes("suede loafers", "tan"), watch()] },
];

// ------------------------------------------------------------------------------------------ atlases

/** Metres each part of an atlas covers: the body of a top, its sleeves, a pelvis, a leg. */
function sizeOf(legsAtlas: boolean, width: number, top: number): [number, number] {
  const whole = width > 0.9;
  if (legsAtlas) return whole ? [1.0, 0.26] : [0.5, 0.86];
  return whole ? [1.04, top > 0 ? 0.66 : 0.76] : [0.34, 0.65];
}

const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const frac = (x: number) => x - Math.floor(x);
const hash = (x: number, y: number) => frac(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);

/** How much of the second yarn (or of a shade) shows at (x, y) metres: -1 darker, 0 the cloth, 1 lighter. */
function yarn(kind: Weaving["kind"], x: number, y: number): number {
  const speck = hash(Math.floor(x * 420), Math.floor(y * 420)) - 0.5;
  switch (kind) {
    case "stripe": return frac(x / 0.016) < 0.28 ? 1 : 0;
    case "check": {
      // A windowpane: one broad line and a faint one beside it, both ways.
      const line = (t: number) => (frac(t / 0.074) < 0.06 ? 1 : frac(t / 0.074 + 0.16) < 0.035 ? 0.55 : 0);
      return Math.min(1, line(x) + line(y)) + speck * 0.12;
    }
    case "herringbone": {
      // As woven: seen from across a room it is a soft shimmer, not a pattern of arrows.
      const column = Math.floor(x / 0.011), slope = column % 2 ? 1 : -1;
      return (frac((y + slope * x) / 0.008) < 0.5 ? 0.1 : -0.07) + speck * 0.26;
    }
    case "twill": return (frac((x + y) / 0.006) < 0.5 ? 0.1 : -0.06) + speck * 0.1;
    case "hopsack": return ((Math.floor(x / 0.0045) + Math.floor(y / 0.0045)) % 2 ? 0.16 : -0.14) + speck * 0.2;
    case "denim": return (frac((x + 1.6 * y) / 0.0075) < 0.4 ? 0.2 : -0.05) + speck * 0.34;
    case "flannel": return speck * 0.1 + (hash(Math.floor(x * 110), Math.floor(y * 110)) - 0.5) * 0.08;
  }
}

/**
 * Where a place on a made-up body lies on the flat cloth, in metres: across from the centre front and up.
 * Painting by angle and height alone would bend a check into arches over the shoulders.
 */
function onCloth(g: DemoGarment): (m: number, th: number) => [number, number] {
  const grid = torsoShape(topStyle(g), { tucked: false }, false);
  const R = 0.155;
  const point = (m: number, th: number) => segPoint("torso", m, th, grid.get(m, th));
  return (m, th) => {
    if (m <= Y0) return [th * R, -m];
    const p = point(m, th);
    // Over the shoulder the cloth is followed along its surface, and across stays across.
    let up = Y0, prev = point(Y0, th);
    for (let i = 1; i <= 8; i++) {
      const next = point(Y0 + ((m - Y0) * i) / 8, th);
      up += Math.hypot(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]);
      prev = next;
    }
    // Front and back meet at the shoulder seam: without this the lines forked there.
    const near = Math.min(1, Math.max(0, (Math.abs(th) - Math.PI / 2 + 0.6) / 0.6));
    const across = Math.asin(Math.min(1, Math.abs(p[0]) / (R * 1.15)));
    const back = Math.min(1, Math.max(0, (Math.PI / 2 + 0.6 - Math.abs(th)) / 0.6));
    const side = across + (Math.PI / 2 - across) * Math.min(near, back) ** 2 * (3 - 2 * Math.min(near, back));
    const flat = Math.sign(th) * R * (Math.abs(th) <= Math.PI / 2 ? side : Math.PI - side);
    const t = Math.min(1, (m - Y0) / 0.05);
    return [th * R + (flat - th * R) * t, -up];
  };
}

/** The atlas of a garment with a weaving, as RGBA pixels of `size` x `size`. */
export function paintAtlas(g: DemoGarment, size: number): Uint8ClampedArray<ArrayBuffer> {
  const base = rgbOf(g.hex);
  const { kind, with: second } = g.weaving!;
  // A shade of the cloth itself when no second yarn is named.
  const light = second ? rgbOf(second) : (base.map((c) => c + (255 - c) * 0.3) as [number, number, number]);
  const regions = flatPattern(g.template, g.fit, { sub: g.sub }).regions;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i++) data.set([...base, 255], i * 4);
  const legsAtlas = g.template === "trousers" || g.template === "shorts";
  // Only lines show where they run; a grain looks the same however it is laid.
  const laid = !legsAtlas && (kind === "check" || kind === "stripe") ? onCloth(g) : null;
  for (const r of regions) {
    const [wide, tall] = sizeOf(legsAtlas, r.u1 - r.u0, r.v0);
    const width = (r.u1 - r.u0) * size, height = (r.v1 - r.v0) * size;
    // A little beyond each region, so that filtering never reads plain cloth into the edge.
    for (let j = Math.max(0, Math.floor(r.v0 * size) - 2); j < Math.min(size, Math.ceil(r.v1 * size) + 2); j++) {
      for (let i = Math.max(0, Math.floor(r.u0 * size) - 2); i < Math.min(size, Math.ceil(r.u1 * size) + 2); i++) {
        let x = ((i - r.u0 * size) / width - 0.5) * wide, y = ((j - r.v0 * size) / height) * tall;
        if (laid && r.u1 - r.u0 > 0.9) {
          const m = 1.59 + ((j / size - r.v0) / (r.v1 - r.v0)) * (topStyle(g).hem - 0.07 - 1.59);
          [x, y] = laid(m, ((i / size - r.u0) / (r.u1 - r.u0) - 0.5) * Math.PI * 2);
        }
        const t = yarn(kind, x, y);
        const k = (j * size + i) * 4;
        for (let c = 0; c < 3; c++) data[k + c] = t >= 0 ? base[c]! + (light[c]! - base[c]!) * t : base[c]! * (1 + t * 0.55);
      }
    }
  }
  return data;
}
