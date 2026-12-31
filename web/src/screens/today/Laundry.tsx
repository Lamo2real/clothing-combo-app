// The day after wearing something, one quiet question: what goes in the wash?
import { useState } from "react";
import { store, useStore } from "../../data/store";
import { prefs } from "../../data/util";
import type { Garment, Slot } from "../../shared/types";
import { Button, Sheet, Switch, toast } from "../../ui";
import { attempt } from "./words";

/** Shoes, belts and watches do not go in the wash. */
const WASHED: Slot[] = ["coat", "outer", "mid", "base", "bottom", "socks", "accessory"];
/** Worn next to the skin: ticked to begin with. */
const NEXT_TO_SKIN: Slot[] = ["base", "socks"];

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400_000);

export interface Question {
  text: string;
  pieces: Garment[];
  /** Answered: it is not asked again. */
  done(): void;
}

/** Null when there is nothing to ask. */
export function useLaundry(day: string): Question | null {
  const wear = useStore((s) => s.wear);
  const garments = useStore((s) => s.garments);
  const [answered, setAnswered] = useState(() => prefs.get("laundry"));
  const last = wear.filter((e) => e.day < day).at(-1);
  if (!last || last.day === answered || daysBetween(last.day, day) > 3) return null;
  const pieces = garments.filter((g) => last.pieceIds.includes(g.id) && !g.unavailable && WASHED.includes(g.slot));
  if (!pieces.length) return null;
  return {
    text: `Anything from ${daysBetween(last.day, day) === 1 ? "yesterday" : "last time"} to wash?`,
    pieces,
    done() {
      prefs.set("laundry", last.day);
      setAnswered(last.day);
    },
  };
}

export function LaundrySheet({ question, open, onClose }: { question: Question | null; open: boolean; onClose(): void }) {
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  if (!question) return null;
  const ticked = (id: string, slot: Slot) => chosen[id] ?? NEXT_TO_SKIN.includes(slot);
  const wash = () => {
    const ids = question.pieces.filter((g) => ticked(g.id, g.slot)).map((g) => g.id);
    const saved = store.updateGarments(ids, { unavailable: true });
    onClose();
    question.done();
    if (ids.length) {
      toast(ids.length === 1 ? "1 piece is in the wash" : `${ids.length} pieces are in the wash`, {
        action: { label: "Undo", run: () => void store.updateGarments(ids, { unavailable: false }) },
      });
    }
    return attempt(saved, "The wash could not be noted on this device");
  };
  return (
    <Sheet open={open} onClose={onClose} title="Into the wash">
      <div className="today-sheet">
        <p className="secondary">Pieces in the wash are left out until you bring them back.</p>
        <div>
          {question.pieces.map((g) => (
            <Switch key={g.id} label={g.name} checked={ticked(g.id, g.slot)} onChange={(on) => setChosen((c) => ({ ...c, [g.id]: on }))} />
          ))}
        </div>
        <Button variant="primary" onClick={wash}>Put in the wash</Button>
        <Button onClick={() => { onClose(); question.done(); }}>Nothing to wash</Button>
      </div>
    </Sheet>
  );
}
