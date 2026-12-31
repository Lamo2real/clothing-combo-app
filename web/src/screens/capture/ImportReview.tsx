// The grid for a bulk import: see the pairs, fix the wrong ones, then add them all.
import { useEffect, useRef, useState } from "react";
import { Button } from "../../ui/Button";
import { Progress } from "../../ui/Progress";
import { Segmented } from "../../ui/Segmented";
import { Thumb } from "../../ui/Thumb";
import { toast } from "../../ui/toast";
import type { Me } from "../../shared/api";
import { fitting, type Room } from "./limits";
import { canMerge, frontOnly, merge, remove, split, swap, type Item } from "./pairing";
import { drafts, useDrafts } from "./session";

export const plural = (count: number, word: string) => `${count.toLocaleString("en-GB")} ${word}${count === 1 ? "" : "s"}`;

export function ImportReview({ me, left }: { me: Me; left: Room }) {
  const items = useDrafts((s) => s.items);
  const shots = useDrafts((s) => s.shots);
  const single = useDrafts((s) => s.single);
  const reading = useDrafts((s) => s.reading);
  const adding = useDrafts((s) => s.adding);
  const [sure, setSure] = useState(false);
  const grid = useRef<HTMLOListElement>(null);
  /** Where focus goes once the grid has changed under it. */
  const focusAt = useRef<number | null>(null);
  useEffect(() => {
    if (focusAt.current === null) return;
    const cards = grid.current?.children;
    cards?.[Math.min(focusAt.current, cards.length - 1)]?.querySelector<HTMLButtonElement>("button")?.focus();
    focusAt.current = null;
  }, [items]);

  if (reading) {
    return (
      <section className="cap-section" aria-label="Reading photos">
        <p className="count" role="status">Reading photo {Math.min(reading.done + 1, reading.total)} of {reading.total}</p>
        <Progress value={reading.done / Math.max(1, reading.total)} label="Reading photos" />
      </section>
    );
  }
  if (!items.length) return null;

  const change = (at: number, next: Item[]) => {
    focusAt.current = at;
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
  return (
    <section className="cap-section" aria-labelledby="review-title">
      <header className="cap-section__head">
        <h2 id="review-title" className="title">Check the pairs</h2>
        <p className="secondary count">
          {plural(count, "item")} from {plural(items.reduce((sum, i) => sum + (i.back ? 2 : 1), 0), "photo")}
        </p>
      </header>
      <Segmented
        label="How the photos were taken"
        options={[{ value: "pairs", label: "Front and back" }, { value: "single", label: "One photo each" }] as const}
        value={single ? "single" : "pairs"}
        onChange={(v) => drafts.setSingle(v === "single")}
      />
      <ol ref={grid} className="review">
        {items.map((item, i) => (
          <li key={item.front} className="review__card" aria-label={`Item ${i + 1}`}>
            <div className="review__photos">
              <figure>
                <Thumb src={shots[item.front]?.thumb} alt={`Item ${i + 1}, front`} />
                <figcaption className="caption">Front</figcaption>
              </figure>
              {item.back && (
                <figure>
                  <Thumb src={shots[item.back]?.thumb} alt={`Item ${i + 1}, back`} />
                  <figcaption className="caption">Back</figcaption>
                </figure>
              )}
            </div>
            <div className="review__actions">
              {item.back ? (
                <>
                  <Button variant="quiet" onClick={() => change(i, swap(items, i))}>Swap</Button>
                  <Button variant="quiet" onClick={() => change(i, split(items, i))}>Split</Button>
                  <Button variant="quiet" onClick={() => change(i, frontOnly(items, i))}>Front only</Button>
                </>
              ) : (
                canMerge(items, i) && <Button variant="quiet" onClick={() => change(i, merge(items, i))}>Merge with next</Button>
              )}
              <Button variant="quiet" className="review__remove" onClick={() => removeItem(i)}>Remove</Button>
            </div>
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
          <Button variant="primary" busy={adding} disabled={!allowed.count} onClick={() => void drafts.add(allowed.count)}>
            Add {plural(allowed.count, "item")}
          </Button>
        </div>
      </div>
    </section>
  );
}
