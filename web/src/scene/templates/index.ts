/**
 * The only definition of each garment's shape, panels and landmark names (docs/CONTRACTS.md, "3D").
 * The renderer and the photo baker both import from here and copy nothing.
 *
 * Renderer
 *   buildOutfit(garments, { detail?: "high" | "low" }) -> { garments, mannequin, mannequinMaterial, triangles }
 *     garments[i]  { id, slot, template, geometry, materials, atlasSize, triangles, covers }, inner layers
 *                  first. covers(segment, m, angle) says what the garment hides (body.ts coordinates).
 *     geometry     indexed BufferGeometry: position, normal, uv (atlas), uv1 (fabric, metres, for tiling
 *                  normal maps), color (tint and baked occlusion, linear). Groups use materialIndex
 *                  0 cloth, 1 detail, 2 metal, only those the garment has.
 *     materials    three plain descriptions, indexed by materialIndex. Every one: MeshStandardMaterial,
 *                  vertexColors true, side DoubleSide. `map: true` (cloth) takes the garment's atlas:
 *                  set material.color to white once the atlas is on it, keep `color` until then.
 *     mannequin    the body with everything the clothes hide left out (shares its vertex buffers).
 *     Geometries are cached by outfit and shared between calls; calling dispose() on one only frees its
 *     GPU copy, and three uploads it again when it is next drawn.
 *   The atlas UV origin is the top left of the image (as in glTF): set texture.flipY = false, or pass
 *   ImageBitmaps unflipped, and texture.colorSpace = SRGBColorSpace.
 *
 * Baker
 *   flatPattern(template, fit, { sub, pattern }) -> { atlasSize, regions, panels, sample(u, v) }
 *     panels       "front" and "back" (shoes and accessories: "front" only, the photo's bounding box, with
 *                  four extreme points and no triangles).
 *                  Each has landmarks (0 to 1 from the top left of the panel), an outline and triangles
 *                  by landmark name. "Left" is always the wearer's left.
 *     sample(u, v) for an atlas texel (0 to 1 from the top left): the panel and photo position in the
 *                  ideal flat-lay, two weighted samples across a side seam, none where the atlas is
 *                  unused. Warp ideal to real with the landmark triangles, then read the photo.
 *
 *     Pass the same `sub` the garment is drawn with: it sets sleeve and hem lengths, so the atlas layout
 *     of a long-sleeve polo, a parka or joggers differs from the template's default.
 *     Atlas layout: tops keep the body in the upper 64.5% and the sleeves below it (wearer's left on the
 *     right); trousers keep the pelvis in the top 23.5% and the legs below, in the same order.
 *
 * Both
 *   templateFor(sub) -> TemplateId for every subcategory of docs/research/style.md section 2.
 */
import { BufferGeometry, Color } from "three";
import { buildMannequin } from "../body";
import type { SceneGarment, TemplateId } from "../../shared/scene";
import type { Slot, Texture } from "../../shared/types";
import { Stack } from "./layers";
import type { Hidden, Rgb } from "./mesh";
import { buildTop, type Built } from "./tops";
import { buildBottom } from "./bottoms";
import { buildShoes } from "./shoes";
import { buildBelt, buildCap, buildScarf, buildSocks, buildTie, buildWatch } from "./accessories";
import { atlasSizeOf } from "./pattern";
import { shoeKind, topStyle } from "./styles";

export { flatPattern, atlasSizeOf, patternOf } from "./pattern";
export type { FlatPattern, Panel, PanelSide, PatternOptions, Sample } from "./pattern";
export { templateFor, SUBCATEGORIES } from "./styles";

export interface MaterialSpec {
  role: "cloth" | "detail" | "metal";
  /** Takes the garment's baked atlas. */
  map: boolean;
  /** Base colour while there is no atlas; white where the vertex colours carry the colour. */
  color: string;
  roughness: number;
  metalness: number;
  /** Which procedural weave to tile over uv1, if the renderer uses normal maps. */
  fabric: Texture | null;
}

export interface OutfitPart {
  id: string;
  slot: Slot;
  template: TemplateId;
  geometry: BufferGeometry;
  materials: [cloth: MaterialSpec, detail: MaterialSpec, metal: MaterialSpec];
  atlasSize: number;
  triangles: number;
  covers: Hidden;
}

