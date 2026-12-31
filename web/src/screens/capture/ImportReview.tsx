// The grid for a bulk import: see the pairs, tap one that is wrong to fix it, then add them all.
import { useEffect, useRef, useState } from "react";
import { Button } from "../../ui/Button";
import { Progress } from "../../ui/Progress";
import { Row } from "../../ui/Row";
import { Segmented } from "../../ui/Segmented";
import { Sheet } from "../../ui/Sheet";
import { Thumb } from "../../ui/Thumb";
import { toast, toastError } from "../../ui/toast";
import type { Me } from "../../shared/api";
import { fitting, type Room } from "./limits";
import { canMerge, frontOnly, merge, remove, split, swap, type Item } from "./pairing";
import { drafts, useDrafts } from "./session";

export const plural = (count: number, word: string) => `${count.toLocaleString("en-GB")} ${word}${count === 1 ? "" : "s"}`;

/** While reading, the newest photos are drawn; the rest are counted. */
const READING_TILES = 12;

function Reading({ done, total, ids }: { done: number; total: number; ids: string[] }) {
  const shots = useDrafts((s) => s.shots);
  const shown = ids.slice(-READING_TILES);
  const waiting = Math.min(READING_TILES - shown.length, total - done);
  return (
    <section className="cap-section" aria-label="Reading photos">
      <p className="meta count" role="status">Reading photo {Math.min(done + 1, total)} of {total}</p>
      <Progress value={done / Math.max(1, total)} label="Reading photos" />
      <div className="tiles" aria-hidden="true">
        {shown.map((id) => <Thumb key={id} src={shots[id]?.thumb} alt="" />)}
        {Array.from({ length: Math.max(0, waiting) }, (_, i) => <span key={i} className="tiles__waiting" />)}
      </div>
    </section>
  );
}

export function ImportReview({ me, left }: { me: Me; left: Room }) {
  const items = useDrafts((s) => s.items);
  const shots = useDrafts((s) => s.shots);
  const single = useDrafts((s) => s.single);
  const reading = useDrafts((s) => s.reading);
  const adding = useDrafts((s) => s.adding);
  const [sure, setSure] = useState(false);
  /** The item whose sheet is up, by place. */
  const [picked, setPicked] = useState<number>();
  const [open, setOpen] = useState(false);
  const grid = useRef<HTMLOListElement>(null);
  /** Where focus goes once the grid has changed under it. */
  const focusAt = useRef<number | null>(null);
  useEffect(() => {
    if (focusAt.current === null) return;
    const cards = grid.current?.children;
    cards?.[Math.min(focusAt.current, cards.length - 1)]?.querySelector<HTMLButtonElement>("button")?.focus();
    focusAt.current = null;
  }, [items]);

  if (reading) return <Reading {...reading} />;
  if (!items.length) return null;

  // The sheet goes at once, so focus can move to the changed grid.
  const change = (at: number, next: Item[]) => {
    focusAt.current = at;
    setPicked(undefined);
    drafts.setItems(next);
  };
  const removeItem = (at: number) => {
    const item = items[at]!;
    change(at, remove(items, at));
    toast("Left out of this import", {
      action: {
        label: "Undo",
        run: () => {
          const now = [...drafts.getState().items];
          now.splice(at, 0, item);
          drafts.setItems(now);
        },
      },
    });
  };

  const count = items.length;
  const allowed = fitting(me, left, items.map((i) => (i.back ? 2 : 1)));
  const add = async () => {
    const added = await drafts.add(allowed.count);
    const why = drafts.getState().notice;
    if (!why) return added > 0;
    toastError(why);
    return false;
  };
  const chosen = picked === undefined ? undefined : items[picked];
  return (
    <section className="cap-section" aria-labelledby="review-title">
      <header className="cap-section__head">
        <h2 id="review-title" className="name">{single ? "Check the photos" : "Check the pairs"}</h2>
        <p className="meta count">
          {plural(count, "item")} from {plural(items.reduce((sum, i) => sum + (i.back ? 2 : 1), 0), "photo")}
        </p>
      </header>
      <Segmented
        label="How the photos were taken"
        options={[{ value: "pairs", label: "Front and back" }, { value: "single", label: "One photo each" }] as const}
        value={single ? "single" : "pairs"}
        onChange={(v) => drafts.setSingle(v === "single")}
      />
      <ol ref={grid} className={single ? "review review--single" : "review"}>
        {items.map((item, i) => (
          <li key={item.front}>
            <button
              type="button"
              className="review__item"
              data-press=""
              aria-label={`Item ${i + 1}: ${item.back ? "front and back" : single ? "one photo" : "front only"}`}
              aria-haspopup="dialog"
              onClick={() => {
                setPicked(i);
                setOpen(true);
              }}
            >
              <Thumb src={shots[item.front]?.thumb} alt="" />
              {item.back ? <Thumb src={shots[item.back]?.thumb} alt="" /> : !single && <span className="review__none">No back</span>}
            </button>
          </li>
        ))}
      </ol>
      <div className="cap-sticky">
        {allowed.message && <p className="cap-note" role="alert">{allowed.message}</p>}
        <div className="cap-row">
          <Button
            variant="quiet"
            onClick={() => {
              if (!sure) return setSure(true);
              setSure(false);
              drafts.discard();
            }}
            onBlur={() => setSure(false)}
          >
            {sure ? "Discard them all?" : "Discard"}
          </Button>
          <Button variant="primary" busy={adding} disabled={!allowed.count} onClick={add}>
            Add {plural(allowed.count, "item")}
          </Button>
        </div>
      </div>

      {chosen && picked !== undefined && (
        <Sheet open={open} onClose={() => setOpen(false)} title={`Item ${picked + 1}`}>
          <div className="pair">
            <figure>
              <Thumb src={shots[chosen.front]?.thumb} alt={`Item ${picked + 1}, front`} />
              <figcaption className="meta">Front</figcaption>
            </figure>
            {chosen.back && (
              <figure>
                <Thumb src={shots[chosen.back]?.thumb} alt={`Item ${picked + 1}, back`} />
                <figcaption className="meta">Back</figcaption>
              </figure>
            )}
          </div>
          {chosen.back ? (
            <>
              <Row icon="turn" label="Swap front and back" chevron={false} onClick={() => change(picked, swap(items, picked))} />
              <Row icon="select" label="Split into two items" chevron={false} onClick={() => change(picked, split(items, picked))} />
              <Row icon="photos" label="Keep the front only" chevron={false} onClick={() => change(picked, frontOnly(items, picked))} />
            </>
          ) : (
            canMerge(items, picked) && <Row icon="plus" label="Merge with next" chevron={false} onClick={() => change(picked, merge(items, picked))} />
          )}
          <Row icon="trash" label="Remove" danger onClick={() => removeItem(picked)} />
        </Sheet>
      )}
    </section>
  );
}
