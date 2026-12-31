// A grid that only draws the rows near the screen, so 1,500 pieces scroll like 60. It is one tab stop: arrow keys move
// between pieces.
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { store } from "../../data/store";
import type { Garment } from "../../shared/types";
import { Icon } from "../../ui/icons";
import { Ring } from "../../ui/press";
import { Thumb } from "../../ui/Thumb";
import { needsAttention, stateWord } from "./model";

/** Edge to edge: a hairline between 3:4 pictures, no words under them. */
const GAP = 1;
const OVERSCAN = 3;

export function columnsFor(width: number): number {
  if (width < 600) return 3;
  return width < 800 ? 4 : Math.min(8, Math.max(5, Math.floor(width / 180)));
}

/** The rows to draw: those on screen plus a few either side. */
export function visibleRows(top: number, height: number, rowHeight: number, rows: number): [number, number] {
  const from = Math.max(0, Math.floor(-top / rowHeight) - OVERSCAN);
  const to = Math.min(rows, Math.ceil((height - top) / rowHeight) + OVERSCAN);
  return [Math.min(from, Math.max(0, rows - 1)), Math.max(to, 0)];
}

interface TileProps {
  garment: Garment;
  index: number;
  tabStop: boolean;
  /** Choosing several: undefined otherwise. */
  chosen?: boolean;
  media: number;
  onOpen(id: string): void;
  onFocus(index: number): void;
}

const Tile = memo(function Tile({ garment: g, index, tabStop, chosen, media, onOpen, onFocus }: TileProps) {
  const word = stateWord(g);
  return (
    <button
      type="button"
      className="wd-tile"
      data-press=""
      data-index={index}
      title={g.name}
      tabIndex={tabStop ? 0 : -1}
      aria-pressed={chosen}
      onClick={() => onOpen(g.id)}
      onFocus={() => onFocus(index)}
    >
      <span className={g.unavailable ? "wd-tile__picture wd-tile__picture--away" : "wd-tile__picture"}>
        <Thumb src={g.images?.thumb ?? g.images?.front} alt={g.images ? "" : "No picture yet"} retryKey={media} onError={() => void store.renewImages()} />
      </span>
      <span className="visually-hidden">{g.name}{word ? `, ${word}` : ""}{g.favourite ? ", favourite" : ""}</span>
      {/* Corner marks: the words above say the same to a screen reader. */}
      <span className="wd-tile__marks" aria-hidden="true">
        {(g.status === "queued" || g.status === "processing") && <span className="wd-tile__mark"><Ring /></span>}
        {needsAttention(g) && <span className={g.status === "failed" ? "wd-tile__mark wd-tile__mark--bad" : "wd-tile__mark"}><Icon name="alert" size={16} /></span>}
        {g.unavailable && <span className="wd-tile__mark"><Icon name="wash" size={16} /></span>}
        {g.favourite && <span className="wd-tile__mark"><Icon name="heart" size={16} filled /></span>}
      </span>
      {chosen !== undefined && <span className="wd-tile__check" aria-hidden="true">{chosen && <Icon name="check" size={16} />}</span>}
    </button>
  );
});

export function Grid({ garments, chosen, media, onOpen }: {
  garments: readonly Garment[];
  chosen?: ReadonlySet<string>;
  media: number;
  onOpen(id: string): void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [size, setSize] = useState({ width: 390, height: 800 });
  const [range, setRange] = useState<[number, number]>([0, 6]);
  const [active, setActive] = useState(0);
  const wanted = useRef<number | null>(null);

  const columns = columnsFor(size.width);
  const column = (size.width - GAP * (columns - 1)) / columns;
  const rowHeight = (column * 4) / 3 + GAP;
  const rows = Math.ceil(garments.length / columns);
  const current = Math.min(active, Math.max(0, garments.length - 1));

  const place = useCallback(() => {
    const el = list.current;
    if (!el) return;
    const [from, to] = visibleRows(el.getBoundingClientRect().top, window.innerHeight, rowHeight, rows);
    setRange((old) => (old[0] === from && old[1] === to ? old : [from, to]));
  }, [rowHeight, rows]);

  useLayoutEffect(() => {
    const el = list.current!;
    const measure = () => {
      const width = el.clientWidth;
      if (width) setSize((old) => (old.width === width && old.height === window.innerHeight ? old : { width, height: window.innerHeight }));
    };
    measure();
    const watch = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    watch?.observe(el);
    return () => watch?.disconnect();
  }, []);

  useLayoutEffect(place, [place, size]);
  useEffect(() => {
    addEventListener("scroll", place, { passive: true });
    addEventListener("resize", place);
    return () => {
      removeEventListener("scroll", place);
      removeEventListener("resize", place);
    };
  }, [place]);

  // A piece reached with the keyboard may not have been drawn yet.
  useLayoutEffect(() => {
    if (wanted.current === null) return;
    const tile = list.current!.querySelector<HTMLElement>(`[data-index="${wanted.current}"]`);
    if (!tile) return;
    wanted.current = null;
    tile.focus({ preventScroll: true });
    tile.scrollIntoView?.({ block: "nearest" });
  });

  const keys = (e: KeyboardEvent) => {
    const page = columns * Math.max(1, Math.floor(size.height / rowHeight));
    const by: Record<string, number> = {
      ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns, PageDown: page, PageUp: -page,
      Home: -garments.length, End: garments.length,
    };
    const step = by[e.key];
    if (!step || e.altKey || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    const to = Math.max(0, Math.min(garments.length - 1, current + step));
    wanted.current = to;
    setActive(to);
  };

  const drawn: number[] = [];
  for (let row = range[0]; row < Math.min(range[1], rows); row++) drawn.push(row);
  // The piece that has the focus stays, however far the page has scrolled.
  const focusRow = Math.floor(current / columns);
  if (rows && !drawn.includes(focusRow)) drawn.push(focusRow);
  drawn.sort((a, b) => a - b);

  return (
    <ul
      ref={list}
      className="wd-grid"
      aria-label="Your clothes. Use the arrow keys to move between them."
      style={{ height: rows ? rows * rowHeight - GAP : 0 }}
      onKeyDown={keys}
    >
      {drawn.flatMap((row) =>
        garments.slice(row * columns, (row + 1) * columns).map((g, i) => {
          const index = row * columns + i;
          return (
            <li
              key={g.id}
              aria-setsize={garments.length}
              aria-posinset={index + 1}
              className="wd-grid__cell"
              style={{ width: column, height: rowHeight - GAP, transform: `translate(${i * (column + GAP)}px, ${row * rowHeight}px)` }}
            >
              <Tile
                garment={g}
                index={index}
                tabStop={index === current}
                chosen={chosen?.has(g.id) ?? (chosen ? false : undefined)}
                media={media}
                onOpen={onOpen}
                onFocus={setActive}
              />
            </li>
          );
        }),
      )}
    </ul>
  );
}
