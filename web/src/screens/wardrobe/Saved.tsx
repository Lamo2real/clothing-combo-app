// The outfits kept with the bookmark on Today: square collages, each opening its pieces and what to do with it.
import { useState } from "react";
import { navigate } from "../../app/nav";
import { store, useStore } from "../../data/store";
import { localDay, prefs } from "../../data/util";
import type { Garment, Outfit } from "../../shared/types";
import { Button } from "../../ui/Button";
import { Empty } from "../../ui/Empty";
import { haptic } from "../../ui/feedback";
import { Icon } from "../../ui/icons";
import { Row, Rows } from "../../ui/Row";
import { Sheet } from "../../ui/Sheet";
import { Thumb } from "../../ui/Thumb";
import { toast } from "../../ui/toast";
import { factOf, ORDER, outfitName } from "../today/words";

function wear(outfit: Outfit): Promise<boolean> {
  // Today names what is worn by this sentence.
  prefs.set("worn", `${outfit.key}\n${outfit.reason}`);
  const saving = store.wearToday(outfit.pieceIds, localDay());
  navigate("/");
  return saving;
}

function remove(outfit: Outfit): void {
  void store.mark(outfit.key, { saved: false });
  haptic("success");
  toast("Removed from saved", { action: { label: "Undo", run: () => void store.mark(outfit.key, { saved: true, outfit }) } });
}

function read(outfit: Outfit, byId: Map<string, Garment>) {
  const pieces = outfit.pieceIds
    .flatMap((id) => byId.get(id) ?? [])
    .sort((a, b) => ORDER.indexOf(a.slot) - ORDER.indexOf(b.slot));
  const gone = pieces.length < outfit.pieceIds.length;
  const away = pieces.some((g) => g.unavailable);
  const name = pieces.length ? outfitName(pieces) : "Saved outfit";
  // The sentence may be empty: an outfit saved from one worn on another phone has none.
  const why = factOf(outfit.reason);
  const note = gone ? "A piece was deleted" : away ? "A piece is in the wash" : "";
  return { pieces, name, why, note };
}

export function Saved({ outfits, onOpen }: { outfits: readonly Outfit[]; onOpen(id: string): void }) {
  const garments = useStore((s) => s.garments);
  const media = useStore((s) => s.media);
  const [open, setOpen] = useState<{ key: string; open: boolean }>({ key: "", open: false });
  const byId = new Map(garments.map((g) => [g.id, g]));
  const chosen = outfits.find((o) => o.key === open.key);
  const detail = chosen && read(chosen, byId);
  const close = () => setOpen((old) => ({ ...old, open: false }));
  const picture = (g: Garment, alt: string) => (
    <Thumb src={g.images?.thumb} alt={alt} retryKey={media} onError={() => void store.renewImages()} />
  );

  return (
    <>
      {outfits.length ? (
        <ul className="wd-saved" aria-label="Saved outfits">
          {outfits.map((outfit) => {
            const { pieces, name, note } = read(outfit, byId);
            const tiles = pieces.slice(0, 4);
            return (
              <li key={outfit.key}>
                <button type="button" data-press="" className="wd-collage" data-count={tiles.length}
                  aria-label={name} aria-haspopup="dialog" onClick={() => setOpen({ key: outfit.key, open: true })}>
                  {tiles.map((g) => <span key={g.id}>{picture(g, "")}</span>)}
                </button>
                <h2 className="wd-saved__name">{name}</h2>
                <p className="meta">{note || `${pieces.length} ${pieces.length === 1 ? "piece" : "pieces"}`}</p>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty title="No saved outfits">
          <Button onClick={() => navigate("/")}>Go to Today</Button>
        </Empty>
      )}
      <Sheet open={open.open && !!chosen} onClose={close} title={detail?.name ?? "Outfit"}>
        {chosen && detail && (
          <div className="wd-sheet">
            <ul className="wd-saved__pieces" aria-label={`Pieces of ${detail.name}`}>
              {detail.pieces.map((g) => (
                <li key={g.id}>
                  <button type="button" data-press="" className="row" onClick={() => { close(); onOpen(g.id); }}>
                    <span className="wd-mini">{picture(g, "")}</span>
                    <span className="row__text">
                      {g.name}
                      {g.unavailable && <span className="row__hint">In the wash</span>}
                    </span>
                    <span className="row__end"><Icon name="next" size={20} /></span>
                  </button>
                </li>
              ))}
            </ul>
            {(detail.why || detail.note) && <p className="secondary">{detail.note || detail.why}</p>}
            <Button variant="primary" data-autofocus aria-label={`Wear today: ${detail.name}`}
              disabled={detail.note !== ""} onClick={() => wear(chosen)}>
              Wear today
            </Button>
            <Rows>
              <Row icon="bookmark" label="Remove from saved" chevron={false}
                aria-label={`Remove ${detail.name} from saved outfits`} onClick={() => { close(); remove(chosen); }} />
            </Rows>
          </div>
        )}
      </Sheet>
    </>
  );
}
