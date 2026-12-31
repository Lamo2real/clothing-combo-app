// The outfit laid flat, from the garments' own photos. It paints at once, and stays where there is no 3D.
import { store, useStore } from "../../data/store";
import type { Garment, Slot } from "../../shared/types";

export type View = "front" | "back";

const TORSO: Slot[] = ["base", "mid", "outer", "coat"];

export function Flat({ pieces, view }: { pieces: Garment[]; view: View }) {
  const media = useStore((s) => s.media);
  const picture = (g: Garment) => {
    const src = (view === "back" && g.images?.back) || g.images?.front || g.images?.thumb;
    return (
      <span key={g.id} className={`flat__piece flat__piece--${g.slot}`}>
        {src ? (
          <img key={media} src={src} alt="" decoding="async" onError={() => void store.renewImages()} />
        ) : (
          <span className="flat__plain" style={{ background: g.hex }} />
        )}
      </span>
    );
  };
  const of = (...slots: Slot[]) =>
    slots.flatMap((slot) => pieces.filter((g) => g.slot === slot)).map(picture);
  const noBack = view === "back" && pieces.some((g) => !g.images?.back);
  return (
    <div className="flat" role="img" aria-label={`${view === "back" ? "Back" : "Front"} view: ${pieces.map((g) => g.name).join(", ")}`}>
      <div className="flat__torso">{of(...TORSO)}</div>
      <div className="flat__legs">
        <div className="flat__side">{of("accessory", "watch")}</div>
        {of("bottom")}
        <div className="flat__side">{of("belt", "socks")}</div>
      </div>
      <div className="flat__feet">{of("shoes")}</div>
      {noBack && <p className="flat__note">Pieces without a back photo show the front.</p>}
    </div>
  );
}

/** An empty tailor's form, for when there is no outfit to show. */
export function Form() {
  return (
    <svg className="today-form" viewBox="0 0 120 240" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.2"
      strokeLinecap="round" strokeLinejoin="round">
      <path d="M52 22h16M55 22v14c-2 6-18 6-26 16-6 10-1 30 4 44 3 10 3 20-1 34h52c-4-14-4-24-1-34 5-14 10-34 4-44-8-10-24-10-26-16V22" />
      <path d="M60 130v82M36 226l24-14 24 14M60 212v16" />
    </svg>
  );
}
