// What makes each subcategory of docs/research/style.md section 2 look like itself, and how fits differ.
import type { Fit, Texture } from "../../shared/types";
import type { SceneGarment, TemplateId } from "../../shared/scene";

const SUBS: Record<string, TemplateId> = {
  "t-shirt": "tee",
  "knit polo": "polo", "pique polo": "polo", "long-sleeve knit polo": "polo",
  "oxford shirt": "shirt", "dress shirt": "shirt", "linen shirt": "shirt", "flannel shirt": "shirt",
  "fine knit sweater": "knit", "heavy knit sweater": "knit",
  cardigan: "cardigan", waistcoat: "waistcoat", overshirt: "overshirt", hoodie: "hooded",
  "unstructured blazer": "blazer", "sport coat": "blazer", "suit jacket": "blazer",
  "linen suit jacket": "blazer", "casual suit jacket": "blazer",
  blouson: "blouson",
  "trench coat": "coat", mac: "coat", "wool overcoat": "coat", parka: "coat",
  jeans: "trousers", chinos: "trousers", "flannel trousers": "trousers", "suit trousers": "trousers",
  "linen trousers": "trousers", "casual suit trousers": "trousers", "corduroy trousers": "trousers",
  joggers: "trousers", "tailored shorts": "shorts",
  "oxford shoes": "laceup", derby: "laceup",
  "leather loafers": "loafer", "suede loafers": "loafer",
  "chelsea boots": "boot", "suede chukka": "boot",
  "minimal leather sneakers": "sneaker", "running shoes": "sneaker",
  "leather belt": "belt", "suede belt": "belt",
  "dress watch": "watch", "sports watch": "watch",
  tie: "tie", "knit tie": "tie", scarf: "scarf", "baseball cap": "cap",
  socks: "socks", "athletic socks": "socks",
};

/** Every subcategory of the taxonomy. */
export const SUBCATEGORIES: readonly string[] = Object.keys(SUBS);

/** The template that draws a subcategory, or undefined for a name outside the taxonomy. */
export function templateFor(sub: string): TemplateId | undefined {
  return Object.hasOwn(SUBS, sub) ? SUBS[sub] : undefined;
}

export type NeckKind = "crew" | "polo" | "shirt" | "lapel" | "cardigan" | "waistcoat" | "stand" | "hood" | "turndown";

export interface TopStyle {
  neck: NeckKind;
  /** Arc length down the arm where the sleeve ends; 0 = sleeveless. */
  sleeve: number;
  /** Hem height, at the sides. */
  hem: number;
  /** Radial room over the body, torso and sleeve. */
  ease: number;
  sleeveEase: number;
  /** Radius of the sleeve at its end. */
  cuffR: number;
  /** How fast cloth may move inward under the chest, metres per metre. 0 falls straight. */
  taper: number;
  ribHem: boolean;
  ribCuff: boolean;
  /** Where an open front closes; undefined = closed all round. */
  buttonY?: number;
  /** Half-angle of the opening at the neck and at the hem. */
  openTop: number;
  openHem: number;
  placket?: "short" | "full" | "zip";
  buttons: number;
  chestPockets?: boolean;
  flapPockets?: boolean;
  patchPockets?: boolean;
  lapel: number;
  doubleBreasted?: boolean;
  belted?: boolean;
  hood?: boolean;
  cuffBand: boolean;
  shoulder: number;
  /** Half-width at the shoulder seam of a made-up shoulder: a straight line from the neck. 0 = follows the body. */
  line: number;
  /** The same line for a shirt, polo or tee, whose shoulder seam is soft: it hangs from it, not from the chest. */
  yoke: number;
  /** Radius of a long sleeve at the upper arm. */
  sleeveTop: number;
  /** How far under the button an open front stays closed before the quarters part. */
  cutaway: number;
  /** Size of the cloth folds, 1 = cotton. */
  crumple: number;
  /** Which measured cloth its folds come from (folds.ts). */
  cloth: "Soft" | "Knit" | "Tailored";
  /** More cloth folds more: the folds' size by fit, 1 = straight. */
  full: number;
  /** How far the cloth bridges hollows from the chest or the blades down to the hem: 1 = tailored. */
  drape: number;
  /** How much a tailored piece is taken in at the sides of the waist, in metres. */
  waist: number;
  /** How much further out the skirt of a coat or jacket swings at its hem than it would hang, in metres. */
  flare: number;
}