export interface Outfit3D {
  /** Inner layers first. */
  garments: OutfitPart[];
  mannequin: BufferGeometry;
  mannequinMaterial: { color: string; roughness: number; metalness: number };
  /** Everything drawn: mannequin and garments. */
  triangles: number;
}

/** A display mannequin in satin warm stone: clearly not skin. Its finish is the detail material's, so that the shoes' ankles join it unseen. */
export const MANNEQUIN_MATERIAL = { color: "#b3a492", roughness: 0.5, metalness: 0.05 };

const ROUGHNESS: Record<Texture, number> = {
  smooth: 0.84, pique: 0.9, knit: 0.93, "heavy knit": 0.95, hopsack: 0.85, linen: 0.88, flannel: 0.95, tweed: 0.95,
  corduroy: 0.9, denim: 0.85, wool: 0.82, "heavy wool": 0.95, suede: 0.95, leather: 0.42, silk: 0.5,
};

const rgb = (c: Color): Rgb => [c.r, c.g, c.b];
const hex = (h: string) => new Color(h);
const scaled = (h: string, k: number): Rgb => rgb(hex(h).multiplyScalar(k));

function coloursFor(g: SceneGarment, ankle = MANNEQUIN_MATERIAL.color) {
  const own = hex(g.hex);
  const light = own.r * 0.2126 + own.g * 0.7152 + own.b * 0.0722 > 0.3;
  const kind = shoeKind(g.sub);
  const sporty = kind === "sneaker" || kind === "runner";
  const tailored = g.template === "blazer" || g.template === "coat";
  const sole = sporty ? "#e4e1da" : kind === "chukka" ? "#9c7d55" : kind === "loafer" ? "#3c281b" : "#21160f";
  const button = g.template === "shirt" ? (light ? "#cfc9ba" : "#e2ded3") : null;
  // Horn that takes a little of the cloth's colour: near black on pale coats, the buttons read as holes.
  const horn = tailored || g.template === "cardigan" || g.template === "waistcoat" ? new Color("#4d3a2a").lerp(own, 0.3) : null;
  return {
    button: button ? rgb(hex(button)) : horn ? rgb(horn) : scaled(g.hex, light ? 0.55 : 0.7),
    metal: rgb(hex(g.sub === "suede belt" ? "#a98f5c" : "#b9babf")),
    trim: scaled(g.hex, light ? 0.6 : 0.5),
    stitch: g.sub === "jeans" ? rgb(hex("#a9793c")) : scaled(g.hex, light ? 0.75 : 1.5),
    sole: rgb(hex(sole)),
    lace: sporty ? rgb(hex("#e9e6df")) : scaled(g.hex, 0.55),
    lining: rgb(hex("#17110e")),
    dark: rgb(hex("#1c1c1f")),
    face: rgb(hex("#e8e6e0")),
    own: rgb(own),
    /** What is seen inside the mouth of a shoe: the sock, or the mannequin's own ankle. */
    skin: rgb(hex(ankle)),
  };
}

function materialsFor(g: SceneGarment): OutfitPart["materials"] {
  const shoe = ["loafer", "laceup", "boot", "sneaker"].includes(g.template);
  const roughness = g.template === "watch" ? 0.3 : ROUGHNESS[g.texture];
  return [
    { role: "cloth", map: true, color: g.hex, roughness, metalness: 0, fabric: g.texture },
    { role: "detail", map: false, color: "#ffffff", roughness: shoe ? 0.6 : 0.55, metalness: 0, fabric: null },
    { role: "metal", map: false, color: "#ffffff", roughness: 0.32, metalness: 0.75, fabric: null },
  ];
}

const SHOES = new Set<TemplateId>(["loafer", "laceup", "boot", "sneaker"]);
const MID: Partial<Record<TemplateId, number>> = { waistcoat: 8, knit: 8.1, cardigan: 8.2, overshirt: 8.3, hooded: 8.4, blazer: 9, blouson: 9.1, coat: 10 };

