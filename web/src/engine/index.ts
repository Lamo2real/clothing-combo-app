// The outfit engine (docs/research/style.md). Pure TypeScript: no DOM, safe in a Web Worker.
import type { Garment, Outfit, OutfitContext, OutfitGap, Piece } from "../shared/types";
import { diagnose } from "./gap";
import { createGenerator } from "./generate";
import { conditions, feature, lookAt } from "./look";
import { rejections } from "./rules";
import { scoreLook } from "./score";

/** Checks and scores one combination. `parts` are the sub-scores (0 to 1) of style.md 4.3. */
export function evaluate(
  pieces: Piece[],
  ctx: Pick<OutfitContext, "occasion" | "weather">,
): { rejected: string[]; score: number; parts: Record<string, number> } {
  const look = lookAt(pieces.map(feature), conditions(ctx));
  return { rejected: rejections(look), ...scoreLook(look) };
}

export interface OutfitSession {
  /** Today's pick. Also rewinds to it. */
  first(): Outfit | null;
  /** Null when there is nothing left; the current outfit then stays. */
  next(): Outfit | null;
  /** Null at the first outfit; the current outfit then stays. */
  back(): Outfit | null;
  current(): Outfit | null;
  /** The coming outfits, without moving. */
  peek(n: number): Outfit[];
  /** Null when outfits are possible. */
  gap(): OutfitGap | null;
}

export function createOutfitSession(wardrobe: Garment[], ctx: OutfitContext): OutfitSession {
  const generate = createGenerator(wardrobe, ctx);
  const sequence: Outfit[] = [];
  let at = -1;
  let done = false;

  /** Grows the sequence to `length` outfits if it can. */
  const reach = (length: number) => {
    while (!done && sequence.length < length) {
      const outfit = generate();
      if (outfit) sequence.push(outfit);
      else done = true;
    }
    return sequence.length >= length;
  };
  const current = () => sequence[at] ?? null;

  return {
    first() {
      if (!reach(1)) return null;
      at = 0;
      return current();
    },
    next() {
      if (!reach(at + 2)) return null;
      at++;
      return current();
    },
    back() {
      if (at <= 0) return null;
      at--;
      return current();
    },
    current,
    peek(n) {
      reach(at + 1 + n);
      return sequence.slice(at + 1, at + 1 + Math.max(0, n));
    },
    gap: () => (reach(1) ? null : diagnose(wardrobe, ctx)),
  };
}
