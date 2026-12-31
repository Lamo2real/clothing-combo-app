// The row of outfits on screen. Back and Next only move in this list, so they answer at once; the engine fills it
// ahead of time, three outfits past the one shown.
import type { Garment, Outfit, OutfitContext, OutfitGap } from "../../shared/types";
import type { Engine } from "./engine";

export const AHEAD = 3;
/** The engine shows nothing below this (style.md 4.4). */
const GOOD = 70;

export interface DeckState {
  status: "loading" | "ready" | "gap" | "error";
  outfits: Outfit[];
  at: number;
  /** Null with status "gap": every outfit was passed on. */
  gap: OutfitGap | null;
  /** 1 forwards, -1 backwards, 0 a fresh pick. */
  turn: -1 | 0 | 1;
  /** Goes up whenever another outfit is shown. */
  step: number;
  /** The engine has no more. */
  done: boolean;
}

export interface DeckInput {
  /** What the user is asking for. A change means a fresh pick. */
  intent: string;
  /** What the pick is made from. A change keeps the outfit on screen if it is still right. */
  facts: string;
  wardrobe: Garment[];
  ctx: OutfitContext;
  /** What is being worn today. */
  worn?: Outfit;
}

const EMPTY: DeckState = { status: "loading", outfits: [], at: 0, gap: null, turn: 0, step: 0, done: false };

