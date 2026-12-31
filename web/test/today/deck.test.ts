import { describe, expect, it } from "vitest";
import { createDeck } from "../../src/screens/today/deck";
import type { Engine } from "../../src/screens/today/engine";
import { demoWardrobe } from "../../src/data/mock/wardrobe";
import { createOutfitSession, evaluate } from "../../src/engine";
import { createEngineClient, createHandler, type WorkerResponse } from "../../src/engine/worker";
import type { Outfit, OutfitContext } from "../../src/shared/types";

const outfit = (key: string): Outfit => ({ key, pieceIds: [key], score: 90, reason: `${key}.` });
const ctx: OutfitContext = { occasion: "everyday", day: "2027-01-01", weather: { tempC: 15, rain: false }, history: [], disliked: [], liked: [] };
const input = { intent: "a", facts: "a", wardrobe: [], ctx };
const settle = () => new Promise((r) => setTimeout(r, 5));

/** An engine that has `keys` to give and answers each "next" only when released. */
function engine(keys: string[], slow = false) {
  const waiting: (() => void)[] = [];
  let at = 0;
  const send = (async (request: { type: string }) => {
    if (request.type === "first") return keys.length ? outfit(keys[(at = 0)]!) : null;
    if (request.type === "gap") return { missing: [], message: "Add clothes." };
    if (request.type === "evaluate") return { rejected: [], score: 90, parts: {} };
    if (request.type !== "next") return null;
    if (slow) await new Promise<void>((r) => waiting.push(r));
    return keys[at + 1] ? outfit(keys[++at]!) : null;
  }) as Engine;
  return { send, release: async () => (waiting.shift()?.(), settle()) };
}

const shown = (deck: ReturnType<typeof createDeck>) => deck.get().outfits[deck.get().at]?.key;

