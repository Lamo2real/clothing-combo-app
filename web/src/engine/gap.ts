// Says in plain words what to add when no outfit is possible.
import type { Garment, Occasion, OutfitContext, OutfitGap, Slot } from "../shared/types";
import { createGenerator, isUsable } from "./generate";
import { conditions, feature, OCCASION_TARGET, type Feature } from "./look";
import { PALETTE } from "./palette";
import { needsItsJacket, ruledOut } from "./rules";
import { subDefaults } from "./taxonomy";

const NEEDED: readonly { slot: Slot; slots: readonly Slot[]; add: string; own: string }[] = [
  { slot: "base", slots: ["base", "mid"], add: "a top", own: "tops" },
  { slot: "bottom", slots: ["bottom"], add: "a pair of trousers", own: "trousers" },
  { slot: "shoes", slots: ["shoes"], add: "a pair of shoes", own: "shoes" },
];

const FOR: Record<Occasion, string> = {
  everyday: "an everyday outfit", work: "work", dinner: "dinner", event: "an event", travel: "travel",
};

const list = (words: readonly string[], last = "and") =>
  words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} ${last} ${words[words.length - 1]}`;

const gap = (missing: Slot[], message: string): OutfitGap => ({ missing, message });

const works = (wardrobe: readonly Garment[], ctx: OutfitContext) => createGenerator(wardrobe, ctx)() !== null;

/** A piece that is not in the wardrobe, to try whether owning it would help, and what to call it. */
interface Extra {
  name: string;
  piece: Garment;
}

function plain(sub: string, colour: string, name: string): Extra {
  const d = subDefaults(sub)!;
  const { slot, formality, warmth, texture } = d;
  return {
    name,
    piece: {
      id: `try ${colour} ${sub}`, sub, slot, formality, warmth, texture, fit: "straight", pattern: "solid",
      hex: PALETTE.find((p) => p.name === colour)!.hex, name, status: "ready", unavailable: false,
      favourite: false, createdAt: "", updatedAt: "", version: 1,
    },
  };
}

const NAVY_CHINOS = plain("chinos", "navy", "navy chinos");
const STONE_CHINOS = plain("chinos", "stone", "stone chinos");
const TAILORED_TROUSERS = plain("suit trousers", "mid grey", "tailored trousers in mid grey");
const DERBIES = plain("derby", "dark brown", "dark brown derbies");
const LOAFERS = plain("leather loafers", "dark brown", "dark brown leather loafers");
const NAVY_POLO = plain("knit polo", "navy", "a navy knit polo");
const STONE_POLO = plain("knit polo", "stone", "a stone knit polo");
const DRESS_SHIRT = plain("dress shirt", "white", "a white dress shirt");
const KNIT = plain("fine knit sweater", "navy", "a navy fine knit sweater");
const HEAVY_KNIT = plain("heavy knit sweater", "navy", "a navy heavy knit sweater");
const OVERCOAT = plain("wool overcoat", "navy", "a navy wool overcoat");
const BLAZER = plain("unstructured blazer", "navy", "a navy unstructured blazer");

/** Everything that may be asked for together, the pieces to do without first at the front. */
const EVERYTHING: readonly Extra[] = [
  BLAZER, TAILORED_TROUSERS, DRESS_SHIRT, HEAVY_KNIT, OVERCOAT, KNIT, LOAFERS, DERBIES, STONE_POLO, NAVY_POLO,
  STONE_CHINOS, NAVY_CHINOS,
];

/** One of each kind of piece is enough to try an addition against, and much quicker. */
function oneOfEach(wardrobe: readonly Garment[], forced: readonly string[]): Garment[] {
  const kinds = new Map<string, Garment>();
  for (const g of wardrobe.filter(isUsable)) {
    const f = feature(g);
    const key = [f.sub, f.palette.name, f.formality, f.warmth, f.fit, f.pattern, f.scale, f.texture, f.setId].join("|");
    if (!kinds.has(key) || forced.includes(g.id)) kinds.set(forced.includes(g.id) ? g.id : key, g);
  }
  return [...kinds.values()];
}

type Try = (extras: readonly Extra[]) => boolean;

const advice = (lead: string, extras: readonly Extra[], tail = "") =>
  gap([...new Set(extras.map((e) => e.piece.slot))], `${lead}Add ${list(extras.map((e) => e.name))}${tail}.`);

/** One more piece that is enough on its own. Only what was tried and worked is named. */
function onePiece(helps: Try, lead: string, ctx: OutfitContext): OutfitGap | null {
  const c = conditions(ctx);
  const cold = c.tempC < 18;
  const smart = c.target >= 3.25;
  const layer = [KNIT, OVERCOAT, HEAVY_KNIT];
  const rest = [
    smart ? [NAVY_CHINOS, STONE_CHINOS, TAILORED_TROUSERS] : [NAVY_CHINOS, STONE_CHINOS],
    [DERBIES, LOAFERS],
    [NAVY_POLO, STONE_POLO],
  ];
  // In the cold a layer is the likeliest gap.
  for (const group of [...(cold ? [layer, ...rest] : [...rest, layer]), [BLAZER]]) {
    const found = group.filter((extra) => helps([extra]));
    if (!found.length) continue;
    const slots = [...new Set(found.map((e) => e.piece.slot))];
    const names = list(found.map((e) => e.name), "or");
    if (group === layer && cold) {
      return gap(slots, `Add a warm layer, such as ${names}. Your tops are too light for this cold.`);
    }
    const both = (a: Extra, b: Extra) => found.length === 2 && found[0] === a && found[1] === b;
    if (both(NAVY_CHINOS, STONE_CHINOS)) return gap(slots, `${lead}Add plain trousers in navy or stone, such as chinos.`);
    if (both(NAVY_POLO, STONE_POLO)) return gap(slots, `${lead}Add a plain top in navy or stone, such as a knit polo.`);
    return gap(slots, `${lead}Add ${names}.`);
  }
  return null;
}

/** Smarter pieces for the slots that have nothing near the occasion, with a layer if they are not enough. */
function dressUp(helps: Try, alone: Try, ctx: OutfitContext, wearable: readonly Feature[]): OutfitGap | null {
  const target = OCCASION_TARGET[ctx.occasion];
  if (target < 3.25) return null;
  const short = NEEDED.filter((n) => !wearable.some((f) => n.slots.includes(f.slot) && f.formality >= target - 1));
  if (!short.length) return null;
  // Loafers are not enough where the occasion asks for more than their formality.
  const shoes = target - 1 > 3 ? "derbies or oxfords" : "derbies or loafers";
  const smart: Partial<Record<Slot, Extra>> = {
    base: { ...DRESS_SHIRT, name: "a dress shirt" },
    bottom: { ...TAILORED_TROUSERS, name: "tailored trousers" },
    shoes: { ...DERBIES, name: `smart leather shoes such as ${shoes}` },
  };
  const wanted = short.map((n) => smart[n.slot]!);
  const found = [[], [BLAZER], [KNIT], [BLAZER, OVERCOAT]]
    .map((more) => [...wanted, ...more])
    .find((extras) => alone(extras) || helps(extras));
  return found ? advice("", found, ` to dress for ${FOR[ctx.occasion]}`) : null;
}

/** As few pieces as will do: start with all of them and drop whatever is not needed. */
function severalPieces(helps: Try, lead: string, ctx: OutfitContext): OutfitGap | null {
  if (!helps(EVERYTHING)) return null;
  let kept = EVERYTHING;
  for (const extra of EVERYTHING) {
    const without = kept.filter((e) => e !== extra);
    if (helps(without)) kept = without;
  }
  if (conditions(ctx).tempC < 18 && kept.every((e) => e.piece.slot === "mid" || e.piece.slot === "coat")) {
    return gap(
      [...new Set(kept.map((e) => e.piece.slot))],
      `Add a warm layer: ${list(kept.map((e) => e.name))}. Your tops are too light for this cold.`,
    );
  }
  return advice(lead, kept);
}

/** Names the weather only when the same clothes would do on a mild dry day. */
function opening(wardrobe: readonly Garment[], ctx: OutfitContext): string {
  const { tempC, rain } = ctx.weather;
  if (!works(wardrobe, { ...ctx, weather: { tempC: 15, rain: false } })) {
    return `Nothing goes together for ${FOR[ctx.occasion]} yet. `;
  }
  const weather = rain && works(wardrobe, { ...ctx, weather: { tempC, rain: false } }) ? "rain" : tempC >= 18 ? "heat" : "cold";
  return `Nothing you own suits this ${weather} yet. `;
}

/** Call only when the generator for this wardrobe and context returned nothing at all. */
export function diagnose(wardrobe: readonly Garment[], ctx: OutfitContext): OutfitGap {
  const usable = wardrobe.filter(isUsable);
  const forced = ctx.mustInclude ?? [];
  if (forced.some((id) => !usable.some((g) => g.id === id))) {
    return gap([], "A piece you picked is in the wash or still processing. Pick another one.");
  }

  // Neither of these is a gap in the wardrobe, so both are settled before anything is asked for.
  if (ctx.disliked.length && works(wardrobe, { ...ctx, disliked: [] })) {
    return gap([], "You have passed on every outfit that works here. Add a top or a pair of trousers for new ones.");
  }
  const otherPiece = gap([], "Nothing goes with the piece you picked today. Try another one.");
  if (forced.length && works(wardrobe, { ...ctx, mustInclude: [], disliked: [] })) {
    const c = conditions(ctx);
    return usable.some((g) => forced.includes(g.id) && ruledOut(feature(g), c) === "occasion")
      ? gap([], `Shorts are not worn for ${FOR[ctx.occasion]}. Pick long trousers instead.`)
      : otherPiece;
  }

  const absent = NEEDED.filter((n) => !usable.some((g) => n.slots.includes(g.slot)));
  if (absent.length) {
    const waiting = absent.filter((n) => wardrobe.some((g) => n.slots.includes(g.slot)));
    if (waiting.length === absent.length) {
      return gap(absent.map((n) => n.slot), `Your ${list(waiting.map((n) => n.own))} are in the wash or not ready yet.`);
    }
    return gap(absent.map((n) => n.slot), `Add ${list(absent.map((n) => n.add))} to get your first outfit.`);
  }

  const c = conditions(ctx);
  const features = usable.map(feature);
  const wearable = features.filter((f) => !ruledOut(f, c));
  for (const need of NEEDED) {
    if (wearable.some((f) => need.slots.includes(f.slot))) continue;
    const why = features.filter((f) => need.slots.includes(f.slot)).map((f) => ruledOut(f, c));
    if (why.includes("rain")) return gap([need.slot], "It is raining and your shoes are suede. Add a pair of smooth leather shoes.");
    if (why.includes("occasion")) {
      return gap([need.slot], `Shorts are not worn for ${FOR[ctx.occasion]}. Add a pair of long trousers.`);
    }
    if (why.includes("season")) {
      return gap([need.slot], need.slot === "shoes"
        ? "Your boots are too warm for this heat. Add a pair of loafers or sneakers."
        : "Your trousers are too light for this weather. Add a pair of long trousers.");
    }
    if (why.includes("fit")) return gap([need.slot], `Add ${need.add} in a straight or relaxed cut. Skinny and oversized pieces are left out.`);
    return gap([need.slot], `Your ${need.own} are very bright. Add ${need.add} in a quiet colour such as navy, stone or brown.`);
  }

  const inSlot = (slot: Slot): Feature[] => wearable.filter((f) => f.slot === slot);
  const lonely = (t: Feature) => needsItsJacket(t) && !inSlot("outer").some((j) => j.needsSet && j.setId === t.setId);
  if (inSlot("bottom").every(lonely)) {
    return gap(["bottom"], "Your suit trousers are only worn with their jacket. Add a pair of chinos or other separate trousers.");
  }
  const lightest = Math.min(...wearable.filter((f) => f.slot === "base" || f.slot === "mid").map((f) => f.warmth));
  if (lightest > c.bandMax + 2) return gap(["base"], "Add a lighter top, such as a polo or a linen shirt, for this heat.");

  const owned = oneOfEach(wardrobe, forced);
  const helps: Try = (extras) => works([...owned, ...extras.map((e) => e.piece)], ctx);
  const lead = opening(owned, ctx);
  // The same question without the casual trousers and shoes: an outfit found there is one the whole wardrobe has
  // too, and the search cannot lose the smart pair among all the others.
  const casual = (g: Garment) => (g.slot === "bottom" || g.slot === "shoes") && g.formality < c.target - 1 && !forced.includes(g.id);
  const smartOnly = owned.filter((g) => !casual(g));
  const alone: Try = (extras) => works([...smartOnly, ...extras.map((e) => e.piece)], ctx);
  const found = onePiece(helps, lead, ctx) ?? dressUp(helps, alone, ctx, wearable) ?? severalPieces(helps, lead, ctx);
  if (found) return found;
  return forced.length ? otherPiece : gap([], `${lead}Add a few plain pieces in navy, stone or brown.`);
}
