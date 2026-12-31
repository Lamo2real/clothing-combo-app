// The seam between screens, the 3D scene and the photo baker (docs/CONTRACTS.md, "3D").
import type { Fit, Slot, Texture } from "./types";

export type TemplateId =
  | "tee" | "polo" | "shirt" | "knit" | "waistcoat"
  | "blazer" | "cardigan" | "overshirt" | "blouson" | "coat" | "hooded"
  | "trousers" | "shorts"
  | "loafer" | "laceup" | "boot" | "sneaker"
  | "belt" | "watch" | "tie" | "scarf" | "cap" | "socks";

/** Everything the scene needs to dress the mannequin in one garment. No 3D file per garment. */
export interface SceneGarment {
  id: string;
  slot: Slot;
  sub: string;
  template: TemplateId;
  fit: Fit;
  texture: Texture;
  hex: string;
  /** Baked atlas (WebP). Without it the garment shows its plain colour. */
  atlasUrl?: string;
}

export interface SwapReport {
  /** Milliseconds from the call until the new outfit was drawn. */
  ms: number;
  /** Garments drawn in plain colour because their atlas was not there yet. */
  pending: string[];
}

export interface SceneHandle {
  /** direction: 1 next, -1 back, 0 no turn. */
  setOutfit(garments: SceneGarment[], direction: -1 | 0 | 1): Promise<SwapReport>;
  /** Upload textures and build geometry for outfits that may come next. */
  prefetch(outfits: SceneGarment[][]): void;
  rotateBy(degrees: number): void;
  faceTo(view: "front" | "back" | "threeQuarter"): void;
  focus(area: "full" | "torso" | "legs" | "feet"): void;
  setTheme(theme: "dusk" | "linen"): void;
  /** Bottom part of the canvas covered by the sheet, in CSS pixels. */
  setBottomInset(px: number): void;
  resize(): void;
  stats(): { frames: number; triangles: number; drawCalls: number; tier: "high" | "low" };
  dispose(): void;
}

export interface SceneOptions {
  theme: "dusk" | "linen";
  reducedMotion: boolean;
  tier?: "high" | "low";
  /** WebGL is missing or was lost for good: the screen shows the flat view instead. */
  onUnavailable(): void;
}

/** A point in a photo, 0 to 1 from the top left. */
export interface Pt { x: number; y: number }
export type Landmarks = Record<string, Pt>;

export interface BakeSide { image: ImageBitmap; landmarks: Landmarks }
export interface BakeInput {
  template: TemplateId;
  /** The garment's sub-type: it decides sleeves, hem and hood, so the photo lands on the right panels. */
  sub?: string;
  fit: Fit;
  pattern: "plain" | "patterned";
  /** Cut-out photos: transparent where there is no garment. */
  front: BakeSide;
  back?: BakeSide;
}
export interface BakeResult {
  atlas: Blob;
  thumb: Blob;
  /** Dominant garment colour, "#rrggbb". */
  hex: string;
}
export interface LandmarkGuess {
  landmarks: Landmarks;
  /** 0 to 1. Below 0.7 the user is asked to check the points. */
  confidence: number;
}
