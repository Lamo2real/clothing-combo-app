// The outfits kept with the bookmark on Today.
import { navigate } from "../../app/nav";
import { store, useStore } from "../../data/store";
import { localDay, prefs } from "../../data/util";
import type { Outfit } from "../../shared/types";
import { Button } from "../../ui/Button";
import { Thumb } from "../../ui/Thumb";
import { toast } from "../../ui/toast";
import { nameAndWhy, ORDER } from "../today/words";

function wear(outfit: Outfit): void {
  // Today names what is worn by this sentence.
  prefs.set("worn", `${outfit.key}\n${outfit.reason}`);
  void store.wearToday(outfit.pieceIds, localDay());
  navigate("/");
}

function remove(outfit: Outfit): void {
  void store.mark(outfit.key, { saved: false });
  toast("Removed from saved outfits.", { action: { label: "Undo", run: () => void store.mark(outfit.key, { saved: true, outfit }) } });
}

export function Saved({ outfits }: { outfits: readonly Outfit[] }) {
  const garments = useStore((s) => s.garments);
  const media = useStore((s) => s.media);
  if (!outfits.length) {
    return (
      <div className="wd-empty">
        <p>No saved outfits yet. Tap the bookmark on Today to keep one.</p>
        <Button onClick={() => navigate("/")}>Go to Today</Button>
      </div>
    );
  }
  const byId = new Map(garments.map((g) => [g.id, g]));
  return (
    <ul className="wd-saved" aria-label="Saved outfits">
      {outfits.map((outfit) => {
        const pieces = outfit.pieceIds
          .flatMap((id) => byId.get(id) ?? [])
          .sort((a, b) => ORDER.indexOf(a.slot) - ORDER.indexOf(b.slot));
        const gone = pieces.length < outfit.pieceIds.length;
        const away = pieces.some((g) => g.unavailable);
        // The sentence may be empty: an outfit saved from one worn on another phone has none.
        const { name, why } = outfit.reason ? nameAndWhy(outfit.reason) : { name: "Saved outfit", why: "" };
        return (
          <li key={outfit.key} className="wd-saved__outfit">
            <h2>{name}</h2>
            {why && <p className="secondary">{why}</p>}
            <ul className="wd-saved__pieces" aria-label={`Pieces of ${name}`}>
              {pieces.map((g) => (
                <li key={g.id}>
                  <Thumb src={g.images?.thumb} alt={g.name} retryKey={media} onError={() => void store.renewImages()} />
                </li>
              ))}
            </ul>
            {gone && <p className="caption">A piece of this outfit has been deleted.</p>}
            {!gone && away && <p className="caption">A piece of this outfit is in the wash.</p>}
            <div className="wd-saved__actions">
              <Button aria-label={`Wear today: ${name}`} disabled={gone || away} onClick={() => wear(outfit)}>Wear today</Button>
              <Button variant="quiet" aria-label={`Remove ${name} from saved outfits`} onClick={() => remove(outfit)}>Remove</Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
