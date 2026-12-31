// One piece from the outfit, opened from its picture.
import { navigate } from "../../app/nav";
import { store, useStore } from "../../data/store";
import type { Garment } from "../../shared/types";
import { Row, Rows, Sheet, Thumb, toast } from "../../ui";
import { attempt, metaOf } from "./words";

export function PieceSheet({ piece, open, onClose, onWearWith }: { piece: Garment | null; open: boolean; onClose(): void; onWearWith(): void }) {
  const media = useStore((s) => s.media);
  if (!piece) return null;
  const wash = () => {
    onClose();
    const saved = store.updateGarment(piece.id, { unavailable: true });
    toast(`${piece.name} is in the wash`, {
      action: { label: "Undo", run: () => void store.updateGarment(piece.id, { unavailable: false }) },
    });
    return attempt(saved, "The wash could not be noted on this device");
  };
  return (
    <Sheet open={open} onClose={onClose} title={piece.name}>
      <div className="today-piece">
        <Thumb src={piece.images?.front ?? piece.images?.thumb} alt={`Photo of ${piece.name}`} retryKey={media} onError={() => void store.renewImages()} />
        <p className="meta">{metaOf(piece)}</p>
        <Rows>
          <Row
            icon="today"
            label="Wear with this"
            chevron={false}
            onClick={() => {
              onClose();
              onWearWith();
              navigate("/", { mustInclude: [piece.id] });
            }}
          />
          {piece.unavailable ? <Row icon="wash" label="In the wash" /> : <Row icon="wash" label="Put in the wash" chevron={false} onClick={wash} />}
          <Row icon="wardrobe" label="Open in wardrobe" onClick={() => navigate("/wardrobe", { garment: piece.id })} />
        </Rows>
      </div>
    </Sheet>
  );
}