/** Base tops go inside the trousers when a belt is worn, and a shirt also under a jacket or coat. */
function tuckedIn(g: SceneGarment, all: readonly SceneGarment[]) {
  if (g.slot !== "base" || !all.some((x) => x.template === "trousers" || x.template === "shorts")) return false;
  // Belted, or with anything over it: a shirt tail hanging below a sweater reads as a second garment.
  return all.some((x) => x.template === "belt" || MID[x.template] !== undefined);
}

const CLOSED_NECK = new Set<TemplateId>(["knit", "hooded"]);
const COLLARED = new Set<TemplateId>(["blazer", "coat", "blouson", "overshirt"]);

/** Position in the stack, innermost first. */
function rank(g: SceneGarment, all: readonly SceneGarment[]): number {
  const t = g.template;
  if (t === "socks") return 1;
  if (SHOES.has(t)) return 2;
  if (t === "trousers" || t === "shorts") return 4;
  if (t === "belt") return 5;
  if (t === "tie") return all.some((x) => x.template === "shirt" && !tuckedIn(x, all)) ? 6.5 : 3.5;
  if (t === "scarf") return 11;
  if (t === "watch") return 12;
  if (t === "cap") return 13;
  return MID[t] ?? (tuckedIn(g, all) ? 3 : 6);
}

interface Cached { parts: (Omit<OutfitPart, "id" | "slot"> & { covers: Hidden })[]; mannequin: BufferGeometry; triangles: number }
const cache = new Map<string, Cached>();
const CACHE_SIZE = 12;

/** Dresses the mannequin a piece at a time: each `yield` is a place where the page may draw and listen. */
function* dress(sorted: readonly SceneGarment[], detail: number, cut: boolean): Generator<void, Cached> {
  const stack = new Stack();
  const has = (...t: TemplateId[]) => sorted.some((x) => t.includes(x.template));
  const socks = sorted.find((x) => x.template === "socks");
  const long = sorted.find((x) => x.template === "trousers");
  // Without socks, what shows between a long trouser hem and the shoe is a sock in the trousers' own shade.
  const ankle = socks?.hex ?? (long && `#${hex(long.hex).multiplyScalar(0.45).getHexString()}`);
  const make = (g: SceneGarment): Built => {
    const colours = coloursFor(g, ankle);
    switch (g.template) {
      case "trousers":
      case "shorts": return buildBottom(g, stack, colours, detail);
      case "loafer":
      case "laceup":
      case "boot":
      case "sneaker": return buildShoes(g, stack, colours, detail, socks ? undefined : long ? "shaded" : "bare");
      case "belt": return buildBelt(stack, colours);
      case "watch": return buildWatch(g, colours);
      case "tie": return buildTie(stack);
      case "scarf": return buildScarf(stack);
      case "cap": return buildCap();
      case "socks": return buildSocks(g, stack, !has("loafer", "laceup", "boot", "sneaker"));
      default: {
        const over = sorted.filter((x) => x !== g && rank(x, sorted) > rank(g, sorted) && MID[x.template] !== undefined);
        return buildTop(g, stack, {
          tucked: tuckedIn(g, sorted),
          covered: over.length > 0,
          underKnit: over.some((x) => CLOSED_NECK.has(x.template)),
          // A cardigan's open neck takes a shirt's collar in the same way: pressed in, or the two cross in teeth.
          underCollar: over.some((x) => COLLARED.has(x.template) || (g.slot === "base" && x.template === "cardigan")),
          shut: over.some((x) => x.template === "coat" && topStyle(x).buttonY === undefined),
          // A blouson's rib sits at the waist: nothing under it may hang below.
          hemFloor: over.some((x) => x.template === "blouson") ? topStyle(over.find((x) => x.template === "blouson")!).hem + 0.008 : 0,
          tie: has("tie"),
          detail,
        }, colours);
      }
    }
  };
  const built: Built[] = [];
  for (const g of sorted) {
    built.push(make(g));
    yield;
  }

  const hiddenFrom = (first: number): Hidden => {
    const over = cut ? built.slice(first).map((b) => b.covers) : [];
    return (seg, m, th) => over.some((c) => c(seg, m, th));
  };
  /**
   * The soft shade where one layer ends on another: just under a jacket's hem, along the edges of an open
   * front, above a cuff. Asked in centimetre cells and remembered, or it would double the build.
   */
  const shadeFrom = (first: number) => {
    if (!cut || first >= built.length) return undefined;
    const covered = hiddenFrom(first);
    const known = new Map<number, number>();
    return (seg: number, m: number, th: number) => {
      const i = Math.round(m * 80), j = Math.round(th * 12);
      const key = seg + 8 * (j + 64 + 128 * (i + 256));
      let light = known.get(key);
      if (light === undefined) {
        const y = i / 80, a = j / 12;
        const trunk = seg === 0 || seg === 3 || seg === 4;
        if (trunk && covered(0, y + 0.02, a)) light = 0.66;
        else if (trunk && covered(0, y + 0.045, a)) light = 0.86;
        else if (seg === 0 && (covered(0, y, a + 0.14) || covered(0, y, a - 0.14))) light = 0.82;
        else if ((seg === 1 || seg === 2) && covered(seg, y - 0.025, a)) light = 0.76;
        else light = 1;
        known.set(key, light);
      }
      return light;
    };
  };

  const parts: Cached["parts"] = [];
  for (const [i, g] of sorted.entries()) {
    const geometry = built[i]!.builder.build(hiddenFrom(i + 1), shadeFrom(i + 1));
    parts.push({ template: g.template, geometry, materials: materialsFor(g), atlasSize: atlasSizeOf(g.template), triangles: geometry.index!.count / 3, covers: built[i]!.covers });
    yield;
  }

  const man = buildMannequin();
  const hidden = hiddenFrom(0);
  const index = man.geometry.index!.array;
  const gone = new Uint8Array(man.seg.length);
  for (let i = 0; i < gone.length; i++) if (man.seg[i]! >= 0 && hidden(man.seg[i]!, man.m[i]!, man.th[i]!)) gone[i] = 1;
  const keep: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    if (!(gone[index[t]!] && gone[index[t + 1]!] && gone[index[t + 2]!])) keep.push(index[t]!, index[t + 1]!, index[t + 2]!);
  }
  const mannequin = new BufferGeometry();
  mannequin.setAttribute("position", man.geometry.getAttribute("position"));
  mannequin.setAttribute("normal", man.geometry.getAttribute("normal"));
  mannequin.setIndex(keep);
  return { parts, mannequin, triangles: keep.length / 3 + parts.reduce((n, p) => n + p.triangles, 0) };
}

