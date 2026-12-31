// The day after wearing something, one quiet question: what goes in the wash?
import { useState } from "react";
import { store, useStore } from "../../data/store";
import { prefs } from "../../data/util";
import type { Slot } from "../../shared/types";
import { Button, IconButton, Sheet, Switch, toast } from "../../ui";

/** Shoes, belts and watches do not go in the wash. */
const WASHED: Slot[] = ["coat", "outer", "mid", "base", "bottom", "socks", "accessory"];
/** Worn next to the skin: ticked to begin with. */
const NEXT_TO_SKIN: Slot[] = ["base", "socks"];

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400_000);

export function Laundry({ day }: { day: string }) {
  const wear = useStore((s) => s.wear);
  const garments = useStore((s) => s.garments);
  const [answered, setAnswered] = useState(() => prefs.get("laundry"));
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const last = wear.filter((e) => e.day < day).at(-1);
  if (!last || last.day === answered || daysBetween(last.day, day) > 3) return null;
  const pieces = garments.filter((g) => last.pieceIds.includes(g.id) && !g.unavailable && WASHED.includes(g.slot));
  if (!pieces.length) return null;

  const ticked = (id: string, slot: Slot) => chosen[id] ?? NEXT_TO_SKIN.includes(slot);
  const done = () => {
    prefs.set("laundry", last.day);
    setAnswered(last.day);
  };
  const wash = () => {
    const ids = pieces.filter((g) => ticked(g.id, g.slot)).map((g) => g.id);
    void store.updateGarments(ids, { unavailable: true });
    done();
    if (!ids.length) return;
    toast(ids.length === 1 ? "1 piece is in the wash." : `${ids.length} pieces are in the wash.`, {
      action: { label: "Undo", run: () => void store.updateGarments(ids, { unavailable: false }) },
    });
  };
  const when = daysBetween(last.day, day) === 1 ? "yesterday" : "last time";

  return (
    <div className="laundry">
      <p>Anything from {when} to wash?</p>
      <Button variant="quiet" aria-haspopup="dialog" onClick={() => setOpen(true)}>Choose</Button>
      <IconButton icon="close" label="Nothing to wash" onClick={done} />
      <Sheet open={open} onClose={() => setOpen(false)} title="Into the wash">
        <div className="today-sheet">
          <p className="secondary">Pieces in the wash are left out until you bring them back.</p>
          <div>
            {pieces.map((g) => (
              <Switch key={g.id} label={g.name} checked={ticked(g.id, g.slot)} onChange={(on) => setChosen((c) => ({ ...c, [g.id]: on }))} />
            ))}
          </div>
          <Button variant="primary" onClick={wash}>Put in the wash</Button>
        </div>
      </Sheet>
    </div>
  );
}