export interface LegStyle {
  ease: number;
  seat: number;
  /** Leg radius at thigh, knee and hem. */
  thigh: number;
  knee: number;
  hemR: number;
  /** Hem height at the front and the back. */
  hemFront: number;
  hemBack: number;
  crease: boolean;
  break: number;
  jeans?: boolean;
  jogger?: boolean;
  drawcord?: boolean;
  turnUp?: boolean;
  crumple: number;
  cloth: "Soft" | "Tailored";
  full: number;
}

export type ShoeKind = "oxford" | "derby" | "loafer" | "chelsea" | "chukka" | "sneaker" | "runner";

type FitKey = "slim" | "straight" | "relaxed" | "wide" | "oversized";
export const fitKey = (fit: Fit): FitKey => (fit === "skinny" ? "slim" : fit);

/** Added radius by fit, from the circumference ease in mannequin-3d.md 5.4. Nothing is skin tight. */
const EASE: Record<FitKey, number> = { slim: 0.0105, straight: 0.017, relaxed: 0.027, wide: 0.032, oversized: 0.04 };

const FULL: Record<FitKey, number> = { slim: 0.75, straight: 1, relaxed: 1.15, wide: 1.2, oversized: 1.3 };

const CRUMPLE: Partial<Record<Texture, number>> = {
  linen: 1.7, denim: 1.2, flannel: 0.9, wool: 0.75, "heavy wool": 0.55, "heavy knit": 0.7, knit: 0.85,
  leather: 0.8, silk: 0.6, tweed: 0.6, corduroy: 0.9, hopsack: 0.8,
};

