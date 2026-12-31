// "Choosing accessories" (style.md 4.3) as three tables, read by the score and by the choice of pieces alike.
// In each table the first row that matches decides.
import type { Feature } from "./look";
import { BROWNS } from "./palette";
import { BOOTS, LACED } from "./taxonomy";

/** What an accessory is judged against. */
export interface Worn {
  bottom?: Feature | undefined;
  shoes?: Feature | undefined;
  shirt?: Feature | undefined;
}

interface Row {
  /** Lower is put on first; null is never put on. */
  tier: number | null;
  /** The part of the socks or leather score (0 to 1) the piece earns. */
  value: number | ((piece: Feature, worn: Worn) => number);
  /** Order within the tier, lowest first; pieces that share it may take turns. */
  order: (piece: Feature, worn: Worn) => number;
  when: (piece: Feature, worn: Worn) => boolean;
}

export interface Verdict { tier: number | null; value: number; order: number }

/** From this lightness on, trousers and shirts count as light. */
const LIGHT = 0.65;
/** How much lighter than the trousers socks of their colour may be, and how far apart close leathers are. */
const SOCK_STEP = 0.12;
const LEATHER_STEP = 0.15;
const TIE_CLEAR = 0.2;
const TIE_CHROMA = 0.11;

const same = (a: Feature, b?: Feature) => a.palette === b?.palette;
const gap = (a: Feature, b?: Feature) => (b ? Math.abs(a.L - b.L) : 1);
/** The same palette colour first, then the closest in lightness. */
const closest = (a: Feature, b?: Feature) => (same(a, b) ? 0 : 2) + gap(a, b);
const byBottom = (piece: Feature, { bottom }: Worn) => closest(piece, bottom);
const byShoes = (piece: Feature, { shoes }: Worn) => closest(piece, shoes);
const inTurn = () => 0;

const brown = (f?: Feature) => !!f && BROWNS.has(f.palette.name);
const black = (f?: Feature) => f?.palette.name === "black";
const white = (f?: Feature) => f?.palette.family === "white";
const lightTrousers = ({ bottom }: Worn) => !!bottom && bottom.L >= LIGHT;

/** Sock tiers from here on are only for ankles that may not be bare. */
export const BARE = 4;
/** Below this (style.md section 5: cool) no ankle is left bare. */
const COOL = 12;
/** Laced dress shoes and boots take any sock that passes, and go without only when none does. */
export const mayGoBare = (shoes: Feature, tempC: number) =>
  tempC >= COOL && !BOOTS.has(shoes.sub) && !LACED.has(shoes.sub);

const athletic = (f: Feature) => f.sub === "athletic socks";
const forbidden = (sock: Feature, worn: Worn) =>
  (brown(sock) && black(worn.shoes)) ||
  ((black(sock) || sock.palette.name === "charcoal") && brown(worn.shoes) && lightTrousers(worn));
/** White or cream shows badly between dark trousers and a shoe that is not white. */
const glaring = (sock: Feature, worn: Worn) => white(sock) && !lightTrousers(worn) && !white(worn.shoes);
const NAVY_OR_CHARCOAL: ReadonlySet<string> = new Set(["navy", "midnight navy", "charcoal"]);
const UNDER_NAVY: ReadonlySet<string> = new Set(["blue", "grey", "black"]);

const SOCKS: readonly Row[] = [
  { when: forbidden, tier: null, value: 0, order: inTurn },
  { when: (s, w) => athletic(s) && w.shoes?.sub !== "running shoes", tier: null, value: 0.7, order: inTurn },
  { when: athletic, tier: 3, value: 0.7, order: byShoes },
  { when: glaring, tier: null, value: 0.2, order: inTurn },
  // The trousers' colour family, a little lighter at most or any amount darker.
  { when: (s, { bottom }) => !!bottom && s.family === bottom.family && s.L - bottom.L <= SOCK_STEP,
    tier: 0, value: 1, order: byBottom },
  { when: (s, { bottom }) => !!bottom && NAVY_OR_CHARCOAL.has(s.palette.name) && UNDER_NAVY.has(bottom.palette.family),
    tier: 1, value: 1, order: byBottom },
  { when: (s, w) => lightTrousers(w) && !!w.shoes && s.family === w.shoes.family && s.L <= w.shoes.L + 1e-9,
    tier: 2, value: 1, order: byShoes },
  // Nothing above: a quiet colour, white last, and an accent only after those.
  { when: (s) => s.palette.role === "accent", tier: BARE + 2, value: 0.4, order: byBottom },
  { when: white, tier: BARE + 1, value: 0.6, order: byBottom },
  { when: () => true, tier: BARE, value: 0.6, order: byBottom },
];

