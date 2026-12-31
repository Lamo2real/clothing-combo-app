// Only what leads to doing something: clothes left on the shelf, and holes worth filling.
import { navigate } from "../../app/nav";
import { useStore } from "../../data/store";
import type { Garment } from "../../shared/types";
import { Row } from "../../ui/Row";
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
    <div className="wd-sheet">
      <section className="rows" aria-label="Not worn lately">
        <h3 className="rows__title">Not worn lately</h3>
        {!wear.size ? (
          <p className="secondary">Tap Wear today to see what stays unworn</p>
        ) : !unworn.length ? (
          <p className="secondary">All worn in the last {WEAR_DAYS} days</p>
        ) : (
          <>
            <p className="secondary">
              {unworn.length === 1 ? "1 piece" : `${unworn.length.toLocaleString("en-GB")} pieces`} not worn in {WEAR_DAYS} days
            </p>
            <ul className="wd-strip">
              {unworn.slice(0, SHOWN).map((g) => (
                <li key={g.id}>
                  <button type="button" data-press="" aria-label={g.name} title={g.name} onClick={() => onOpen(g.id)}>
                    <Thumb src={g.images?.thumb} alt="" />
                  </button>
                </li>
              ))}
            </ul>
            <Row label="Show them all" onClick={onShowUnworn} />
          </>
        )}
      </section>
      <section className="rows" aria-label="Gaps worth filling">
        <h3 className="rows__title">Gaps worth filling</h3>
        {!holes.length && <p className="secondary">No clear gaps</p>}
        {holes.map((gap) => (
          <Row key={gap.id} label={gap.text} value={gap.garment ? "Open" : "Add"}
            onClick={() => (gap.garment ? onOpen(gap.garment) : navigate("/add"))} />
        ))}
      </section>
    </div>
  );
}
