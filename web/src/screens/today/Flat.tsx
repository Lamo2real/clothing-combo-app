// The outfit laid flat, from the garments' own photos. It paints at once, and stays where there is no 3D.
import { store, useStore } from "../../data/store";
import type { Garment, Slot } from "../../shared/types";

export type View = "front" | "back";

/** Head to foot, then what is carried. */
const ORDERED: Slot[] = ["coat", "outer", "mid", "base", "bottom", "shoes", "belt", "socks", "watch", "accessory"];

/** Equal tiles in a grid, two or three across. */
export function Flat({ pieces, view }: { pieces: Garment[]; view: View }) {
  const media = useStore((s) => s.media);
  const noBack = view === "back" && pieces.some((g) => !g.images?.back);
  const across = pieces.length > 4 ? 3 : 2;
  return (
    <div className="flat" role="img" aria-label={`${view === "back" ? "Back" : "Front"} view: ${pieces.map((g) => g.name).join(", ")}`}
      style={{ gridTemplateColumns: `repeat(${across}, minmax(0, 1fr))` }}>
      {ORDERED.flatMap((slot) => pieces.filter((g) => g.slot === slot)).map((g) => {
        const src = (view === "back" && g.images?.back) || g.images?.front || g.images?.thumb;
        return (
          <span key={g.id} className="flat__piece">
            {src ? (
              <img key={media} src={src} alt="" decoding="async" onError={() => void store.renewImages()} />
            ) : (
              <span className="flat__plain" style={{ background: g.hex }} />
            )}
          </span>
        );
      })}
      {noBack && <p className="flat__note">Pieces without a back photo show the front</p>}
    </div>
  );
}