const leather = (belt: Feature, { shoes }: Worn, far: number) => {
  const value = same(belt, shoes) ? 1 : gap(belt, shoes) <= LEATHER_STEP ? 0.8 : far;
  return belt.suede === shoes!.suede ? value : value - 0.1;
};

const BELTS: readonly Row[] = [
  // Sneakers are exempt: the belt follows the trousers, and a white one stands out from anything not white.
  { when: (b, w) => !!w.shoes?.sneaker && white(b) && !white(w.shoes) && !white(w.bottom),
    tier: 1, value: 1, order: byBottom },
  { when: (_, w) => !!w.shoes?.sneaker, tier: 0, value: 1, order: (b, { bottom }) => gap(b, bottom) },
  // Black goes only with black.
  { when: (b, { shoes }) => black(b) !== black(shoes), tier: null, value: 0.4, order: inTurn },
  { when: (b, { shoes }) => brown(b) && brown(shoes),
    tier: 0, value: (b, w) => leather(b, w, 0.65), order: (b, w) => 1 - leather(b, w, 0.65) + gap(b, w.shoes) / 100 },
  { when: (b, { shoes }) => same(b, shoes), tier: 0, value: (b, w) => leather(b, w, 1), order: byShoes },
  { when: () => true, tier: null, value: (b, w) => leather(b, w, 0.4), order: inTurn },
];

/** Darker than the shirt, muted, never white or cream. */
const suitable = (tie: Feature, { shirt }: Worn) => !!shirt && !white(tie) && tie.C <= TIE_CHROMA && tie.L < shirt.L;

const TIE: readonly Row[] = [
  { when: (t, w) => suitable(t, w) && w.shirt!.L - t.L >= TIE_CLEAR, tier: 0, value: 1, order: inTurn },
  { when: suitable, tier: 1, value: 1, order: (t) => t.L },
  { when: () => true, tier: null, value: 0, order: inTurn },
];

export const TABLES = { socks: SOCKS, belt: BELTS, tie: TIE };

export function judge(kind: keyof typeof TABLES, piece: Feature, worn: Worn): Verdict {
  const row = TABLES[kind].find((r) => r.when(piece, worn))!;
  const value = typeof row.value === "number" ? row.value : row.value(piece, worn);
  return { tier: row.tier, value, order: row.order(piece, worn) };
}

/**
 * The pieces to try, best first: one list per tier that has any, each without repeats of the same look, with those
 * of equal order starting at `turn` so that they take turns. Tiers from `limit` on are left out.
 */
export function choose(kind: keyof typeof TABLES, list: readonly Feature[], worn: Worn, turn = 0, limit = Infinity): Feature[][] {
  const tiers: { piece: Feature; order: number; at: number }[][] = [];
  const size = list.length || 1;
  list.forEach((piece, i) => {
    const { tier, order } = judge(kind, piece, worn);
    if (tier !== null && tier < limit) (tiers[tier] ??= []).push({ piece, order, at: (i - (turn % size) + size) % size });
  });
  // flatMap skips the tiers that have nothing.
  return tiers.flatMap((tier) => {
    const looks = new Map<string, Feature>();
    for (const { piece } of tier.sort((a, b) => a.order - b.order || a.at - b.at)) {
      const key = [piece.sub, piece.palette.name, piece.suede, piece.pattern, piece.scale].join("|");
      if (!looks.has(key)) looks.set(key, piece);
    }
    return [[...looks.values()]];
  });
}