export interface OutfitOptions {
  /** "low" roughly halves the garments' triangles, for weak phones. */
  detail?: "high" | "low";
  /** false keeps what outer layers hide: for checking the layering, not for drawing. */
  cut?: boolean;
}

function* remembered(garments: readonly SceneGarment[], options: OutfitOptions): Generator<void, [Cached, SceneGarment[]]> {
  const detail = options.detail === "low" ? 0.68 : 1;
  const cut = options.cut ?? true;
  const sorted = [...garments].sort((a, b) => rank(a, garments) - rank(b, garments) || a.template.localeCompare(b.template));
  const key = `${detail},${cut},` + sorted.map((g) => [g.template, g.sub, g.fit, g.texture, g.hex].join(",")).join("|");
  let made = cache.get(key);
  if (made) cache.delete(key);
  else made = yield* dress(sorted, detail, cut);
  cache.set(key, made);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  return [made, sorted];
}

/** The building of an outfit in slices: run to the end, and `buildOutfit` answers from memory. */
export function outfitSteps(garments: readonly SceneGarment[], options: OutfitOptions = {}): Generator<void, unknown> {
  return remembered(garments, options);
}

/** Dresses the mannequin. Garments may come in any order; no clipping between layers is left to them. */
export function buildOutfit(garments: readonly SceneGarment[], options: OutfitOptions = {}): Outfit3D {
  const steps = remembered(garments, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  const [made, sorted] = step.value;
  return {
    garments: made.parts.map((p, i) => ({ ...p, id: sorted[i]!.id, slot: sorted[i]!.slot })),
    mannequin: made.mannequin,
    mannequinMaterial: MANNEQUIN_MATERIAL,
    triangles: made.triangles,
  };
}