export function createDeck(start: () => Engine) {
  let engine: Engine | null = null;
  let state = EMPTY;
  const listeners = new Set<() => void>();
  let asked: DeckInput | null = null;
  /** The question the row was picked for. It stays behind `asked` until the engine has answered. */
  let built: DeckInput | undefined;
  /** Goes up with every new question, so late answers to an old one are dropped. */
  let generation = 0;
  let filling = 0;
  /** The user has moved since the screen was first filled. */
  let moved = false;
  /** The outfit last heard of as worn today. */
  let wornKey: string | undefined;
  /** What the last question said is being worn. */
  let wearing: string | undefined;
  /** Next was pressed faster than the engine answered. */
  let wanted = false;
  const hidden = new Set<string>();

  function set(patch: Partial<DeckState>): void {
    const next = { ...state, ...patch };
    if (next.outfits[next.at]?.key !== state.outfits[state.at]?.key) next.step = state.step + 1;
    state = next;
    listeners.forEach((l) => l());
  }

  function fail(at: number): void {
    if (at !== generation) return;
    engine = null;
    asked = null;
    set({ status: "error" });
  }

  async function fill(): Promise<void> {
    const at = generation;
    if (filling === at || !engine) return;
    filling = at;
    try {
      while (at === generation && !state.done && state.outfits.length - 1 - state.at < AHEAD) {
        const outfit = await engine({ type: "next" });
        if (at !== generation) return;
        if (!outfit) set({ done: true });
        else if (!hidden.has(outfit.key) && !state.outfits.some((o) => o.key === outfit.key)) {
          set({ outfits: [...state.outfits, outfit] });
        }
        // Passing on the only outfit left the screen waiting for this answer.
        if (state.status === "loading" && state.outfits.length) set({ status: "ready" });
        else if (state.status === "loading" && state.done) set({ status: "gap" });
        if (wanted && state.at + 1 < state.outfits.length) {
          wanted = false;
          set({ at: state.at + 1, turn: 1 });
        }
      }
    } catch {
      fail(at);
    } finally {
      if (filling === at) filling = 0;
    }
  }

  const usableIn = (wardrobe: Garment[]) =>
    new Map(wardrobe.filter((g) => g.status === "ready" && !g.unavailable).map((g) => [g.id, g]));

  /** Whether an outfit can be worn and passes the rules. */
  async function stands(send: Engine, usable: Map<string, Garment>, ctx: OutfitContext, outfit: Outfit): Promise<boolean> {
    if (!outfit.pieceIds.every((id) => usable.has(id))) return false;
    const check = await send({ type: "evaluate", pieces: outfit.pieceIds.map((id) => usable.get(id)!), ctx });
    return !check.rejected.length && check.score >= GOOD;
  }

  async function open(input: DeckInput): Promise<void> {
    const { intent, facts, wardrobe, ctx, worn } = input;
    // The user asked for something else, so what is worn today no longer comes first.
    if (asked && asked.intent !== intent) moved = true;
    // Something newly worn (chosen among the saved outfits, or on another device) is shown. Coming back to the same
    // one does not take the user away from where they moved to.
    const news = !!worn && worn.key !== wornKey;
    if (worn) wornKey = worn.key;
    if (worn && (news || !moved) && state.status === "ready" && state.outfits[state.at]?.key !== worn.key) {
      set({ outfits: [worn, ...state.outfits.filter((o) => o.key !== worn.key)], at: 0, turn: 0 });
    }
    // What is worn today was kept without being judged. Taken off, it has to pass like the rest.
    const off = wearing === worn?.key ? undefined : state.outfits.find((o) => o.key === wearing);
    wearing = worn?.key;
    if (asked?.intent === intent && asked.facts === facts) {
      if (!off || !engine) return;
      const before = generation;
      const passes = await stands(engine, usableIn(wardrobe), ctx, off).catch(() => false);
      // Not if it was put on again meanwhile, or something newer was asked.
      if (passes || wearing === off.key || before !== generation) return;
      // Put on again from here, it is news.
      wornKey = undefined;
    }
    const same = built?.intent === intent;
    const first = !state.outfits.length;
    asked = input;
    const at = ++generation;
    wanted = false;
    try {
      const send = (engine ??= start());
      const usable = usableIn(wardrobe);
      const wearable = (o: Outfit) => o.pieceIds.every((id) => usable.has(id));
      // Every outfit in the row is judged again: neither the one on screen nor Back may show one that now fails.
      // What is worn today stays.
      const right = new Set<string>();
      if (same) {
        await Promise.all(state.outfits.map(async (o) => {
          if (o.key === worn?.key || (await stands(send, usable, ctx, o))) right.add(o.key);
        }));
      }
      // A newer question may have been asked while the row was judged: opening now would replace its session.
      if (at !== generation) return;
      await engine({ type: "open", wardrobe, ctx });
      const pick = await engine({ type: "first" });
      if (at !== generation) return;
      const current = state.outfits[state.at];
      const keep = current && right.has(current.key) ? current : undefined;
      // Back still works when the outfit on screen can no longer be worn: only the ones that went with it are gone.
      const past = same && (keep || pick)
        ? state.outfits.slice(0, state.at).filter((o) => wearable(o) && right.has(o.key) && (!!keep || o.key !== pick!.key))
        : [];
      const head = keep ?? (first ? worn : undefined);
      const outfits = [...past];
      for (const o of [head, pick]) {
        if (o && !hidden.has(o.key) && !outfits.some((x) => x.key === o.key)) outfits.push(o);
      }
      if (outfits.length) {
        built = input;
        set({ status: "ready", outfits, at: Math.min(past.length, outfits.length - 1), gap: null, turn: 0, done: !pick });
      } else {
        const gap = await engine({ type: "gap" });
        if (at !== generation) return;
        built = input;
        set({ status: "gap", outfits: [], at: 0, gap, done: true });
      }
      void fill();
    } catch {
      fail(at);
    }
  }

  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    open,
    next(): void {
      if (state.status !== "ready") return;
      moved = true;
      if (state.at + 1 < state.outfits.length) set({ at: state.at + 1, turn: 1 });
      else wanted = !state.done;
      void fill();
    },
    back(): void {
      wanted = false;
      if (state.status !== "ready" || state.at === 0) return;
      moved = true;
      set({ at: state.at - 1, turn: -1 });
    },
    /** Takes the outfit on screen out of the row. The returned function puts it back and shows it. */
    hide(): () => void {
      const outfit = state.outfits[state.at];
      if (!outfit) return () => undefined;
      const place = state.at;
      const row = built;
      moved = true;
      hidden.add(outfit.key);
      const outfits = state.outfits.filter((o) => o !== outfit);
      set({
        outfits,
        at: Math.max(0, Math.min(place, outfits.length - 1)),
        turn: 1,
        status: outfits.length ? "ready" : state.done ? "gap" : "loading",
        gap: null,
      });
      void fill();
      const putBack = () => {
        if (state.outfits.some((o) => o.key === outfit.key)) return;
        const back = [...state.outfits];
        const to = Math.min(place, back.length);
        back.splice(to, 0, outfit);
        set({ outfits: back, at: to, turn: -1, status: "ready", gap: null });
      };
      return () => {
        hidden.delete(outfit.key);
        const now = asked;
        // Something else has been asked for since: this is no answer to it.
        if (!engine || !now || now.intent !== row?.intent) return;
        if (now === row || outfit.key === wearing) return putBack();
        // The forecast or the wardrobe has changed since: it has to pass again.
        void stands(engine, usableIn(now.wardrobe), now.ctx, outfit).then((passes) => {
          if (passes && asked === now) putBack();
        }, () => undefined);
      };
    },
    /** Forgets everything: there is no wardrobe to pick from, or a failed engine is being started again. */
    reset(): void {
      generation++;
      asked = null;
      built = undefined;
      moved = wanted = false;
      wornKey = wearing = undefined;
      hidden.clear();
      if (state !== EMPTY) set(EMPTY);
    },
  };
}
