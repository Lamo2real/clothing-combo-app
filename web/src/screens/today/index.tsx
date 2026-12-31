// Today: the outfit is the song that is playing. The figure, one line with its name, and Back, Wear today, Next.
// Everything else is in the sheet, which stands beside the figure where there is room.
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { navigate, useRoute } from "../../app/nav";
import { store, useStore } from "../../data/store";
import { localDay, prefs } from "../../data/util";
import type { Garment, Outfit, OutfitContext } from "../../shared/types";
import { Button, Empty, Icon, IconButton, Row, Rows, Skeleton, Thumb, WearButton, haptic, jump, spring, toast, usePressed, useTheme } from "../../ui";
import { Backdrop } from "./Backdrop";
import { mainHex, toneOf } from "./tone";
import { Conditions, MILD } from "./Conditions";
import { createDeck, type DeckState } from "./deck";
import { startEngine } from "./engine";
import { LaundrySheet, useLaundry } from "./Laundry";
import { PieceSheet } from "./PieceSheet";
import { Stage, type Area } from "./Stage";
import { attempt, dateLine, factOf, ORDER, outfitName, SLOT_NAMES } from "./words";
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

/** A sideways swipe turns to another outfit, the name following the finger; up or down opens or closes the sheet. */
function useSwipe(follows: { current: HTMLElement | null }, turn: (by: 1 | -1) => void, lift: (up: boolean) => void) {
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
    if (follows.current) void spring(follows.current, { x: 0 });
    if (Math.abs(at.dx) >= SWIPE) turn(at.dx < 0 ? 1 : -1);
  };
  return {
    onPointerDown(e: PointerEvent) {
      swiped.current = false;
      const target = e.target as Element;
      // The row of pieces scrolls sideways itself when it does not fit.
      const row = target.closest(".pieces");
      if (e.button !== 0 || target.closest("[role=dialog]") || (row && row.scrollWidth > row.clientWidth)) return;
      // A sheet scrolled down is being scrolled back, not dragged away.
      const body = target.closest(".today__content");
      if (body && body.scrollTop > 0) return;
      from.current = { x: e.clientX, y: e.clientY, dx: 0, sideways: false };
    },
    onPointerMove(e: PointerEvent) {
      const at = from.current;
      if (!at) return;
      at.dx = e.clientX - at.x;
      if (!at.sideways) {
        const dy = Math.abs(e.clientY - at.y);
        if (dy > 12 && dy > Math.abs(at.dx)) {
          // Back, Wear today and Next are only ever pressed: a finger that slides up off one opens nothing.
          if ((e.target as Element).closest(".actions")) from.current = null;
          // Held on to until it lifts, or it is lost as soon as it leaves the panel.
          else e.currentTarget.setPointerCapture?.(e.pointerId);
          return;
        }
        if (Math.abs(at.dx) < 12) return;
        at.sideways = swiped.current = true;
        // Taken from whatever button the finger started on, so lifting it does not press that button.
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }
      if (follows.current) jump(follows.current, { x: at.dx * 0.35 });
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

function useMedia(query: string): boolean {
  const [list] = useState(() => (typeof matchMedia === "function" ? matchMedia(query) : null));
  return useSyncExternalStore(
    (changed) => {
      list?.addEventListener("change", changed);
      return () => list?.removeEventListener("change", changed);
    },
    () => !!list?.matches,
  );
}

/** The same two queries as in today.css put the outfit's details beside the figure instead of in a sheet. */
const BESIDE = "(min-width: 900px), (orientation: landscape) and (max-height: 500px)";
/** A computer's window, not a phone turned on its side. */
const COMPUTER = "(min-width: 900px) and (min-height: 501px)";

/** The filled heart and the filled bookmark are their own answer: no ring or tick takes their place. */
function Toggle({ on, label, icon, row, onClick }: { on: boolean; label: string; icon: "heart" | "bookmark"; row?: boolean; onClick(): unknown }) {
  const { props } = usePressed({ onClick });
  return (
    <button type="button" {...props} className={row ? "row" : "icon-btn"} aria-label={row ? undefined : label} title={row ? undefined : label} aria-pressed={on}>
      <Icon name={icon} filled={on} />
      {row && <span className="row__text">{label}</span>}
    </button>
  );
}

const MARK_FAILED = "That could not be saved on this device";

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
  const [washing, setWashing] = useState(false);
  const question = useLaundry(day);
  const theme = useTheme();
  const beside = useMedia(BESIDE);
  const computer = useMedia(COMPUTER);
  const content = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const details = useRef<HTMLDivElement>(null);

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
  const name = outfitName(pieces);
  const why = factOf(outfit?.reason ?? "");
  const tone = toneOf(mainHex(pieces), theme);
  // Worked out ahead, so that Next and Back have nothing to wait for.
  for (const next of neighbours) toneOf(mainHex(next), theme);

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
  const swipe = useSwipe(title, move, setMore);

  useLayoutEffect(() => {
    if (!step) return;
    for (const el of [title.current, content.current]) {
      if (el) void spring(el, { x: 0, opacity: 1 }, { from: { x: turn * 24, opacity: 0 } });
    }
    // Only when another outfit is shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // The sheet takes the focus when it opens, and hands it back to its handle when it closes.
  const wasMore = useRef(false);
  useEffect(() => {
    if (more === wasMore.current) return;
    wasMore.current = more;
    if (more) details.current?.focus({ preventScroll: true });
    else if (document.activeElement === document.body || details.current?.contains(document.activeElement)) {
      handle.current?.focus({ preventScroll: true });
    }
  }, [more]);

  const wearIt = () => {
    if (!outfit) return;
    const ids = outfit.pieceIds;
    if (wearing) {
      const saved = store.unwear();
      toast("Not wearing it today", { action: { label: "Undo", run: () => void store.wearToday(ids) } });
      return attempt(saved, MARK_FAILED);
    }
    prefs.set("worn", `${keyOf(ids)}\n${outfit.reason}`);
    return attempt(store.wearToday(ids), "Today's outfit could not be saved on this device");
  };
  const like = () => outfit && attempt(store.mark(outfit.key, { opinion: liked ? null : "liked" }), MARK_FAILED);
  /** A double tap only ever likes. */
  const love = () => {
    if (!outfit || liked) return;
    haptic("success");
    void attempt(store.mark(outfit.key, { opinion: "liked" }), MARK_FAILED);
  };
  const notForMe = () => {
    if (!outfit) return;
    const before = liked ? "liked" : null;
    const restore = deck.hide();
    haptic("step");
    setMore(false);
    // Saving is separate, so a saved outfit stays saved.
    const saved = store.mark(outfit.key, { opinion: "disliked" });
    toast("You will not see that outfit again", {
      action: {
        label: "Undo",
        run: () => {
          restore();
          void store.mark(outfit.key, { opinion: before });
        },
      },
    });
    return attempt(saved, MARK_FAILED);
  };

  const inWash = garments.filter((g) => g.unavailable);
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
          : { title: "You are offline", text: "Connect once to load your wardrobe" };
      }
      return {
        title: "Your wardrobe is empty",
        text: "A top, trousers and shoes make your first outfit",
        actions: <Button variant="primary" onClick={() => navigate("/add")}>Add photos</Button>,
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
          <Button variant="primary" onClick={() => navigate("/add")}>Add photos</Button>
          {!!mustInclude?.length && <Button onClick={anyOutfit}>Show any outfit</Button>}
          {inWash.length > 0 && (
            <Button onClick={() => attempt(store.updateGarments(inWash.map((g) => g.id), { unavailable: false }), MARK_FAILED)}>
              Bring back from the wash
            </Button>
          )}
          {toCheck > 0 && <Button onClick={() => navigate("/wardrobe")}>Check {toCheck === 1 ? "1 piece" : `${toCheck} pieces`}</Button>}
          {occasion !== "everyday" && (
            <Button onClick={() => attempt(store.updateSettings({ occasion: "everyday" }), MARK_FAILED)}>Try everyday</Button>
          )}
        </>
      ),
    };
  };
  const empty = outfit ? null : message();

  /** The sheet lies over the figure and the controls. */
  const covered = more && !beside && !empty;
  const asking = !mustInclude?.length && question;

  return (
    <div className={`today${covered ? " today--more" : ""}${empty ? " today--empty" : ""}`}>
      <Backdrop tone={tone} />
      <Stage pieces={pieces} neighbours={neighbours} turn={turn} area={areaOf(sheetOpen ? piece : null)} onDoubleTap={love} inert={covered}>
        {!!garments.length && <Conditions />}
      </Stage>
      <section className="today__panel" aria-label="Today's outfit" {...swipe}>
        {computer && <Suspense fallback={null}><GetAppOffer /></Suspense>}
        <div className="today__bar" inert={covered}>
          {asking && (
            <div className="today__notice">
              <button type="button" data-press="" aria-haspopup="dialog" onClick={() => setWashing(true)}>{asking.text}</button>
              <IconButton icon="close" label="Nothing to wash" onClick={asking.done} />
            </div>
          )}
          {!!mustInclude?.length && (
            <div className="today__notice">
              <p>Built around {forced || "a piece that is gone"}</p>
              <IconButton icon="close" label="Show any outfit" onClick={anyOutfit} />
            </div>
          )}
          {!empty && atEnd && at > 0 && <p className="today__notice">Last outfit for today</p>}
          {!empty && (
            <div className="today__line">
              <div ref={title} className="today__name">
                {outfit ? <h1 title={name} onClick={() => setMore(true)}>{name}</h1> : (
                  <h1><span className="visually-hidden">Getting your outfit</span><Skeleton width={200} height={22} /></h1>
                )}
                <button ref={handle} type="button" className="icon-btn today__handle" data-press="" aria-label="Details" title="Details"
                  aria-expanded={more} onClick={() => setMore(true)}>
                  <Icon name="up" size={20} />
                </button>
              </div>
              {outfit && <Toggle on={liked} label="Like" icon="heart" onClick={like} />}
            </div>
          )}
        </div>
        {empty ? (
          <div className="today__empty">
            <Empty page title={empty.title} text={empty.text}>
              <div className="today__choices">{empty.actions}</div>
            </Empty>
          </div>
        ) : (
          <>
            <div ref={details} className="today__details" role="group" aria-label="Outfit details" tabIndex={-1}>
              <div className="today__sheethead">
                <span className="today__grip" aria-hidden="true" />
                <h2 className="name">{name}</h2>
                <IconButton icon="close" label="Close" onClick={() => setMore(false)} />
              </div>
              <div ref={content} className="today__content">
                <p className="meta today__date">{dateLine(day)}</p>
                <ul className="pieces" aria-label="Pieces">
                  {outfit
                    ? pieces.map((g) => (
                      <li key={g.id}>
                        <button type="button" data-press="" className="pieces__chip" aria-haspopup="dialog" title={g.name}
                          onClick={() => { setPicked(g.id); setSheetOpen(true); }}>
                          <Thumb src={g.images?.thumb} alt="" retryKey={media} onError={() => void store.renewImages()} />
                          <span className="pieces__text">
                            <span className="pieces__name">{g.name}</span>
                            <span className="pieces__slot meta">{SLOT_NAMES[g.slot]}</span>
                          </span>
                        </button>
                      </li>
                    ))
                    : [0, 1, 2, 3].map((i) => <li key={i}><Skeleton width={72} height={96} radius={0} /></li>)}
                </ul>
                {why && <p className="meta today__why">{why}</p>}
                {outfit && (
                  <div className="today__marks">
                    <Rows>
                      <Toggle row on={saved} label="Save" icon="bookmark"
                        onClick={() => attempt(store.mark(outfit.key, { saved: !saved, outfit }), MARK_FAILED)} />
                      <Row icon="thumbDown" label="Not for me" chevron={false} onClick={notForMe} />
                      {asking && !beside && <Row icon="wash" label="Laundry" aria-haspopup="dialog" onClick={() => setWashing(true)} />}
                    </Rows>
                  </div>
                )}
              </div>
            </div>
            <div className="actions" inert={covered}>
              <IconButton icon="back" label="Back" disabled={!outfit || at === 0} onClick={() => move(-1)} />
              <WearButton wearing={wearing} onClick={wearIt} />
              <IconButton icon="next" label="Next" disabled={!outfit || atEnd} onClick={() => move(1)} />
            </div>
          </>
        )}
        <p className="visually-hidden" aria-live="polite">{outfit ? `${name}. ${pieces.map((g) => g.name).join(", ")}.` : ""}</p>
      </section>
      {covered && <div className="today__scrim" aria-hidden="true" onClick={() => setMore(false)} />}
      <PieceSheet piece={piece} open={sheetOpen} onClose={() => setSheetOpen(false)} onWearWith={() => setMore(false)} />
      <LaundrySheet question={question} open={washing} onClose={() => setWashing(false)} />
    </div>
  );
}