export function topStyle(g: Pick<SceneGarment, "template" | "sub" | "fit" | "texture">): TopStyle {
  const fit = fitKey(g.fit), e = EASE[fit];
  const loose = { slim: 0, straight: 0.3, relaxed: 0.75, wide: 1, oversized: 1.3 }[fit];
  const base: TopStyle = {
    neck: "crew", sleeve: 0.215, hem: 0.92, ease: e, sleeveEase: e * 0.55 + 0.004, cuffR: 0.054 + e * 0.6,
    taper: { slim: 0.34, straight: 0.17, relaxed: 0.07, wide: 0.05, oversized: 0.02 }[fit],
    ribHem: false, ribCuff: false, openTop: 0, openHem: 0, buttons: 0, lapel: 0, cuffBand: false,
    shoulder: 0, line: 0, yoke: 0, sleeveTop: 0.047 + e * 0.3, cutaway: 0.06, crumple: CRUMPLE[g.texture] ?? 1, drape: 0, waist: 0, flare: 0,
    cloth: "Soft", full: FULL[fit],
  };
  const long = { sleeve: 0.6, cuffR: 0.037 + e * 0.35 };
  // Shirts, polos and tees fall from the shoulders and the chest with ease: the chest under them is not moulded.
  const soft = { yoke: 0.214 + loose * 0.006, drape: 0.85 };
  switch (g.template) {
    case "tee":
      return { ...base, ...soft };
    case "polo": {
      const longSleeve = g.sub.startsWith("long-sleeve");
      return {
        ...base, ...soft, neck: "polo", placket: "short", buttons: 3, ribHem: g.sub !== "pique polo", ribCuff: true,
        hem: 0.935, sleeve: longSleeve ? 0.6 : 0.215, cuffR: longSleeve ? 0.035 + e * 0.2 : 0.05 + e * 0.35,
      };
    }
    case "shirt":
      return {
        ...base, ...soft, ...long, neck: "shirt", placket: "full", buttons: 7, cuffBand: true, hem: 0.875,
        cuffR: 0.033 + e * 0.2, sleeveEase: e * 0.7 + 0.005,
        chestPockets: g.sub === "flannel shirt" || g.sub === "oxford shirt",
      };
    case "knit": {
      const heavy = g.sub === "heavy knit sweater";
      return {
        ...base, ...long, cloth: "Knit", ribHem: true, ribCuff: true, hem: 0.945,
        ease: e + (heavy ? 0.008 : 0.003), sleeveEase: e * 0.6 + (heavy ? 0.011 : 0.006),
        cuffR: heavy ? 0.04 : 0.036,
      };
    }
    case "cardigan":
      return {
        ...base, ...long, cloth: "Knit", neck: "cardigan", ribHem: true, ribCuff: true, hem: 0.9, buttonY: 1.2, openTop: 0.5,
        buttons: 5, drape: 0.5, cuffR: 0.039, ease: e + 0.006, sleeveEase: e * 0.6 + 0.008, patchPockets: true,
      };
    case "waistcoat":
      return {
        ...base, cloth: "Tailored", neck: "waistcoat", sleeve: 0, hem: 1.035, buttonY: 1.215, openTop: 0.62, openHem: 0.2,
        buttons: 5, ease: e * 0.55 + 0.004, taper: 0.5,
      };
    case "overshirt":
      return {
        ...base, ...long, neck: "turndown", placket: "full", buttons: 5, chestPockets: true, cuffBand: true, drape: 0.5,
        // Worn with the top buttons undone: what is under it shows in a clean V.
        buttonY: 1.375, openTop: 0.42, hem: 0.87, ease: e + 0.008, sleeveEase: e * 0.6 + 0.01, cuffR: 0.043,
      };
    case "hooded":
      return {
        ...base, ...long, cloth: "Knit", neck: "hood", hood: true, ribHem: true, ribCuff: true, hem: 0.91,
        ease: e + 0.008, sleeveEase: e * 0.6 + 0.012, cuffR: 0.042,
      };
    case "blazer": {
      const soft = g.sub === "unstructured blazer" || g.sub === "linen suit jacket" || g.sub === "casual suit jacket";
      return {
        ...base, ...long, cloth: "Tailored", neck: "lapel", sleeve: 0.578, hem: 0.815, buttonY: 1.135, openTop: 0.52, openHem: 0.24,
        cutaway: 0.13, line: (soft ? 0.243 : 0.25) + loose * 0.005, sleeveTop: 0.047 + loose * 0.004,
        buttons: 2, lapel: 0.074, flapPockets: true, cuffR: 0.042 + loose * 0.003,
        ease: e * 0.6 + 0.012, sleeveEase: e * 0.25 + 0.0095, taper: 0.55, shoulder: soft ? 0.003 : 0.007,
        drape: soft ? 0.85 : 1, waist: soft ? 0.015 : 0.019, flare: 0.007,
      };
    }
    case "blouson":
      return {
        ...base, ...long, neck: "turndown", placket: "zip", ribHem: true, ribCuff: true, hem: 0.985,
        // Zipped up to its neckline: only the neck of what is under it shows, above the zip. Parted even a
        // few centimetres, a knit under it showed as a flat spearhead that read as a broken tie.
        // A made-up shoulder, or a blouson follows the body into one rounded hump from ear to elbow.
        ease: e + 0.006, sleeveEase: e * 0.5 + 0.009, cuffR: 0.041, taper: 0.1, drape: 0.85,
        line: 0.236 + loose * 0.006, sleeveTop: 0.05 + loose * 0.004,
      };
    case "coat": {
      const parka = g.sub === "parka", trench = g.sub === "trench coat", mac = g.sub === "mac";
      return {
        ...base, ...long, cloth: "Tailored", neck: parka ? "hood" : mac ? "turndown" : "lapel", hood: parka,
        sleeve: 0.598, hem: parka ? 0.73 : 0.525, ease: e * 0.55 + (parka ? 0.034 : 0.022),
        sleeveEase: e * 0.2 + (parka ? 0.018 : 0.0115), cuffR: parka ? 0.05 : 0.046, taper: trench ? 0.45 : 0.14,
        line: (parka || mac ? 0.254 : 0.262) + loose * 0.005, sleeveTop: (parka ? 0.055 : trench ? 0.046 : 0.048) + loose * 0.004,
        buttonY: parka ? undefined : mac ? 1.4 : trench ? 1.22 : 1.15,
        openTop: parka || mac ? 0.22 : 0.5, openHem: 0,
        placket: parka ? "zip" : undefined, buttons: parka ? 0 : mac ? 5 : 3,
        lapel: trench ? 0.088 : parka || mac ? 0 : 0.08, doubleBreasted: trench, belted: trench,
        patchPockets: parka, flapPockets: !parka && !mac, shoulder: parka || mac ? 0.003 : 0.008,
        drape: 1, waist: parka || mac ? 0 : trench ? 0.028 : 0.018,
        flare: parka ? 0 : mac ? 0.012 : trench ? 0.034 : 0.016,
      };
    }
    default:
      return base;
  }
}

