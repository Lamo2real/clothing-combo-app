// Only what leads to doing something: clothes left on the shelf, and holes worth filling.
import { navigate } from "../../app/nav";
import { useStore } from "../../data/store";
import type { Garment } from "../../shared/types";
import { Button } from "../../ui/Button";
import { Sheet } from "../../ui/Sheet";
import { Thumb } from "../../ui/Thumb";
import { gaps, WEAR_DAYS, type Wear } from "./model";

const SHOWN = 8;

export function Insights({ open, wear, onClose, onOpen, onShowUnworn }: {
  open: boolean;
  wear: Map<string, Wear>;
  onClose(): void;
  onOpen(id: string): void;
  onShowUnworn(): void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Worth knowing">
      {open && <Content wear={wear} onOpen={onOpen} onShowUnworn={onShowUnworn} />}
    </Sheet>
  );
}

function Content({ wear, onOpen, onShowUnworn }: { wear: Map<string, Wear>; onOpen(id: string): void; onShowUnworn(): void }) {
  const garments = useStore((s) => s.garments);
  const holes = gaps(garments);
  const unworn: Garment[] = garments.filter((g) => g.status === "ready" && !wear.has(g.id));
  return (
    <div className="wd-insights">
      <section aria-labelledby="unworn-title">
        <h3 id="unworn-title">Not worn lately</h3>
        {!wear.size ? (
          <p className="secondary">Tap Wear today on the outfits you wear. This then shows what stays on the shelf.</p>
        ) : !unworn.length ? (
          <p className="secondary">You have worn everything in the last {WEAR_DAYS} days.</p>
        ) : (
          <>
            <p className="secondary count">
              {unworn.length === 1 ? "1 piece has" : `${unworn.length} pieces have`} not been worn in the last {WEAR_DAYS} days.
            </p>
            <ul className="wd-insights__strip">
              {unworn.slice(0, SHOWN).map((g) => (
                <li key={g.id}>
                  <button type="button" data-press="" aria-label={g.name} title={g.name} onClick={() => onOpen(g.id)}>
                    <Thumb src={g.images?.thumb} alt="" />
                  </button>
                </li>
              ))}
            </ul>
            <Button onClick={onShowUnworn}>Show them all</Button>
          </>
        )}
      </section>
      <section aria-labelledby="gaps-title">
        <h3 id="gaps-title">Gaps worth filling</h3>
        {!holes.length ? (
          <p className="secondary">No clear gaps. What you have works together.</p>
        ) : (
          <ul className="wd-insights__gaps">
            {holes.map((gap) => (
              <li key={gap.id}>
                <p>{gap.text}</p>
                {gap.garment
                  ? <Button variant="quiet" onClick={() => onOpen(gap.garment!)}>Open</Button>
                  : <Button variant="quiet" onClick={() => navigate("/add")}>Add</Button>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
