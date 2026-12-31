// One garment: its photo, how often it is worn, what to do with it, and its suit.
import { useRef, useState } from "react";
import { navigate } from "../../app/nav";
import { store, useStore } from "../../data/store";
import { localDay, STUCK_MS, ulid } from "../../data/util";
import type { Garment } from "../../shared/types";
import { Button } from "../../ui/Button";
import { Switch } from "../../ui/Field";
import { Icon } from "../../ui/icons";
import { Segmented } from "../../ui/Segmented";
import { Sheet } from "../../ui/Sheet";
import { Thumb } from "../../ui/Thumb";
import { toast } from "../../ui/toast";
import { EditForm } from "./EditForm";
import {
  ago, canBeSuit, capital, colourName, isSuitJacket, partners, suitCandidates, WEAR_DAYS, type Wear,
} from "./model";

type Side = "front" | "back";
const SIDES: readonly { value: Side; label: string }[] = [{ value: "front", label: "Front" }, { value: "back", label: "Back" }];

export function removeWithUndo(garments: readonly Garment[]): void {
  if (!garments.length) return;
  const undo = store.deleteGarments(garments.map((g) => g.id));
  const what = garments.length === 1 ? garments[0]!.name : `${garments.length} pieces`;
  toast(`Removed ${what}`, { action: { label: "Undo", run: () => void undo() }, closed: undo.hold() });
}

