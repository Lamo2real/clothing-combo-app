// One piece from the outfit, opened from its chip.
import { navigate } from "../../app/nav";
import { store, useStore } from "../../data/store";
import { nearestPalette } from "../../engine/color";
import type { Garment } from "../../shared/types";
import { Button, Sheet, Thumb, toast } from "../../ui";
import { SLOT_NAMES } from "./words";

export function PieceSheet({ piece, open, onClose }: { piece: Garment | null; open: boolean; onClose(): void }) {
  const media = useStore((s) => s.media);
  if (!piece) return null;
  const wash = () => {
    onClose();
    void store.updateGarment(piece.id, { unavailable: true });
    toast(`${piece.name} is in the wash.`, {
      action: { label: "Undo", run: () => void store.updateGarment(piece.id, { unavailable: false }) },
    });
  };
  return (
    <Sheet open={open} onClose={onClose} title={piece.name}>
      <div className="today-piece">
        <Thumb src={piece.images?.front ?? piece.images?.thumb} alt={`Photo of ${piece.name}`} retryKey={media} onError={() => void store.renewImages()} />
        <p className="secondary">{SLOT_NAMES[piece.slot]}, {nearestPalette(piece.hex, piece.sub).entry.name}</p>
        <Button
          variant="primary"
          onClick={() => {
            onClose();
            navigate("/", { mustInclude: [piece.id] });
          }}
        >
          Wear with this
        </Button>
        {piece.unavailable ? (
          <p className="caption">In the wash.</p>
        ) : (
          <Button onClick={wash}>Put in the wash</Button>
        )}
        <Button variant="quiet" onClick={() => navigate("/wardrobe", { garment: piece.id })}>Open in wardrobe</Button>
      </div>
    </Sheet>
  );
}