describe("the row of outfits", () => {
  it("keeps three ahead and stops at the last one", async () => {
    const deck = createDeck(() => engine(["a", "b", "c", "d", "e"]).send);
    await deck.open(input);
    await settle();
    expect(deck.get().outfits).toHaveLength(4);
    for (let i = 0; i < 9; i++) {
      deck.next();
      await settle();
    }
    expect([shown(deck), deck.get().done]).toEqual(["e", true]);
  });

  it("remembers a Next pressed before the engine has answered", async () => {
    const slow = engine(["a", "b"], true);
    const deck = createDeck(() => slow.send);
    await deck.open(input);
    deck.next();
    expect(shown(deck)).toBe("a");
    await slow.release();
    expect([shown(deck), deck.get().turn]).toEqual(["b", 1]);
  });

  it("waits for the engine when the only outfit is passed on, then reports the gap", async () => {
    const slow = engine(["a"], true);
    const deck = createDeck(() => slow.send);
    await deck.open(input);
    deck.hide();
    expect(deck.get().status).toBe("loading");
    await slow.release();
    expect(deck.get().status).toBe("gap");
  });

  const piece = (id: string) => ({ ...demoWardrobe(0)[0]!, id, status: "ready" as const, unavailable: false });

  it("keeps Back working when the outfit on screen can no longer be worn", async () => {
    let keys = ["a", "b", "c", "d", "e"];
    const row = engine(keys);
    const kept = createDeck(() => ((r) => (r.type === "first" ? engine(keys).send(r) : row.send(r))) as Engine);
    const all = keys.map(piece);
    await kept.open({ ...input, wardrobe: all });
    await settle();
    for (let i = 0; i < 3; i++) {
      kept.next();
      await settle();
    }
    expect(shown(kept)).toBe("d");
    keys = ["e"];
    await kept.open({ ...input, facts: "b", wardrobe: all.filter((g) => g.id !== "d") });
    expect([shown(kept), kept.get().at]).toEqual(["e", 3]);
    kept.back();
    expect(shown(kept)).toBe("c");
  });

  it("goes back only to outfits that still pass the rules", async () => {
    const handle = createHandler();
    const real = (async (request) => {
      const answer = handle({ ...request, id: 1 });
      if (!answer.ok) throw new Error(answer.error);
      return answer.result;
    }) as Engine;
    const deck = createDeck(() => real);
    const wardrobe = demoWardrobe(0);
    const at = (tempC: number): OutfitContext => ({ ...ctx, weather: { tempC, rain: false } });
    await deck.open({ ...input, wardrobe, ctx: at(24) });
    await settle();
    for (let i = 0; i < 6; i++) {
      deck.next();
      await settle();
    }
    expect(deck.get().at).toBe(6);
    await deck.open({ ...input, facts: "cold", wardrobe, ctx: at(-3) });
    await settle();
    const rejected = () => {
      const pieces = deck.get().outfits[deck.get().at]!.pieceIds.map((id) => wardrobe.find((g) => g.id === id)!);
      return evaluate(pieces, at(-3)).rejected;
    };
    expect(rejected()).toEqual([]);
    while (deck.get().at > 0) {
      deck.back();
      expect(rejected()).toEqual([]);
    }
  });

  /** The real client over a port that answers in the order asked, as a worker does. */
  function inOrder(): Engine {
    const handle = createHandler();
    let answer: (event: { data: WorkerResponse }) => void = () => {};
    return createEngineClient({
      addEventListener: (_type, listener) => void (answer = listener),
      postMessage: (request) => {
        const data = handle(request);
        setTimeout(() => answer({ data }));
      },
    });
  }
  const quiet = () => new Promise((r) => setTimeout(r, 50));

  it.each([
    ["a piece to build around", "Wide indigo jeans", "everyday"],
    ["another occasion", null, "work"],
  ] as const)("gives a fresh pick for %s when the forecast arrives before it is answered", async (_what, piece, occasion) => {
    const worker = inOrder();
    const deck = createDeck(() => worker);
    const wardrobe = demoWardrobe(0);
    const day: OutfitContext = { ...ctx, weather: { tempC: 18, rain: false } };
    await deck.open({ ...input, wardrobe, ctx: day });
    await quiet();
    const before = shown(deck);
    const mustInclude = piece ? [wardrobe.find((g) => g.name === piece)!.id] : undefined;
    const later: OutfitContext = { ...day, occasion, mustInclude, weather: { tempC: 19, rain: false } };
    const asked = { ...input, intent: "b", wardrobe };
    await Promise.all([
      deck.open({ ...asked, ctx: { ...later, weather: day.weather } }),
      deck.open({ ...asked, facts: "19", ctx: later }),
    ]);
    await quiet();
    const first = createOutfitSession(wardrobe, later).first()!;
    expect(first.key).not.toBe(before);
    expect(shown(deck)).toBe(first.key);
    for (const id of mustInclude ?? []) {
      expect(deck.get().outfits.filter((o) => !o.pieceIds.includes(id))).toEqual([]);
    }
  });

  it("keeps the newer question when an older one is still being checked", async () => {
    const worker = inOrder();
    const deck = createDeck(() => worker);
    const wardrobe = demoWardrobe(0);
    const day: OutfitContext = { ...ctx, weather: { tempC: 24, rain: false } };
    const event: OutfitContext = { ...day, occasion: "event" };
    await deck.open({ ...input, wardrobe, ctx: day });
    await quiet();
    for (let i = 0; i < 5; i++) {
      deck.next();
      await quiet();
    }
    // A forecast arrives, and the occasion changes before the row has been judged again.
    const older = deck.open({ ...input, facts: "23", wardrobe, ctx: { ...day, weather: { tempC: 23, rain: false } } });
    await Promise.all([older, deck.open({ ...input, intent: "event", facts: "23", wardrobe, ctx: event })]);
    await quiet();
    const first = createOutfitSession(wardrobe, event).first()!;
    expect(shown(deck)).toBe(first.key);
    for (const o of deck.get().outfits) {
      expect(evaluate(o.pieceIds.map((id) => wardrobe.find((g) => g.id === id)!), event).rejected).toEqual([]);
    }
  });

  const at = (tempC: number): OutfitContext => ({ ...ctx, weather: { tempC, rain: false } });
  const failsAt = (deck: ReturnType<typeof createDeck>, wardrobe: ReturnType<typeof demoWardrobe>, tempC: number) =>
    evaluate(deck.get().outfits[deck.get().at]!.pieceIds.map((id) => wardrobe.find((g) => g.id === id)!), at(tempC)).rejected;

  it("does not undo a passed-on outfit into a question it does not answer", async () => {
    const worker = inOrder();
    const deck = createDeck(() => worker);
    const wardrobe = demoWardrobe(0);
    const jeans = wardrobe.find((g) => g.name === "Wide indigo jeans")!.id;
    await deck.open({ ...input, wardrobe, ctx: at(18) });
    await quiet();
    const gone = shown(deck);
    const undo = deck.hide();
    await deck.open({ ...input, intent: "b", wardrobe, ctx: { ...at(18), mustInclude: [jeans] } });
    await quiet();
    const built = shown(deck);
    undo();
    await quiet();
    expect(shown(deck)).toBe(built);
    expect(deck.get().outfits.map((o) => o.key)).not.toContain(gone);
  });

  it.each([
    ["no longer passes", -5, false],
    ["still passes", 24, true],
  ])("judges a passed-on outfit again on Undo after the forecast moves and it %s", async (_what, tempC, back) => {
    const worker = inOrder();
    const deck = createDeck(() => worker);
    const wardrobe = demoWardrobe(0);
    await deck.open({ ...input, wardrobe, ctx: at(24) });
    await quiet();
    const gone = shown(deck);
    const undo = deck.hide();
    await deck.open({ ...input, facts: "later", wardrobe, ctx: at(tempC) });
    await quiet();
    undo();
    await quiet();
    expect(shown(deck) === gone).toBe(back);
    expect(failsAt(deck, wardrobe, tempC)).toEqual([]);
  });

  it("drops an outfit kept only because it was worn, once it is not", async () => {
    const worker = inOrder();
    const deck = createDeck(() => worker);
    const wardrobe = demoWardrobe(0);
    await deck.open({ ...input, wardrobe, ctx: at(24) });
    await quiet();
    const worn = deck.get().outfits[0]!;
    await deck.open({ ...input, wardrobe, ctx: at(24), worn });
    await deck.open({ ...input, facts: "cold", wardrobe, ctx: at(-5), worn });
    await quiet();
    expect(shown(deck)).toBe(worn.key);
    await deck.open({ ...input, facts: "cold", wardrobe, ctx: at(-5) });
    await quiet();
    expect(shown(deck)).not.toBe(worn.key);
    expect(failsAt(deck, wardrobe, -5)).toEqual([]);
    // Undo of "Not wearing it today": it is worn again, so it comes back.
    await deck.open({ ...input, facts: "cold", wardrobe, ctx: at(-5), worn });
    expect(shown(deck)).toBe(worn.key);
  });

  it("leaves the row alone when an outfit that still passes stops being worn", async () => {
    const worker = inOrder();
    const deck = createDeck(() => worker);
    const wardrobe = demoWardrobe(0);
    await deck.open({ ...input, wardrobe, ctx: at(18) });
    await quiet();
    deck.next();
    await quiet();
    const worn = deck.get().outfits[1]!;
    await deck.open({ ...input, wardrobe, ctx: at(18), worn });
    const row = deck.get().outfits;
    await deck.open({ ...input, wardrobe, ctx: at(18) });
    await quiet();
    expect(deck.get().outfits).toBe(row);
    expect(shown(deck)).toBe(worn.key);
  });

  it("starts again after the engine fails", async () => {
    let broken = true;
    const deck = createDeck(() => (broken ? (((async () => Promise.reject(new Error("no"))) as unknown) as Engine) : engine(["a"]).send));
    await deck.open(input);
    expect(deck.get().status).toBe("error");
    broken = false;
    deck.reset();
    await deck.open(input);
    expect([deck.get().status, shown(deck)]).toEqual(["ready", "a"]);
  });
});
