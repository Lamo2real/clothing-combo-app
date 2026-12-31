// One garment: its photos, what to do with it, its suit, and Delete last.
import { useRef, useState } from "react";
import { navigate } from "../../app/nav";
import { store, useStore } from "../../data/store";
import { localDay, STUCK_MS, ulid } from "../../data/util";
import type { Garment } from "../../shared/types";
import { Button, IconButton } from "../../ui/Button";
import { Choice } from "../../ui/Choice";
import { haptic } from "../../ui/feedback";
import { Icon } from "../../ui/icons";
import { usePressState } from "../../ui/press";
import { reducedMotion } from "../../ui/motion";
import { Row, Rows } from "../../ui/Row";
import { Tabs } from "../../ui/Segmented";
import { Sheet } from "../../ui/Sheet";
import { Thumb } from "../../ui/Thumb";
import { toast, toastError } from "../../ui/toast";
import { metaOf } from "../today/words";
import { EditForm } from "./EditForm";
import {
  ago, canBeSuit, isSuitJacket, partners, suitCandidates, WEAR_DAYS, type Wear,
} from "./model";

type Side = "front" | "back";
const SIDES: readonly { value: Side; label: string }[] = [{ value: "front", label: "Front" }, { value: "back", label: "Back" }];

export function removeWithUndo(garments: readonly Garment[]): void {
  if (!garments.length) return;
  const undo = store.deleteGarments(garments.map((g) => g.id));
  const what = garments.length === 1 ? garments[0]!.name : `${garments.length} pieces`;
  toast(`Removed ${what}`, { action: { label: "Undo", run: () => void undo() }, closed: undo.hold() });
}

/** Front and back side by side: swipe between them, or use the two tabs. */
function Photos({ garment: g }: { garment: Garment }) {
  const media = useStore((s) => s.media);
  const strip = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState<Side>("front");
  const back = g.images?.back;
  const sides = back ? SIDES : SIDES.slice(0, 1);
  const show = (next: Side) => {
    setSide(next);
    const el = strip.current!;
    el.scrollTo?.({ left: next === "back" ? el.clientWidth : 0, behavior: reducedMotion() ? "auto" : "smooth" });
  };
  return (
    <div className="wd-photos">
      <div className="wd-photos__frame">
        <div ref={strip} className="wd-photos__strip"
          onScroll={(e) => {
            const el = e.currentTarget;
            if (el.clientWidth) setSide(el.scrollLeft > el.clientWidth / 2 ? "back" : "front");
          }}>
          {sides.map((s) => (
            <div key={s.value} className="wd-photos__page" aria-hidden={side !== s.value}>
              <Thumb src={s.value === "back" ? back : (g.images?.front ?? g.images?.thumb)} alt={`${g.name}, ${s.value}`}
                retryKey={media} onError={() => void store.renewImages()} />
            </div>
          ))}
        </div>
        {back && (
          <span className="wd-photos__dots" aria-hidden="true">
            {SIDES.map((s) => <span key={s.value} data-on={side === s.value || undefined} />)}
          </span>
        )}
      </div>
      {back && <Tabs<Side> label="Photo" value={side} onChange={show} options={SIDES} />}
    </div>
  );
}