export function legStyle(g: Pick<SceneGarment, "template" | "sub" | "fit" | "texture">): LegStyle {
  const fit = fitKey(g.fit);
  // Three silhouettes that read apart at a glance: straight, relaxed, wide.
  const shape = {
    slim: { thigh: 0.086, knee: 0.064, hemR: 0.058, ease: 0.008, seat: 0.002, hemFront: 0.1, hemBack: 0.072 },
    straight: { thigh: 0.094, knee: 0.074, hemR: 0.067, ease: 0.01, seat: 0.002, hemFront: 0.092, hemBack: 0.054 },
    relaxed: { thigh: 0.105, knee: 0.087, hemR: 0.078, ease: 0.015, seat: 0.004, hemFront: 0.09, hemBack: 0.048 },
    wide: { thigh: 0.112, knee: 0.104, hemR: 0.1, ease: 0.016, seat: 0.004, hemFront: 0.087, hemBack: 0.045 },
    oversized: { thigh: 0.118, knee: 0.11, hemR: 0.1, ease: 0.024, seat: 0.014, hemFront: 0.078, hemBack: 0.038 },
  }[fit];
  const jeans = g.sub === "jeans", jogger = g.sub === "joggers";
  const s: LegStyle = {
    ...shape, crease: !jeans && !jogger && g.sub !== "corduroy trousers" && g.sub !== "linen trousers",
    break: 1, jeans, jogger, drawcord: jogger || g.sub === "linen trousers", crumple: CRUMPLE[g.texture] ?? 1,
    cloth: jeans || jogger || g.sub === "linen trousers" || g.sub === "corduroy trousers" ? "Soft" : "Tailored", full: FULL[fit],
  };
  if (jogger) return { ...s, knee: s.knee + 0.004, hemR: 0.049, hemFront: 0.105, hemBack: 0.09, break: 0 };
  if (g.template === "shorts") return { ...s, knee: s.thigh - 0.012, hemR: s.thigh - 0.016, hemFront: 0.56, hemBack: 0.56, break: 0 };
  return s;
}

export function shoeKind(sub: string): ShoeKind {
  if (sub === "derby") return "derby";
  if (sub === "oxford shoes") return "oxford";
  if (sub.endsWith("loafers")) return "loafer";
  if (sub === "chelsea boots") return "chelsea";
  if (sub === "suede chukka") return "chukka";
  if (sub === "running shoes") return "runner";
  return "sneaker";
}
