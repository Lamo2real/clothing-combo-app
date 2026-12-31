// Lazy outfit generator. One call returns the next outfit of the sequence, or null when exhausted.
// Small search spaces are walked completely in a seeded order; large ones are explored by beam search.
// All budgets are step counts, never time, so the same input gives the same sequence.
import type { Garment, Outfit, OutfitContext } from "../shared/types";
import { BARE, choose, mayGoBare } from "./accessories";
import { conditions, feature, formalityInReach, lookAt, type Feature, type Look } from "./look";
import { EVERY_PREFERENCE, preference, waistcoatWithSuit } from "./prefer";
import { reasonFor } from "./reason";
import { clashes, hopeless, needsItsJacket, passes, ruledOut } from "./rules";
import { outOfSeason, scoreLook, spoiled } from "./score";
import { FORMALITY_SLACK } from "./style";
import { BOOTS, LACED, RAIN_COATS, TIE_SHIRTS } from "./taxonomy";

const MIN_SCORE = 70;
const WORN_DAYS = 14;
/** A complete walk ends after this many tries without an outfit, so that the worker is never held for long. */
const WALK_LIMIT = 500_000;
const CLOTHING: ReadonlySet<string> = new Set(["base", "mid", "outer", "coat", "bottom", "shoes"]);
/** Ready, in the wardrobe and with a readable colour. */
export const isUsable = (g: Garment): boolean => g.status === "ready" && !g.unavailable && /^#[0-9a-f]{6}$/i.test(g.hex);

interface Candidate {
  items: readonly Feature[];
  key: string;
  /** Ids of the clothing, the pieces that make two outfits feel different. */
  mains: string[];
  /** Ranking value: the score plus occasion, favourite and worn-recently adjustments. */
  value: number;
  /** Above zero when these clothes were worn lately. */
  worn: number;
}