function Suit({ garment: g, all, onOpen }: { garment: Garment; all: readonly Garment[]; onOpen(id: string): void }) {
  const [pick, setPick] = useState("");
  const linked = partners(g, all);
  const candidates = suitCandidates(g, all);
  const other = isSuitJacket(g) ? "trousers" : "jacket";
  const chosen = candidates.find((c) => c.id === pick) ?? candidates[0];
  if (!linked.length && (!canBeSuit(g) || (!candidates.length && !isSuitJacket(g)))) return null;

  const link = () => {
    if (!chosen) return;
    const setId = ulid();
    void store.updateGarments([g.id, chosen.id], { setId });
  };
  const unlink = () => void store.updateGarments([g, ...linked].map((x) => x.id), { setId: null });

  return (
    <section className="wd-detail__suit" aria-labelledby="suit-title">
      <h3 id="suit-title">Suit</h3>
      {linked.length ? (
        <>
          <ul>
            {linked.map((p) => (
              <li key={p.id}>
                <button type="button" data-press="" className="wd-piece" onClick={() => onOpen(p.id)}>
                  <Thumb src={p.images?.thumb} alt="" />
                  <span>{p.name}</span>
                </button>
              </li>
            ))}
          </ul>
          <Button variant="quiet" onClick={unlink}>Unlink suit</Button>
        </>
      ) : candidates.length ? (
        <div className="wd-detail__link">
          <label className="visually-hidden" htmlFor="suit-pick">Matching {other}</label>
          <select id="suit-pick" value={chosen?.id} onChange={(e) => setPick(e.target.value)}>
            {candidates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <Button onClick={link}>Link {other}</Button>
        </div>
      ) : (
        <p className="secondary">Add the matching trousers, then link them here. A suit jacket is only worn with them.</p>
      )}
    </section>
  );
}

/** For an item whose photo never reached the server, such as a retake that was removed half way. */
function PhotoAgain({ garment }: { garment: Garment }) {
  const picker = useRef<HTMLInputElement>(null);
  const picked = async (file?: File) => {
    if (!file) return;
    try {
      await store.replacePhotos(garment.id, { front: file });
      toast("The photo is uploading.");
    } catch {
      toast("The photo could not be saved.");
    }
  };
  return (
    <>
      <Button variant="quiet" onClick={() => picker.current?.click()}>Photo not arriving? Add it again</Button>
      <input ref={picker} type="file" accept="image/jpeg,image/png" hidden aria-label="New front photo"
        onChange={(e) => void picked(e.target.files?.[0])} />
    </>
  );
}

function Body({ garment: g, all, wear, onOpen, onClose }: {
  garment: Garment;
  all: readonly Garment[];
  wear?: Wear;
  onOpen(id: string): void;
  onClose(): void;
}) {
  const [editing, setEditing] = useState(false);
  const [side, setSide] = useState<Side>("front");
  const media = useStore((s) => s.media);
  const logged = useStore((s) => s.wear.length > 0);
  const uploading = useStore((s) => s.uploads.some((u) => u.id === g.id));
  const sending = useStore((s) => s.uploads.some((u) => u.id === g.id && (u.state === "waiting" || u.state === "uploading")));
  const [openedAt] = useState(() => Date.now());
  if (editing) return <EditForm garment={g} onDone={() => setEditing(false)} />;

  const back = g.images?.back;
  const picture = (side === "back" && back) || g.images?.front || g.images?.thumb;
  const ready = g.status === "ready";
  const processing = g.status === "queued" || g.status === "processing";
  const stuck = processing && !sending && openedAt - Date.parse(g.updatedAt) > STUCK_MS;
  const worn = wear
    ? `Worn ${wear.count === 1 ? "once" : `${wear.count} times`} in the last ${WEAR_DAYS} days, last ${ago(wear.last, localDay())}.`
    : logged ? `Not worn in the last ${WEAR_DAYS} days.` : "Not worn yet.";

  return (
    <div className="wd-detail">
      <div className="wd-detail__photo">
        <Thumb src={picture} alt={`${g.name}, ${side}`} retryKey={media} onError={() => void store.renewImages()} />
        {back && (
          <Segmented<Side> label="Photo" value={side} onChange={setSide} options={SIDES} />
        )}
      </div>
      <div className="wd-detail__info">
        <p className="wd-detail__facts">
          <span className="wd-dot" style={{ background: g.hex }} aria-hidden="true" />
          {capital(colourName(g.hex, g.sub))}, {g.sub}{["belt", "watch", "shoes", "socks", "accessory"].includes(g.slot) ? "" : `, ${g.fit} fit`}
        </p>
        <p className="secondary count">{worn}</p>

        {processing && !stuck && <p className="secondary">Still processing. It is ready in a moment.</p>}
        {stuck && (
          <div className="wd-detail__notice">
            <p>This is taking too long. A photo may not have arrived.</p>
            <Button icon="retry" onClick={() => void store.retryGarment(g.id)}>Try again</Button>
          </div>
        )}
        {(stuck || g.status === "failed" || (g.status === "queued" && !uploading)) && <PhotoAgain garment={g} />}
        {g.status === "review" && (
          <div className="wd-detail__notice">
            <p>{g.problem ?? "This one needs a quick check before it can be worn."}</p>
            <Button onClick={() => navigate("/add", { garment: g.id })}>Check it</Button>
          </div>
        )}
        {g.status === "failed" && (
          <div className="wd-detail__notice">
            <p>{g.problem ?? "The photo could not be processed."}</p>
            <Button icon="retry" onClick={() => void store.retryGarment(g.id)}>Try again</Button>
          </div>
        )}

        <Button variant="primary" data-autofocus disabled={!ready || g.unavailable}
          onClick={() => navigate("/", { mustInclude: [g.id] })}>
          Wear with this
        </Button>
        <Switch label="In the wash" hint="Left out of outfits until you switch this off"
          checked={g.unavailable} onChange={(unavailable) => void store.updateGarment(g.id, { unavailable })} />
        <div className="wd-detail__row">
          <Button aria-pressed={g.favourite} onClick={() => void store.updateGarment(g.id, { favourite: !g.favourite })}>
            <Icon name="heart" size={20} filled={g.favourite} />
            Favourite
          </Button>
          <Button icon="edit" onClick={() => setEditing(true)}>Edit</Button>
        </div>

        <Suit garment={g} all={all} onOpen={onOpen} />

        <Button variant="danger" icon="trash" className="wd-detail__delete" onClick={() => { onClose(); removeWithUndo([g]); }}>
          Delete
        </Button>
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
  return (
    <Sheet open={open && !!g} onClose={onClose} title={g?.name ?? "Item"}>
      {g && <Body key={g.id} garment={g} all={all} wear={wear.get(g.id)} onOpen={onOpen} onClose={onClose} />}
    </Sheet>
  );
}