function Suit({ garment: g, all, onOpen }: { garment: Garment; all: readonly Garment[]; onOpen(id: string): void }) {
  const [pick, setPick] = useState("");
  const linked = partners(g, all);
  const candidates = suitCandidates(g, all);
  const other = isSuitJacket(g) ? "trousers" : "jacket";
  const chosen = candidates.find((c) => c.id === pick) ?? candidates[0];
  if (!linked.length && (!canBeSuit(g) || (!candidates.length && !isSuitJacket(g)))) return null;

  const link = () => {
    if (!chosen) return false;
    return store.updateGarments([g.id, chosen.id], { setId: ulid() });
  };
  const unlink = () => store.updateGarments([g, ...linked].map((x) => x.id), { setId: null });

  return (
    <Rows title="Suit">
      {linked.length ? (
        <>
          {linked.map((p) => (
            <button key={p.id} type="button" data-press="" className="row" onClick={() => onOpen(p.id)}>
              <span className="wd-mini"><Thumb src={p.images?.thumb} alt="" /></span>
              <span className="row__text">{p.name}</span>
              <span className="row__end"><Icon name="next" size={20} /></span>
            </button>
          ))}
          <Row icon="link" label="Unlink suit" chevron={false} onClick={unlink} />
        </>
      ) : candidates.length ? (
        <>
          <Choice label={`Matching ${other}`} value={chosen!.id} onChange={setPick}>
            {candidates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Choice>
          <Row icon="link" label={`Link ${other}`} chevron={false} onClick={link} />
        </>
      ) : (
        <p className="secondary">A suit jacket is only worn with its trousers. Add them, then link them here.</p>
      )}
    </Rows>
  );
}

/** For an item whose photo never reached the server, such as a retake that was removed half way. */
function PhotoAgain({ garment }: { garment: Garment }) {
  const picker = useRef<HTMLInputElement>(null);
  const { state, run } = usePressState();
  const picked = (file?: File) => {
    if (!file) return;
    void run(async () => {
      try {
        await store.replacePhotos(garment.id, { front: file });
        toast("Uploading the photo");
      } catch (e) {
        toastError(`The photo was not saved. ${e instanceof Error ? e.message : "Try again."}`);
        return false;
      }
    });
  };
  return (
    <>
      <Row icon="camera" label="Add the photo again" busy={state === "busy"} onClick={() => picker.current?.click()} />
      <input ref={picker} type="file" accept="image/jpeg,image/png" hidden aria-label="New front photo"
        onChange={(e) => picked(e.target.files?.[0])} />
    </>
  );
}

function Body({ garment: g, all, wear, onEdit, onOpen, onClose }: {
  garment: Garment;
  all: readonly Garment[];
  wear?: Wear;
  onEdit(): void;
  onOpen(id: string): void;
  onClose(): void;
}) {
  const logged = useStore((s) => s.wear.length > 0);
  const uploading = useStore((s) => s.uploads.some((u) => u.id === g.id));
  const sending = useStore((s) => s.uploads.some((u) => u.id === g.id && (u.state === "waiting" || u.state === "uploading")));
  const [openedAt] = useState(() => Date.now());

  const ready = g.status === "ready";
  const processing = g.status === "queued" || g.status === "processing";
  const stuck = processing && !sending && openedAt - Date.parse(g.updatedAt) > STUCK_MS;
  const worn = wear
    ? `${wear.count === 1 ? "Once" : `${wear.count} times`}, last ${ago(wear.last, localDay())}`
    : logged ? `Not in ${WEAR_DAYS} days` : "Not yet";

  /** Shows at once, with Undo. No tick over the icon: the icon itself is the answer. */
  const toggle = (key: "favourite" | "unavailable", on: string, off: string) => {
    const value = !g[key];
    void store.updateGarment(g.id, { [key]: value });
    haptic("success");
    toast(value ? on : off, { action: { label: "Undo", run: () => void store.updateGarment(g.id, { [key]: !value }) } });
  };

  return (
    <div className="wd-detail">
      <Photos garment={g} />
      <div className="wd-detail__info">
        <div>
          <h3 className="name">{g.name}</h3>
          <p className="meta wd-detail__facts">
            <span className="dot" style={{ background: g.hex }} aria-hidden="true" />
            {metaOf(g)}
          </p>
        </div>

        <div className="wd-detail__actions">
          <Button variant="primary" data-autofocus disabled={!ready || g.unavailable}
            onClick={() => navigate("/", { mustInclude: [g.id] })}>
            Wear with this
          </Button>
          <IconButton icon="heart" label="Favourite" filled={g.favourite} aria-pressed={g.favourite}
            onClick={() => toggle("favourite", "Added to favourites", "Removed from favourites")} />
          <IconButton icon="wash" label="In the wash" className="wd-toggle" aria-pressed={g.unavailable}
            onClick={() => toggle("unavailable", "In the wash, left out of outfits", "Back from the wash")} />
          <IconButton icon="edit" label="Edit" onClick={onEdit} />
        </div>

        {processing && !stuck && <p className="secondary">Still processing. It is ready in a moment.</p>}
        {stuck && (
          <div className="wd-notice">
            <Icon name="alert" size={20} />
            <p>This is taking too long. A photo may not have arrived.</p>
            <Button icon="retry" onClick={() => store.retryGarment(g.id)}>Try again</Button>
          </div>
        )}
        {g.status === "review" && (
          <div className="wd-notice">
            <Icon name="alert" size={20} />
            <p>{g.problem ?? "This one needs a quick check before it can be worn."}</p>
            <Button onClick={() => navigate("/add", { garment: g.id })}>Check it</Button>
          </div>
        )}
        {g.status === "failed" && (
          <div className="wd-notice wd-notice--bad">
            <Icon name="alert" size={20} />
            <p>{g.problem ?? "The photo could not be processed."}</p>
            <Button icon="retry" onClick={() => store.retryGarment(g.id)}>Try again</Button>
            <Button icon="camera" onClick={() => navigate("/add", { garment: g.id })}>Retake photos</Button>
          </div>
        )}

        <Rows>
          {(stuck || g.status === "failed" || (g.status === "queued" && !uploading)) && <PhotoAgain garment={g} />}
          <Row icon="today" label="Worn" value={worn} />
          {g.unavailable && <Row icon="wash" label="In the wash" value="Left out of outfits" />}
        </Rows>

        <Suit garment={g} all={all} onOpen={onOpen} />

        <Row icon="trash" label="Delete" danger chevron={false} onClick={() => { onClose(); removeWithUndo([g]); }} />
      </div>
    </div>
  );
}

export function Detail({ open, id, wear, onOpen, onClose }: {
  open: boolean;
  /** Stays set while the sheet slides away, so its content does not vanish first. */
  id: string | null;
  wear: Map<string, Wear>;
  onOpen(id: string): void;
  onClose(): void;
}) {
  const all = useStore((s) => s.garments);
  const g = all.find((x) => x.id === id);
  // Which item is being edited: opening another one, or closing, leaves the form.
  const [edited, setEdited] = useState<string | null>(null);
  if (edited && (!open || edited !== id)) setEdited(null);
  const editing = !!g && edited === g.id;
  return (
    <Sheet open={open && !!g} onClose={onClose} title={editing ? "Edit" : (g?.name ?? "Item")}>
      {g && (editing
        ? <EditForm key={g.id} garment={g} onDone={() => setEdited(null)} />
        : <Body key={g.id} garment={g} all={all} wear={wear.get(g.id)} onEdit={() => setEdited(g.id)} onOpen={onOpen} onClose={onClose} />)}
    </Sheet>
  );
}
