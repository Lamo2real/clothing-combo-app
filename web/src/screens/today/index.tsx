// Today: the outfit, on the mannequin and by name, with Back, Wear today and Next under the thumb.
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent } from "react";
import { navigate, useRoute } from "../../app/nav";
import { store, useStore } from "../../data/store";
import { localDay, prefs } from "../../data/util";
import type { Garment, Outfit, OutfitContext } from "../../shared/types";
import { Button, Icon, IconButton, Skeleton, Thumb, WearButton, haptic, jump, spring, toast } from "../../ui";
import { Conditions, MILD } from "./Conditions";
import { createDeck, type DeckState } from "./deck";
import { startEngine } from "./engine";
import { Laundry } from "./Laundry";
import { PieceSheet } from "./PieceSheet";
import { Stage, type Area } from "./Stage";
import { dateLine, nameAndWhy, ORDER, SLOT_NAMES } from "./words";
import "./today.css";

// Quiet, and not part of what Today needs: if its code cannot be fetched there is simply no offer.
const GetAppOffer = lazy(() => import("../../ui/GetApp").then((m) => ({ default: m.GetAppOffer }), () => ({ default: () => null })));

// Outlives the screen, so coming back from another tab shows the same outfit.
const deck = createDeck(startEngine);

const keyOf = (ids: string[]) => [...ids].sort().join("+");

/** The sentence of the outfit being worn, so it keeps its name after the app is closed. */
function wornReason(key: string): string {
  const [at, reason] = (prefs.get("worn") ?? "").split("\n");
  return at === key ? (reason ?? "") : "";
}

function useDay(): string {
  const [day, setDay] = useState(() => localDay());
  useEffect(() => {
    // The app may stay open past midnight.
    const check = () => setDay(localDay());
    document.addEventListener("visibilitychange", check);
    addEventListener("focus", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      removeEventListener("focus", check);
    };
  }, []);
  return day;
}

/** Asks the deck again whenever something that decides the pick has changed. */
function useOutfits(day: string, retry: number): DeckState {
  const garments = useStore((s) => s.garments);
  const marks = useStore((s) => s.marks);
  const wear = useStore((s) => s.wear);
  const weather = useStore((s) => s.weather);
  const occasion = useStore((s) => s.me.settings.occasion);
  const style = useStore((s) => s.me.style) ?? undefined;
  const mustInclude = useRoute().state.mustInclude;

  useEffect(() => {
    if (!garments.length) return deck.reset();
    const { tempC, rain } = weather ?? MILD;
    // A forecast drifting keeps the outfit; a temperature chosen by hand asks for another.
    const byHand = weather?.source === "hand" ? tempC : null;
    const todays = wear.find((e) => e.day === day);
    const worn: Outfit | undefined =
      todays && !mustInclude?.length && todays.pieceIds.every((id) => garments.some((g) => g.id === id))
        ? { key: keyOf(todays.pieceIds), pieceIds: todays.pieceIds, score: 100, reason: wornReason(keyOf(todays.pieceIds)) }
        : undefined;
    const ctx: OutfitContext = {
      occasion, style, day, mustInclude,
      weather: { tempC, rain },
      history: wear,
      disliked: marks.disliked,
      // A saved outfit counts as liked, unless it has since been turned down.
      liked: [...marks.liked, ...marks.saved.map((o) => o.key).filter((k) => !marks.disliked.includes(k))],
    };
    // Pictures and names do not change the pick, and are not sent to the engine.
    const wardrobe = garments.map((g) => ({ ...g, images: undefined, landmarks: undefined, problem: undefined }));
    const facts = JSON.stringify([tempC, wardrobe.map((g) => [
      g.id, g.status, g.unavailable, g.slot, g.sub, g.hex, g.formality, g.warmth, g.fit, g.pattern, g.scale, g.texture, g.setId,
    ])]);
    void deck.open({ intent: JSON.stringify([day, occasion, style, rain, byHand, mustInclude]), facts, wardrobe, ctx, worn });
    // Marks and wear are read when a pick is made; changing them must not reshuffle the row.
  }, [garments, marks, wear, weather, occasion, style, mustInclude, day, retry]);

  return useSyncExternalStore(deck.subscribe, deck.get);
}

const SWIPE = 56;
const LIFT = 32;

