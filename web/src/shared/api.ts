// The HTTP API's JSON (docs/CONTRACTS.md section 4). Same origin, paths under /v1, camelCase, ISO 8601 UTC times.
import type { Garment, Occasion, Outfit, Piece, StyleId, Weather, WearEvent } from "./types";

export type PhotoSide = "front" | "back" | "side";
export type { StyleId } from "./types";

export interface ApiError {
  error: { code: string; message: string; requestId: string };
  /** On a stale version (409): what the server has now. */
  garment?: Garment;
}

export interface Me {
  userId: string;
  /** Shows the way to People. The server checks every admin call again. */
  admin: boolean;
  style: StyleId | null;
  onboarded: boolean;
  settings: Settings;
  usage: { garments: number; photosToday: number };
  limits: { garments: number; photosPerDay: number };
}
export interface Settings {
  theme: "auto" | "dusk" | "linen";
  sounds: boolean;
  haptics: boolean;
  occasion: Occasion;
  /** Rounded to one decimal (about 11 km) before it leaves the phone. null: weather is chosen by hand. */
  place: { lat: number; lon: number } | null;
}

export interface NewGarment {
  /** ULID made on the phone, so a retry never creates a second garment. */
  id: string;
  sides: { side: PhotoSide; sha256: string; bytes: number; contentType: "image/jpeg" | "image/png" }[];
  /** What the user already chose; the tagger fills in the rest. */
  given?: Partial<Omit<Piece, "id">> & { name?: string };
}
export interface PresignedPost { url: string; fields: Record<string, string>; expiresAt: string }
export interface BatchResult {
  results: (
    | { id: string; ok: true; uploads: { side: PhotoSide; post: PresignedPost }[] }
    | { id: string; ok: false; code: "duplicate" | "limit" | "invalid"; duplicateOf?: string; message: string }
  )[];
}

/** Delta sync. Pass the last cursor back; deleted garments come as tombstones. */
export interface SyncPage { garments: Garment[]; deleted: string[]; cursor: string; more: boolean }

/** PATCH body. version must be the one the client last saw; otherwise 409 with the current garment. */
export type GarmentPatch = { version: number } & Partial<
  Pick<Garment, "name" | "slot" | "sub" | "hex" | "formality" | "warmth" | "fit" | "pattern" | "texture"
    | "unavailable" | "favourite" | "landmarks"> & { scale: Garment["scale"] | null; setId: string | null }
>;

/** Presigned posts for the atlas and thumbnail baked on the phone; then POST .../baked with the same bakeId. */
export interface BakeUpload { bakeId: string; atlas: PresignedPost; thumb: PresignedPost }

/** Section 4.5: who uses the app, and never what they add. Admins only. */
export interface Person {
  id: string;
  email: string;
  status: "active" | "paused" | "invited" | "unconfirmed" | "deleting";
  admin: boolean;
  joinedAt: string;
  /** The day, UTC. null: has not used it yet. */
  seenOn: string | null;
}
/** cursor: null on the last page. */
export interface PeoplePage { people: Person[]; cursor: string | null }
export type PersonAction = "pause" | "resume" | "invite";

export interface OutfitMarks { liked: string[]; disliked: string[]; saved: Outfit[] }
export interface WearPage { events: WearEvent[] }
export interface WeatherNow extends Weather { source: "met-norway"; at: string; attribution: string }
export interface ExportJob { id: string; status: "working" | "ready" | "failed"; url?: string }

/** GET /config.json, written at deploy time. Nothing secret. */
export interface RuntimeConfig { region: string; userPoolId: string; userPoolClientId: string }