function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** mulberry32 */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Days since a fixed date, for "YYYY-MM-DD" (proleptic Gregorian, no Date object). */
function dayNumber(day: string): number {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + date - 1;
  return era * 146097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** How many main pieces one outfit would have to swap to become the other. */
function difference(a: readonly string[], b: readonly string[]): number {
  let shared = 0;
  for (const id of a) if (b.includes(id)) shared++;
  return Math.max(a.length, b.length) - shared;
}

const none = () => null;

/** True when `a` keeps the first preference on which the two masks differ, or when there is no `b` yet. */
const givesUpLess = (a: number, b: number) => !b || (b & (a ^ b) & -(a ^ b)) !== 0;

/** Pieces that the rules and the score cannot tell apart, give or take a shade. */
function kindsOf(list: readonly Feature[]): Feature[][] {
  const kinds = new Map<string, Feature[]>();
  for (const f of list) {
    const key = [f.sub, f.palette.name, f.formality, f.warmth, f.fit, f.pattern, f.scale, f.texture, f.setId].join("|");
    const kind = kinds.get(key);
    if (kind) kind.push(f);
    else kinds.set(key, [f]);
  }
  return [...kinds.values()];
}

export function createGenerator(wardrobe: readonly Garment[], ctx: OutfitContext): () => Outfit | null {
  const fast = fastGenerator(wardrobe, ctx);
  if (!ctx.mustInclude?.length) return fast;
  // The fast search samples a large wardrobe. When a picked piece gets nothing from it, what is left is walked, so
  // that null means there is no outfit, or none within WALK_LIMIT tries.
  let source: (() => Outfit | null) | undefined;
  return () => {
    if (source) return source();
    const first = fast();
    source = first ? fast : search(wardrobe, ctx, false, new Set(), EVERY_PREFERENCE, true).next;
    return first ?? source();
  };
}

function fastGenerator(wardrobe: readonly Garment[], ctx: OutfitContext): () => Outfit | null {
  if (ctx.occasion !== "event") return preferredFirst(wardrobe, ctx, false);
  // An event wants a jacket. Without one only when no outfit with a jacket works at all.
  let source: (() => Outfit | null) | undefined;
  return () => {
    if (source) return source();
    const jacketed = preferredFirst(wardrobe, ctx, true);
    const first = jacketed();
    source = first ? jacketed : preferredFirst(wardrobe, ctx, false);
    return first ?? source();
  };
}

/**
 * Every outfit that follows the preferences comes before the first one that does not. When none can follow
 * them all, only those in the way are given up, and the rest still hold.
 */
function preferredFirst(wardrobe: readonly Garment[], ctx: OutfitContext, wantsJacket: boolean): () => Outfit | null {
  const attempt = (allowed: number, seen: Set<string>) => {
    const run = search(wardrobe, ctx, wantsJacket, seen, allowed);
    const first = run.next();
    return first && { run, first, seen, allowed, broke: run.broke() };
  };

  /** The fewest preferences to give up for any outfit at all, giving up the later ones rather than the earlier. */
  function leastGivenUp(offered: ReadonlySet<string>, closest: number | undefined) {
    // A complete walk has already seen what every possible outfit breaks. A beam search has to try.
    if (closest !== undefined) {
      if (!closest) return null;
      const hit = attempt(closest, new Set(offered));
      if (hit) return hit;
    }
    let best = attempt(EVERY_PREFERENCE, new Set(offered));
    if (!best) return null;
    let allowed = EVERY_PREFERENCE;
    for (let bit = 1; bit < EVERY_PREFERENCE; bit <<= 1) {
      // Only a preference that the outfit in hand breaks needs a search. Giving up none is known to fail.
      if (best.broke & bit) {
        const without: ReturnType<typeof attempt> = allowed === bit ? null : attempt(allowed & ~bit, new Set(offered));
        if (!without) continue;
        best = without;
      }
      allowed &= ~bit;
    }
    return best.allowed === allowed ? best : (attempt(allowed, new Set(offered)) ?? best);
  }

  let seen = new Set<string>();
  let allowed = 0;
  let run = search(wardrobe, ctx, wantsJacket, seen, allowed);
  return function next(): Outfit | null {
    const outfit = run.next();
    if (outfit || !run.declined()) return outfit;
    // Loved outfits come whatever they break, so they do not show that the preferences can be followed.
    if (!allowed && !run.found()) {
      const least = leastGivenUp(seen, run.closest());
      if (!least) return null;
      ({ run, seen, allowed } = least);
      return least.first;
    }
    allowed = EVERY_PREFERENCE;
    run = search(wardrobe, ctx, wantsJacket, seen, allowed);
    return next();
  };
}

interface Search {
  next: () => Outfit | null;
  /** True when something was left out only for the preferences. */
  declined: () => boolean;
  /** True when the search itself, not the liked list, came up with an outfit. */
  found: () => boolean;
  /** The preferences that the outfit just returned by `next` breaks. */
  broke: () => number;
  /** After a complete walk: what the nearest outfit left out breaks, 0 for none. Undefined for a beam search. */
  closest: () => number | undefined;
}

/**
 * `seen` holds the clothing already offered; `allowed` are the preferences that may be broken. A `complete` search
 * walks the combinations that nothing rules out one by one, however large the wardrobe, up to WALK_LIMIT.
 */
function search(
  wardrobe: readonly Garment[], ctx: OutfitContext, wantsJacket: boolean, seen: Set<string>, allowed: number,
  complete = false,
): Search {
  const c = conditions(ctx);
  const usable = wardrobe
    .filter(isUsable)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const favourites = new Set(usable.filter((g) => g.favourite).map((g) => g.id));
  const rng = seeded(hash(`${ctx.day}|${usable.map((g) => g.id).join(",")}`));

  const bySlot: Record<Feature["slot"], Feature[]> = {
    base: [], mid: [], outer: [], coat: [], bottom: [], shoes: [], belt: [], watch: [], accessory: [], socks: [],
  };
  const byId = new Map<string, Feature>();
  for (const garment of usable) {
    const f = feature(garment);
    // Cloth out of season can be in no outfit, so no search step is spent on it, least of all when it is picked.
    if (ruledOut(f, c) || outOfSeason(f, c)) continue;
    bySlot[f.slot].push(f);
    byId.set(f.id, f);
  }

  const nothing: Search = { next: none, declined: () => false, found: () => false, broke: () => 0, closest: () => 0 };

  // "Wear this today": a forced piece is the only choice for its slot.
  const forced = new Set<Feature>();
  for (const id of [...new Set(ctx.mustInclude ?? [])].sort()) {
    const f = byId.get(id);
    if (!f) return nothing;
    forced.add(f);
  }
  const forcedAccessories: Feature[] = [];
  for (const f of forced) {
    if (!CLOTHING.has(f.slot)) forcedAccessories.push(f);
    if (f.slot === "accessory") {
      // Several accessories are fine, but not two ties or two scarves.
      const worn = (x: Feature) => (x.tie ? "tie" : x.sub);
      if (forcedAccessories.some((other) => other !== f && other.slot === f.slot && worn(other) === worn(f))) return nothing;
      continue;
    }
    if ([...forced].some((other) => other !== f && other.slot === f.slot)) return nothing;
    bySlot[f.slot] = [f];
  }
  const isForced = (slot: Feature["slot"]) => forcedAccessories.some((f) => f.slot === slot);
  // Drop what can never be worn with a forced piece, so that no search step is spent on it.
  if (forced.size) {
    for (const list of Object.values(bySlot)) {
      const fitting = list.filter((f) => {
        if (forced.has(f)) return true;
        const together = lookAt([f, ...forced], c);
        return !clashes(together) && !spoiled(together);
      });
      list.splice(0, list.length, ...fitting);
    }
  }

  // A tie needs a shirt to sit on.
  if (isForced("accessory") && forcedAccessories.some((f) => f.tie)) bySlot.base = bySlot.base.filter((f) => TIE_SHIRTS.has(f.sub));
  const jackets = bySlot.outer.filter((f) => f.tailored);
  const jacketed = wantsJacket && jackets.length > 0 && !bySlot.outer.some((f) => forced.has(f));
  if (jacketed) bySlot.outer = jackets;
  // A suit jacket and its trousers only work together, so neither is tried without the other.
  const suitJacket = [...forced].find((f) => f.needsSet);
  const bottoms = bySlot.bottom.filter((b) =>
    (!suitJacket || b.setId === suitJacket.setId) &&
    (!needsItsJacket(b) || bySlot.outer.some((j) => j.needsSet && j.setId === b.setId)));
  const shoes = bySlot.shoes;
  const layers = (["base", "mid", "outer", "coat"] as const).map((slot) => {
    const list = bySlot[slot];
    const optional = !(slot === "outer" && jacketed) && !list.some((f) => forced.has(f));
    return { slot, list, optional, kinds: kindsOf(list) };
  });
  if (!bottoms.length || !shoes.length || (!bySlot.base.length && !bySlot.mid.length)) return nothing;
  // Smart occasions out of reach of a casual wardrobe are settled here, not by exhausting the search.
  const slots = [...layers, { slot: "bottom" as const, list: bottoms, optional: false }, { slot: "shoes" as const, list: shoes, optional: false }];
  if (!formalityInReach(slots, c.target)) return nothing;

  const breaks = preference(c, forced, shoes);
  let declined = false;
  let found = false;
  let broke = 0;
  let nearest = 0;
  const unwanted = (look: Look) => {
    if (allowed === EVERY_PREFERENCE || !(breaks(look) & ~allowed)) return false;
    declined = true;
    return true;
  };

  // History, likes and dislikes, reduced to the clothing so that a different watch is not a new outfit.
  const slotOf = new Map(wardrobe.map((g) => [g.id, g.slot]));
  const coreOf = (ids: readonly string[]) => ids.filter((id) => CLOTHING.has(slotOf.get(id) ?? "")).sort().join("+");
  const today = dayNumber(ctx.day);
  const wornCores = new Map<string, number>();
  const wornPieces = new Map<string, number>();
  const raise = (map: Map<string, number>, key: string, value: number) => map.set(key, Math.max(map.get(key) ?? 0, value));
  for (const event of ctx.history) {
    const age = today - dayNumber(event.day);
    if (!(age >= 0 && age < WORN_DAYS)) continue;
    const fade = 1 - age / WORN_DAYS;
    raise(wornCores, coreOf(event.pieceIds), fade);
    for (const id of event.pieceIds) raise(wornPieces, id, fade);
  }
  const disliked = new Set(ctx.disliked);
  const dislikedCores = new Set(ctx.disliked.map((key) => coreOf(key.split("+"))));
  const likedCores = new Set(ctx.liked.map((key) => coreOf(key.split("+"))));

  const wantsTie = (ctx.occasion === "work" && c.style.workTie) || ctx.occasion === "event";
  const ties = bySlot.accessory.filter((f) => f.tie);
  const scarves = bySlot.accessory.filter((f) => f.sub === "scarf");
  const closest = Math.min(...bySlot.watch.map((w) => Math.abs(w.formality - c.aim)));
  const watches = bySlot.watch.filter((w) => Math.abs(w.formality - c.aim) === closest);

  /** The same pieces starting somewhere else, so that equals take turns. */
  const turned = (list: readonly Feature[], by: number) => {
    const at = list.length ? by % list.length : 0;
    return [...list.slice(at), ...list.slice(0, at)];
  };

  // Belts and socks depend on the trousers and shoes only, so they are chosen once per pair.
  const accessoryTiers = new Map<string, Feature[][]>();
  const chosenFor = (kind: "belt" | "socks", shoes: Feature, bottom: Feature, limit?: number) => {
    const key = `${kind} ${shoes.id} ${bottom.id}`;
    let tiers = accessoryTiers.get(key);
    if (!tiers) accessoryTiers.set(key, (tiers = choose(kind, bySlot[kind], { shoes, bottom }, 0, limit)));
    return tiers;
  };

  /** Adds belt, socks, watch and tie or scarf where they belong. Null if the forced ones spoil it. */
  function dress(clothing: readonly Feature[], clothingScore: number, core: string): { items: readonly Feature[]; score: number } | null {
    let items = clothing;
    let score = clothingScore;
    /**
     * The one step that puts a piece on: from the first tier that has one to offer, the first that costs nothing,
     * else the one that costs least. `slack` is how many points it may cost; what a dressed person does not go
     * without may cost any number, as long as the outfit still passes.
     */
    const wear = (tiers: readonly (readonly Feature[])[], slack = Infinity) => {
      for (const tier of tiers) {
        let best: { items: readonly Feature[]; score: number } | undefined;
        for (const piece of tier) {
          const look = lookAt([...items, piece], c);
          if (!passes(look)) continue;
          const next = scoreLook(look).score;
          if (next < MIN_SCORE || next < score - slack || (best && next <= best.score)) continue;
          best = { items: look.items, score: next };
          if (next >= score) break;
        }
        if (best) {
          ({ items, score } = best);
          return;
        }
      }
    };
    if (forcedAccessories.length) {
      const look = lookAt([...items, ...forcedAccessories], c);
      if (!passes(look)) return null;
      score = scoreLook(look).score;
      if (score < MIN_SCORE) return null;
      items = look.items;
    }
    const look = lookAt(items, c);
    const bottom = look.bottom!;
    const shoe = look.shoes!;
    if (!isForced("belt") && bottom.sub !== "joggers") wear(chosenFor("belt", shoe, bottom));
    // Shorts are warm-weather wear: no socks on show except with boots.
    if (!isForced("socks") && (BOOTS.has(shoe.sub) || bottom.sub !== "tailored shorts")) {
      wear(chosenFor("socks", shoe, bottom, mayGoBare(shoe, c.tempC) ? BARE : undefined));
    }
    // A picked scarf stands in for the engine's scarf, never for the tie.
    if (!forcedAccessories.some((f) => f.tie)) {
      const tieable = wantsTie && look.base && TIE_SHIRTS.has(look.base.sub) && (look.mid || look.outer);
      if (tieable && ties.length) {
        // An event has a tie whatever it costs; at work it must cost nothing.
        const tiers = choose("tie", ties, { shirt: look.base }, hash(core));
        wear(tiers, ctx.occasion === "event" ? Infinity : 0);
        // At an event the tie also comes before the socks: a pair that keeps every tie off is changed, or left off.
        const sock = items.find((f) => f.slot === "socks");
        if (ctx.occasion === "event" && sock && !forced.has(sock) && !items.some((f) => f.tie)) {
          const socked = { items, score };
          items = items.filter((f) => f !== sock);
          score = scoreLook(lookAt(items, c)).score;
          wear(tiers);
          if (items.some((f) => f.tie)) wear(chosenFor("socks", shoe, bottom, mayGoBare(shoe, c.tempC) ? BARE : undefined));
          else ({ items, score } = socked);
        }
      } else if (c.tempC < 10 && scarves.length && !forcedAccessories.some((f) => f.sub === "scarf")) {
        wear([turned(scarves, hash(core))], 1);
      }
    }
    // Last: the watch is hardly seen, so its colour keeps nothing else off.
    if (!isForced("watch") && watches.length) wear([turned(watches, hash(core))], 0);
    return { items, score };
  }

  /** Ranking only, never the reported score: what the weather, the occasion and the style call for. */
  function suits(look: Look): number {
    const { base, mid, outer, coat } = look;
    // The hard rules allow a little too warm or too cold; a pick that fits the weather comes first.
    let value = -3 * Math.max(0, c.bandMin - look.torsoWarmth, look.torsoWarmth - c.bandMax);
    if (mid && !base) value -= mid.sub.endsWith("sweater") ? 3 : 8;
    if (outer) {
      // An event always runs as old-money, so it keeps that style's weight.
      if ((ctx.occasion === "work" || ctx.occasion === "event") && c.tempC < 24) value += c.style.workJacket;
      if (ctx.occasion === "dinner" && c.tempC < 22) value += 2;
      if (ctx.occasion === "event" && outer.needsSet) value += 2;
    }
    // Of the suits to go with a picked waistcoat, the one in its colour first, although tone on tone scores less.
    if (mid && forced.has(mid) && waistcoatWithSuit(look) === "own") value += 12;
    if (ctx.occasion === "event" && look.items.some((f) => f.tie)) value += 2;
    // Oxfords or derbies (style.md section 7), even where a brown boot or loafer scores a few points more.
    if (ctx.occasion === "event" && LACED.has(look.shoes!.sub)) value += 8;
    // Fewer layers rank higher in the warmth, also inside the band.
    if (c.tempC >= 20) value -= 4 * (Number(!!mid) + Number(outer?.sub === "blouson"));
    if (coat) {
      if (c.tempC < 10) value += 3;
      if (c.tempC >= 16 && !c.rain) value -= 4;
      if (c.rain && RAIN_COATS.has(coat.sub)) value += 3;
    }
    if (ctx.occasion === "travel" && (mid || outer) && c.tempC < 20) value += 1;
    value -= c.style.pull * Math.max(0, Math.abs(look.formality - c.aim) - FORMALITY_SLACK);
    for (const f of look.items) value += c.style.pieces[f.sub] ?? 0;
    return value;
  }

  /** The score adjusted for the day, what is loved and what was just worn. */
  function valueOf(items: readonly Feature[], score: number, core: string, mains: readonly string[]): number {
    let value = score + suits(lookAt(items, c));
    if (likedCores.has(core)) value += 5;
    let loved = 0;
    for (const f of items) if (favourites.has(f.id)) loved++;
    value += Math.min(4, 2 * loved);
    value -= 30 * (wornCores.get(core) ?? 0);
    for (const id of mains) value -= (slotOf.get(id) === "shoes" ? 1 : 4) * (wornPieces.get(id) ?? 0);
    return value;
  }

  const pool: Candidate[] = [];

  function add(items: readonly Feature[], score: number, core: string, mains: string[]): boolean {
    const key = items.map((f) => f.id).sort().join("+");
    if (disliked.has(key)) return false;
    seen.add(core);
    pool.push({ items, key, mains, value: valueOf(items, score, core, mains), worn: wornCores.get(core) ?? 0 });
    return true;
  }

  function consider(clothing: readonly Feature[]): boolean {
    const look = lookAt(clothing, c);
    // The rules first: most combinations of a complete walk fail them, and the key below costs more.
    if (!passes(look)) return false;
    const mains = clothing.map((f) => f.id).sort();
    const core = mains.join("+");
    if (seen.has(core) || dislikedCores.has(core)) return false;
    if (unwanted(look)) {
      const mask = breaks(look);
      if (sweeping && !allowed && givesUpLess(mask, nearest) && scoreLook(look).score >= MIN_SCORE) nearest = mask;
      return false;
    }
    const { score } = scoreLook(look);
    if (score < MIN_SCORE) return false;
    const dressed = dress(clothing, score, core);
    if (!dressed || !add(dressed.items, dressed.score, core, mains)) return false;
    return (found = true);
  }

  // Loved outfits are candidates from the start, exactly as they were liked.
  for (const key of [...ctx.liked].sort()) {
    const items = key.split("+").map((id) => byId.get(id));
    if (!items.every((f): f is Feature => !!f) || [...forced].some((f) => !items.includes(f))) continue;
    const mains = items.filter((f) => CLOTHING.has(f.slot)).map((f) => f.id).sort();
    const core = mains.join("+");
    if (seen.has(core) || dislikedCores.has(core)) continue;
    const look = lookAt(items, c);
    if (!passes(look) || (jacketed && !look.outer)) continue;
    const { score } = scoreLook(look);
    if (score >= MIN_SCORE) add(items, score, core, mains);
  }

  // Search space. The torso alone decides the warmth, so unwearable stacks are dropped up front.
  const choices = layers.map((l): (Feature | undefined)[] => (l.optional ? [undefined, ...l.list] : l.list));
  let torsos: Feature[][] | null = null;
  if (choices.reduce((n, list) => n * list.length, 1) <= 20_000) {
    let stacks: Feature[][] = [[]];
    for (const list of choices) stacks = stacks.flatMap((s) => list.map((f) => (f ? [...s, f] : s)));
    torsos = stacks.filter((s) => {
      const warmth = s.reduce((sum, f) => sum + f.warmth, 0);
      return s.some((f) => f.slot === "base" || f.slot === "mid") && warmth >= c.bandMin - 1 && warmth <= c.bandMax + 2;
    });
  }
  const space = torsos ? torsos.length * bottoms.length * shoes.length : Infinity;
  const sweeping = space <= 120_000;

  // Complete walk: a stride coprime with the size visits every combination once, well scattered.
  let walked = 0;
  const offset = sweeping && space ? Math.floor(rng() * space) : 0;
  let stride = sweeping && space ? Math.max(1, Math.floor(space * (0.55 + 0.1 * rng()))) : 1;
  while (sweeping && space && gcd(stride, space) !== 1) stride++;
  // A clash stays whatever is added, so a torso or trousers that clash with a pair of shoes are looked at
  // once, not once in every combination. 0 is not looked at yet, 1 goes together, 2 clashes.
  const clashMemo = (size: number) => new Uint8Array(sweeping ? size * shoes.length : 0);
  const torsoClash = clashMemo(torsos?.length ?? 0);
  const bottomClash = clashMemo(bottoms.length);
  const clashing = (memo: Uint8Array, at: number, pieces: readonly Feature[], shoe: Feature) =>
    (memo[at] ||= clashes(lookAt([...pieces, shoe], c)) ? 2 : 1) === 2;
  function sweepStep(): boolean {
    if (walked >= space) return false;
    const index = (offset + walked++ * stride) % space;
    const s = index % shoes.length;
    const rest = Math.floor(index / shoes.length);
    const b = rest % bottoms.length;
    const t = Math.floor(rest / bottoms.length);
    const shoe = shoes[s]!;
    const bottom = bottoms[b]!;
    const torso = torsos![t]!;
    if (clashing(bottomClash, b * shoes.length + s, [bottom], shoe) || clashing(torsoClash, t * shoes.length + s, torso, shoe)) return true;
    consider(torso.concat(bottom, shoe));
    return true;
  }

  // Beam search: fix trousers and shoes, then layer the torso keeping the most promising partials.
  const order = bottoms
    .map((f) => ({ f, rank: rng() - (favourites.has(f.id) ? 1 : 0) }))
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.f);
  let turn = 0;
  let stale = 0;
  const staleLimit = Math.max(120, bottoms.length);
  const anyOf = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)]!;
  // Shoes are taken kind by kind in turn, so a crowd of unwearable pairs cannot hide the one that works.
  const shoeKinds = kindsOf(shoes);
  let shoeTurn = sweeping ? 0 : Math.floor(rng() * shoeKinds.length);

  const rankOf = (look: Look) => scoreLook(look).score + suits(look) + 6 * rng();

  /** Layers the torso over one pair of trousers and shoes; returns how many outfits that gave. */
  function layerUp(bottom: Feature, shoe: Feature): number {
    let states: { items: Feature[]; rank: number }[] = [{ items: [bottom, shoe], rank: 0 }];
    for (const layer of layers) {
      if (!layer.list.length) continue;
      const outer = layer.slot === "outer";
      const partners = outer && bottom.setId ? layer.list.filter((f) => f.needsSet && f.setId === bottom.setId) : [];
      // Another suit's jacket can never go with these trousers.
      const kinds = outer ? layer.kinds.filter(([f]) => !f!.needsSet || f!.setId === bottom.setId) : layer.kinds;
      const onlyPartner = outer && needsItsJacket(bottom);
      const grown: typeof states = [];
      const skipped: typeof states = [];
      for (const state of states) {
        if (layer.optional && !onlyPartner) skipped.push(state);
        const picks = new Set<Feature>(partners);
        if (!onlyPartner) {
          if (layer.list.length <= 6) for (const f of layer.list) picks.add(f);
          else if (kinds.length <= 6) for (const kind of kinds) picks.add(anyOf(kind));
          else for (let i = 0; i < 6; i++) picks.add(anyOf(anyOf(kinds)));
        }
        for (const pick of picks) {
          // Forced accessories count already, so that the beam is not filled with what they rule out.
          const look = lookAt([...state.items, pick, ...forcedAccessories], c);
          if (!hopeless(look) && !unwanted(look)) grown.push({ items: [...state.items, pick], rank: rankOf(look) });
        }
      }
      grown.sort((a, b) => b.rank - a.rank);
      states = [...grown.slice(0, 5), ...skipped.sort((a, b) => b.rank - a.rank).slice(0, 2)];
    }
    let added = 0;
    for (const state of states.sort((a, b) => b.rank - a.rank)) {
      if (added < 3 && state.items.some((f) => f.slot === "base" || f.slot === "mid") && consider(state.items)) added++;
    }
    return added;
  }

  function beamStep(): boolean {
    if (stale >= staleLimit) return false;
    const bottom = order[turn++ % order.length]!;
    // Further kinds of shoe are tried only while one gives nothing, more of them before the first outfit.
    let attempts = seen.size ? 4 : 8;
    let added = 0;
    for (let i = 0; i < shoeKinds.length && attempts > 0 && !added; i++) {
      const shoe = anyOf(shoeKinds[shoeTurn++ % shoeKinds.length]!);
      const pair = lookAt([bottom, shoe, ...forcedAccessories], c);
      if (hopeless(pair) || unwanted(pair)) continue;
      attempts--;
      added = layerUp(bottom, shoe);
    }
    stale = added ? 0 : stale + 1;
    return true;
  }

  let tries = 0;

  /**
   * Every outfit of pieces that differ in anything a rule or the score reads, one slot after another. A choice takes
   * with it all that can no longer be worn beside it, and a branch ends as soon as a needed slot is empty, or the
   * formality or the warmth is out of reach. All of these stay true whatever is added.
   */
  function* every(): Generator<Feature[]> {
    const named = new Set(ctx.disliked.flatMap((key) => key.split("+")));
    const distinct = (list: readonly Feature[]) => {
      const kinds = new Map<string, Feature>();
      for (const f of list) {
        const key = [f.sub, f.L, f.C, f.palette.name, f.formality, f.warmth, f.fit, f.pattern, f.scale, f.texture, f.setId,
          named.has(f.id) ? f.id : ""].join("|");
        if (!kinds.has(key)) kinds.set(key, f);
      }
      // The likeliest first.
      return [...kinds.values()].sort((a, b) => Math.abs(a.formality - c.target) - Math.abs(b.formality - c.target));
    };
    // A tie needs its shirt and a waistcoat its jacket.
    const tie = isForced("accessory") && forcedAccessories.some((f) => f.tie);
    const waistcoat = [...forced].some((f) => f.sub === "waistcoat");
    const open = [
      { slot: "bottom" as const, list: bottoms, optional: false },
      { slot: "shoes" as const, list: shoes, optional: false },
      ...layers.map(({ slot, list, optional }) => ({
        slot,
        list: slot === "outer" && waistcoat ? list.filter((f) => f.tailored) : list,
        optional: optional && !(slot === "base" && tie) && !(slot === "outer" && waistcoat),
      })),
    ].map((choice) => ({ ...choice, list: distinct(choice.list) }));
    const fits = (items: readonly Feature[]) => {
      tries++;
      const look = lookAt([...items, ...forcedAccessories], c);
      return !hopeless(look) && !spoiled(look);
    };
    function* from(items: Feature[], rest: typeof open): Generator<Feature[]> {
      const [choice, ...later] = rest;
      if (!choice) {
        yield items;
        return;
      }
      for (const pick of choice.optional ? [undefined, ...choice.list] : choice.list) {
        if (++tries > WALK_LIMIT) return;
        const chosen = pick ? [...items, pick] : items;
        const left = pick ? later.map((l) => ({ ...l, list: l.list.filter((f) => fits([...chosen, f])) })) : later;
        if (left.some((l) => !l.optional && !l.list.length)) continue;
        const top = (slot: Feature["slot"]) => slot === "base" || slot === "mid";
        if (!chosen.some((f) => top(f.slot)) && !left.some((l) => top(l.slot) && l.list.length)) continue;
        const warmth = lookAt(chosen, c).torsoWarmth + left.reduce((sum, l) =>
          sum + (l.slot === "bottom" || l.slot === "shoes" ? 0 : Math.max(0, ...l.list.map((f) => f.warmth))), 0);
        if (warmth < c.bandMin - 1) continue;
        const fixed = chosen.map((f) => ({ slot: f.slot, list: [f], optional: false }));
        if (!formalityInReach([...fixed, ...left], c.target)) continue;
        yield* from(chosen, left);
      }
    }
    if (fits([...forced].filter((f) => CLOTHING.has(f.slot)))) yield* from([], open);
  }
  const walk = complete ? every() : undefined;
  function everyStep(): boolean {
    const clothing = walk!.next();
    if (clothing.done) return false;
    if (consider(clothing.value)) tries = 0;
    return true;
  }

  const step = complete ? everyStep : sweeping ? sweepStep : beamStep;
  const recent: string[][] = [];
  let last: string[] | null = null;
  const differsEnough = (x: Candidate) => !last || difference(last, x.mains) >= 2;
  // With several coats, one shown in the last three suggestions waits while another can be worn.
  const coatOf = (mains: readonly string[]) => mains.find((id) => slotOf.get(id) === "coat");
  const coatShown = (x: Candidate) => {
    const coat = coatOf(x.mains);
    return !!coat && recent.some((mains) => mains.includes(coat));
  };
  const severalCoats = bySlot.coat.length > 1;

  /** Steps until a candidate passes `test`, `limit` steps at most. Only new candidates are tried after each. */
  function stepUntil(test: (x: Candidate) => boolean, limit = Infinity): void {
    let tried = 0;
    for (let left = limit; ; left--) {
      while (tried < pool.length) if (test(pool[tried++]!)) return;
      if (left <= 0 || !step()) return;
    }
  }

  function fill(): void {
    let budget = last ? (sweeping ? 150 : 2) : sweeping ? 5000 : 40;
    if (last && pool.filter(differsEnough).length >= 30) budget = 0;
    while (budget-- > 0 && step());
    // Look a bounded way further for a really different outfit not worn lately, and as far as needed for any.
    const wanted = (x: Candidate) => !x.worn && differsEnough(x);
    stepUntil(wanted, sweeping ? 3000 : 12);
    while (!pool.length && step());
    // Today does not open on what was worn lately while anything else can be found.
    if (!last && !complete) stepUntil(wanted);
    // A bounded way further again when every candidate repeats a coat.
    const unrepeated = (x: Candidate) => wanted(x) && !coatShown(x);
    if (severalCoats) stepUntil(unrepeated, sweeping ? 3000 : 12);
  }

  function nextOutfit(): Outfit | null {
    fill();
    if (!pool.length) return null;
    const different = pool.filter(differsEnough);
    let candidates = different.length ? different : pool;
    // Coatless outfits stay in: a repeated coat gives way to another coat, not to going without.
    if (candidates.some((x) => !x.worn && coatOf(x.mains) && !coatShown(x))) {
      candidates = candidates.filter((x) => !coatShown(x));
    }
    // Pieces seen in the last few suggestions weigh an outfit down a little.
    const values = candidates.map((x) => {
      let value = x.value;
      for (const mains of recent) for (const id of x.mains) if (mains.includes(id)) value -= 1.5;
      return value;
    });
    let best = -Infinity;
    for (const v of values) best = Math.max(best, v);
    const weights = values.map((v) => Math.max(0, v - best + 6));
    let ticket = rng() * weights.reduce((a, b) => a + b, 0);
    let index = 0;
    while (index < weights.length - 1 && (ticket -= weights[index]!) >= 0) index++;
    while (!weights[index]) index--;
    const chosen = candidates[index]!;
    pool[pool.indexOf(chosen)] = pool[pool.length - 1]!;
    pool.pop();

    broke = breaks(lookAt(chosen.items, c));
    last = chosen.mains;
    recent.push(chosen.mains);
    if (recent.length > 3) recent.shift();
    const look = lookAt(chosen.items, c);
    const { score, parts } = scoreLook(look);
    return {
      key: chosen.key,
      pieceIds: chosen.items.map((f) => f.id).sort(),
      score,
      reason: reasonFor(look, parts, ctx.occasion, hash(chosen.key)),
    };
  }
  return { next: nextOutfit, declined: () => declined, found: () => found, broke: () => broke, closest: () => (sweeping ? nearest : undefined) };
}
