// The shared shapes. The API's JSON, the engine, the 3D scene and the screens all use these names.
// Style vocabulary comes from docs/research/style.md.

export type Slot = "base" | "mid" | "outer" | "coat" | "bottom" | "shoes" | "belt" | "watch" | "accessory" | "socks";
export type Fit = "skinny" | "slim" | "straight" | "relaxed" | "wide" | "oversized";
export type Pattern = "solid" | "stripe" | "check" | "herringbone" | "dot" | "print" | "other";
export type Scale = "small" | "medium" | "large";
export type Texture =
  | "smooth" | "pique" | "knit" | "heavy knit" | "hopsack" | "linen" | "flannel" | "tweed"
  | "corduroy" | "denim" | "wool" | "heavy wool" | "suede" | "leather" | "silk";
export type Occasion = "everyday" | "work" | "dinner" | "event" | "travel";

/** What the outfit engine needs to know about one piece of clothing. */
export interface Piece {
  id: string;
  slot: Slot;
  /** Subcategory from the style.md taxonomy, for example "knit polo". */
  sub: string;
  /** Dominant colour, "#rrggbb". Always present; the palette name is derived from it. */
  hex: string;
  /** 1 sport to 5 most formal. */
  formality: number;
  /** 0 to 5. */
  warmth: number;
  fit: Fit;
  pattern: Pattern;
  scale?: Scale;
  texture: Texture;
  /** Pieces sold as one suit share this. */
  setId?: string;
}

export type GarmentStatus = "queued" | "processing" | "review" | "ready" | "failed";

/** A garment as the app and the API know it. */
export interface Garment extends Piece {
  name: string;
  status: GarmentStatus;
  /** In the wash or away: never suggested while true. */
  unavailable: boolean;
  favourite: boolean;
  createdAt: string;
  updatedAt: string;
  /** Increases on every change; used for sync and conflict checks. */
  version: number;
  /** Same-origin paths of the processed images. Missing until processing finishes. */
  images?: { front?: string; back?: string; side?: string; atlas?: string; thumb?: string };
  /** Points matched between the cut-out photos and the 3D template, once the user or the guess placed them. */
  landmarks?: { front?: Record<string, { x: number; y: number }>; back?: Record<string, { x: number; y: number }> };
  /** Names of the fields the user corrected. The tagger never overwrites these. */
  edited?: string[];
  /** Plain words, set when status is "failed" or "review". */
  problem?: string;
}

export interface Weather {
  /** Feels-like temperature, Celsius. */
  tempC: number;
  rain: boolean;
}

export interface WearEvent {
  /** Local calendar day, YYYY-MM-DD. */
  day: string;
  pieceIds: string[];
}

export type StyleId = "old-money" | "smart-casual" | "relaxed-tailoring";

export interface OutfitContext {
  occasion: Occasion;
  /** Default "old-money". Shifts the formality target and preferences; the hard rules never change. */
  style?: StyleId;
  weather: Weather;
  /** Local calendar day, YYYY-MM-DD: the same day and wardrobe always start on the same outfit. */
  day: string;
  history: WearEvent[];
  /** Outfit keys the user rejected or loved. */
  disliked: string[];
  liked: string[];
  /** The outfit must contain these pieces ("wear this today"). */
  mustInclude?: string[];
}

export interface Outfit {
  /** Sorted piece ids joined with "+". Stable identity of a combination. */
  key: string;
  pieceIds: string[];
  /** 0 to 100, style.md section 4. */
  score: number;
  /** One short plain sentence saying why it works. */
  reason: string;
}

/** Why the engine could not make an outfit, so the screen can say what to add. */
export interface OutfitGap {
  missing: Slot[];
  message: string;
}