/** A sideways swipe on the sheet turns to another outfit, its content following the finger; up or down opens or closes it. */
function useSwipe(content: { current: HTMLElement | null }, turn: (by: 1 | -1) => void, lift: (up: boolean) => void) {
  const from = useRef<{ x: number; y: number; dx: number; sideways: boolean } | null>(null);
  const swiped = useRef(false);
  const end = (e: PointerEvent) => {
    const at = from.current;
    from.current = null;
    if (!at) return;
    const dy = e.clientY - at.y;
    // A cancelled pointer is the browser scrolling the sheet, not a lift.
    if (!at.sideways) {
      if (e.type === "pointerup" && Math.abs(dy) >= LIFT && Math.abs(dy) > Math.abs(e.clientX - at.x)) {
        swiped.current = true;
        lift(dy < 0);
      }
      return;
    }
    if (content.current) void spring(content.current, { x: 0 });
    if (Math.abs(at.dx) >= SWIPE) turn(at.dx < 0 ? 1 : -1);
  };
  return {
    onPointerDown(e: PointerEvent) {
      swiped.current = false;
      const target = e.target as Element;
      // The row of pieces scrolls sideways itself when it does not fit.
      const row = target.closest(".pieces");
      if (e.button !== 0 || target.closest("[role=dialog]") || (row && row.scrollWidth > row.clientWidth)) return;
      // An open sheet may scroll; then only its top row drags it.
      const box = e.currentTarget;
      if (box.scrollTop > 0 && !target.closest(".today__bar")) return;
      from.current = { x: e.clientX, y: e.clientY, dx: 0, sideways: false };
    },
    onPointerMove(e: PointerEvent) {
      const at = from.current;
      if (!at) return;
      at.dx = e.clientX - at.x;
      if (!at.sideways) {
        const dy = Math.abs(e.clientY - at.y);
        if (dy > 12 && dy > Math.abs(at.dx)) {
          // Up or down: held on to until it lifts, or it is lost as soon as it leaves the sheet. Not from the three main
          // buttons, so a press that slides a little still counts there.
          if (!(e.target as Element).closest(".actions")) e.currentTarget.setPointerCapture?.(e.pointerId);
          return;
        }
        if (Math.abs(at.dx) < 12) return;
        at.sideways = swiped.current = true;
        // Taken from whatever button the finger started on, so lifting it does not press that button.
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }
      if (content.current) jump(content.current, { x: at.dx * 0.35 });
    },
    onPointerUp: end,
    onPointerCancel: end,
    onClickCapture(e: { stopPropagation(): void; preventDefault(): void }) {
      if (!swiped.current) return;
      swiped.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
  };
}

const areaOf = (g: Garment | null): Area =>
  !g || g.slot === "watch" ? "full" : g.slot === "shoes" || g.slot === "socks" ? "feet" : g.slot === "bottom" || g.slot === "belt" ? "legs" : "torso";

function NotForMe({ onClick }: { onClick(): void }) {
  return (
    <button type="button" className="icon-btn" data-press="" aria-label="Not for me" title="Not for me" onClick={onClick}>
      <svg className="icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
        strokeLinecap="round" aria-hidden="true">
        <path d="M19.5 12a7.5 7.5 0 1 1-15 0a7.5 7.5 0 0 1 15 0M6.7 6.7l10.600 10.600" />
      </svg>
    </button>
  );
}

export default function Today() {
  const day = useDay();
  const [retry, setRetry] = useState(0);
  const { status, outfits, at, gap, turn, step, done } = useOutfits(day, retry);
  const garments = useStore((s) => s.garments);
  const wear = useStore((s) => s.wear);
  const marks = useStore((s) => s.marks);
  const media = useStore((s) => s.media);
  const synced = useStore((s) => s.synced);
  const online = useStore((s) => s.online);
  const occasion = useStore((s) => s.me.settings.occasion);
  const mustInclude = useRoute().state.mustInclude;
  const [picked, setPicked] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  // On a phone held upright the sheet starts closed: the outfit and its three buttons, nothing else.
  const [more, setMore] = useState(false);
  const [glow, setGlow] = useState(0);
  const [inset, setInset] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);

  const byId = useMemo(() => new Map(garments.map((g) => [g.id, g])), [garments]);
  const piecesOf = (o: Outfit | undefined) =>
    (o?.pieceIds ?? [])
      .flatMap((id) => byId.get(id) ?? [])
      .sort((a, b) => ORDER.indexOf(a.slot) - ORDER.indexOf(b.slot));

  const outfit = status === "ready" && garments.length ? outfits[at] : undefined;
  const pieces = piecesOf(outfit);
  const neighbours = outfit ? [...outfits.slice(at + 1, at + 4), ...outfits.slice(Math.max(0, at - 1), at)].map(piecesOf) : [];
  const todays = wear.find((e) => e.day === day);
  const wearing = !!outfit && !!todays && keyOf(todays.pieceIds) === keyOf(outfit.pieceIds);
  const liked = !!outfit && marks.liked.includes(outfit.key);
  const saved = !!outfit && marks.saved.some((o) => o.key === outfit.key);
  const atEnd = done && at >= outfits.length - 1;
  const { name, why } = nameAndWhy(outfit?.reason ?? "");

  const move = (by: 1 | -1) => {
    if (!outfit || (by === 1 ? atEnd : at === 0)) return;
    haptic("step");
    if (by === 1) deck.next();
    else deck.back();
  };
  const moving = useRef(move);
  useEffect(() => {
    moving.current = move;
  });
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      // Escape closes the phone's sheet, wherever the focus is (Safari leaves it on the page after a tap).
      if (e.key === "Escape" && !document.querySelector("[role=dialog]")) return setMore(false);
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      // Controls that use the arrows themselves, and anything under a sheet, are left alone.
      if ((e.target as Element).closest?.("input, select, textarea") || document.querySelector("[role=dialog]")) return;
      e.preventDefault();
      moving.current(e.key === "ArrowRight" ? 1 : -1);
    };
    addEventListener("keydown", keys);
    return () => removeEventListener("keydown", keys);
  }, []);
  const swipe = useSwipe(content, move, setMore);

  useLayoutEffect(() => {
    if (content.current && step) {
      void spring(content.current, { x: 0, opacity: 1 }, { from: { x: turn * 24, opacity: 0 } });
    }
    // Only when another outfit is shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // On phones held upright the sheet lies over the stage, which frames the mannequin above it.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el || typeof ResizeObserver !== "function") return;
    // The same two queries as in today.css put the panel beside the stage.
    const beside = matchMedia("(min-width: 900px), (orientation: landscape) and (max-height: 500px)");
    const measure = () => setInset(beside.matches ? 0 : el.offsetHeight);
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    beside.addEventListener("change", measure);
    return () => {
      watch.disconnect();
      beside.removeEventListener("change", measure);
    };
  }, []);

  const wearIt = () => {
    if (!outfit) return;
    const ids = outfit.pieceIds;
    if (wearing) {
      void store.unwear();
      toast("Not wearing it today.", { action: { label: "Undo", run: () => void store.wearToday(ids) } });
    } else {
      setGlow((n) => n + 1);
      prefs.set("worn", `${keyOf(ids)}\n${outfit.reason}`);
      void store.wearToday(ids);
    }
  };
  const notForMe = () => {
    if (!outfit) return;
    const before = liked ? "liked" : null;
    const restore = deck.hide();
    haptic("step");
    // Saving is separate, so a saved outfit stays saved.
    void store.mark(outfit.key, { opinion: "disliked" });
    toast("You will not see that outfit again.", {
      action: {
        label: "Undo",
        run: () => {
          restore();
          void store.mark(outfit.key, { opinion: before });
        },
      },
    });
  };

  const washing = garments.filter((g) => g.unavailable);
  const toCheck = garments.filter((g) => g.status === "review").length;
  const anyOutfit = () => navigate("/", {}, true);
  const forced = (mustInclude ?? []).flatMap((id) => byId.get(id)?.name ?? []).join(", ");
  const piece = picked ? (byId.get(picked) ?? null) : null;

  /** What is said when there is no outfit to show. */
  const message = () => {
    if (!garments.length) {
      if (!synced) {
        return online
          ? null
          : { title: "You are offline", text: "Connect once to load your wardrobe." };
      }
      return {
        title: "Your wardrobe is empty",
        text: "Add a top, a pair of trousers and a pair of shoes to get your first outfit.",
        actions: <Button variant="primary" onClick={() => navigate("/add")}>Add clothes</Button>,
      };
    }
    if (status === "error") {
      return {
        title: "No outfit yet",
        text: "Outfits could not be worked out on this device just now.",
        actions: <Button variant="primary" onClick={() => { deck.reset(); setRetry((n) => n + 1); }}>Try again</Button>,
      };
    }
    if (status !== "gap") return null;
    return {
      title: "No outfit yet",
      text: gap?.message ?? "You have passed on every outfit that works here. Add clothes for new ones.",
      actions: (
        <>
          <Button variant="primary" onClick={() => navigate("/add")}>Add clothes</Button>
          {!!mustInclude?.length && <Button onClick={anyOutfit}>Show any outfit</Button>}
          {washing.length > 0 && (
            <Button onClick={() => void store.updateGarments(washing.map((g) => g.id), { unavailable: false })}>
              Bring back from the wash
            </Button>
          )}
          {toCheck > 0 && <Button onClick={() => navigate("/wardrobe")}>Check {toCheck === 1 ? "1 piece" : `${toCheck} pieces`}</Button>}
          {occasion !== "everyday" && (
            <Button onClick={() => void store.updateSettings({ occasion: "everyday" })}>Try everyday</Button>
          )}
        </>
      ),
    };
  };
  const empty = outfit ? null : message();

  return (
    <div className={`today${more ? " today--more" : ""}${empty ? " today--empty" : ""}`} style={{ "--inset": `${inset}px` } as CSSProperties}>
      {/* A little more than the sheet, so the shoes' reflection shows above its rounded edge. */}
      <Stage pieces={pieces} neighbours={neighbours} turn={turn} inset={inset && inset + 16} area={areaOf(sheetOpen ? piece : null)} glow={glow} />
      <section ref={panel} className="today__panel" aria-label="Today's outfit" {...swipe}>
        <Suspense fallback={null}><GetAppOffer /></Suspense>
        <div className="today__bar">
          <div className="today__top"><Conditions /></div>
          {!empty && (
            <button type="button" className="today__handle" data-press="" aria-expanded={more} onClick={() => setMore(!more)}>
              Details<Icon name="up" size={18} />
            </button>
          )}
        </div>
        {/* One question at a time on a small screen. */}
        {!mustInclude?.length && <Laundry day={day} />}
        {!!mustInclude?.length && (
          <div className="around">
            <p>Built around {forced || "a piece that is gone"}</p>
            <IconButton icon="close" label="Show any outfit" onClick={anyOutfit} />
          </div>
        )}
        <div ref={content} className="today__content">
          {empty ? (
            <div className="today__empty">
              <h1 className="display">{empty.title}</h1>
              <p className="secondary">{empty.text}</p>
              <div className="today__choices">{empty.actions}</div>
            </div>
          ) : (
            <>
              <div className="today__head">
                <div className="today__name">
                  <p className="caption today__date">{dateLine(day)}</p>
                  {outfit ? <h1 className="display">{name}</h1> : (
                    <h1><span className="visually-hidden">Getting your outfit</span><Skeleton width="70%" height={28} /></h1>
                  )}
                </div>
                {outfit && (
                  <div className="today__marks">
                    <IconButton icon="heart" label="Like" filled={liked} aria-pressed={liked}
                      onClick={() => void store.mark(outfit.key, { opinion: liked ? null : "liked" })} />
                    <IconButton icon="bookmark" label="Save" filled={saved} aria-pressed={saved}
                      onClick={() => void store.mark(outfit.key, { saved: !saved, outfit })} />
                    <NotForMe onClick={notForMe} />
                  </div>
                )}
              </div>
              <ul className="pieces" aria-label="Pieces">
                {outfit
                  ? pieces.map((g) => (
                    <li key={g.id}>
                      <button type="button" data-press="" className="pieces__chip" aria-haspopup="dialog" title={g.name}
                        onClick={() => { setPicked(g.id); setSheetOpen(true); }}>
                        <Thumb src={g.images?.thumb} alt="" retryKey={media} onError={() => void store.renewImages()} />
                        <span className="pieces__text">
                          <span className="pieces__name">{g.name}</span>
                          <span className="pieces__slot caption">{SLOT_NAMES[g.slot]}</span>
                        </span>
                      </button>
                    </li>
                  ))
                  : [0, 1, 2, 3].map((i) => <li key={i}><Skeleton width={56} height={70} /></li>)}
              </ul>
              <p className="secondary today__why">{atEnd && at > 0 ? "That is every outfit for today." : why}</p>
            </>
          )}
        </div>
        {!empty && (
          <div className="actions">
            <Button disabled={!outfit || at === 0} onClick={() => move(-1)}><Icon name="back" size={20} />Back</Button>
            <WearButton wearing={wearing} onClick={wearIt} />
            <Button disabled={!outfit || atEnd} onClick={() => move(1)}>Next<Icon name="next" size={20} /></Button>
          </div>
        )}
        <p className="visually-hidden" aria-live="polite">{outfit ? `${name}. ${pieces.map((g) => g.name).join(", ")}.` : ""}</p>
      </section>
      <PieceSheet piece={piece} open={sheetOpen} onClose={() => setSheetOpen(false)} />
    </div>
  );
}
