// Fronts and backs from a pile of photos, by the time they were taken, and the fixes the review grid offers.

export interface Timed { id: string; time: number; name: string }
export interface Item { front: string; back?: string }

/** Two photos further apart than this are not the two sides of one thing. */
const APART_MS = 10 * 60_000;
/** Differences this small say nothing: some phones give every picked photo the moment it was picked. */
const JITTER_MS = 3000;

export const byTime = <T extends Timed>(shots: readonly T[]): T[] =>
  [...shots].sort((a, b) => a.time - b.time || a.name.localeCompare(b.name, undefined, { numeric: true }));

/**
 * Neighbours in time become front and back. A photo is left on its own when the one after it belongs clearly closer to
 * the one after that, so one missing back does not shift every later pair.
 */
export function pair(shots: readonly Timed[], single = false): Item[] {
  const sorted = byTime(shots);
  const items: Item[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i]!, b = sorted[i + 1], c = sorted[i + 2];
    const gap = b ? b.time - a.time : Infinity;
    if (!single && b && gap <= APART_MS && !(c && gap > 2 * (c.time - b.time) + JITTER_MS)) {
      items.push({ front: a.id, back: b.id });
      i++;
    } else items.push({ front: a.id });
  }
  return items;
}

const replace = (items: readonly Item[], at: number, count: number, ...next: Item[]) => {
  const out = [...items];
  out.splice(at, count, ...next);
  return out;
};

export function swap(items: readonly Item[], at: number): Item[] {
  const item = items[at];
  return item?.back ? replace(items, at, 1, { front: item.back, back: item.front }) : [...items];
}
export function split(items: readonly Item[], at: number): Item[] {
  const item = items[at];
  return item?.back ? replace(items, at, 1, { front: item.front }, { front: item.back }) : [...items];
}
export const canMerge = (items: readonly Item[], at: number) => !!items[at] && !!items[at + 1] && !items[at].back && !items[at + 1]!.back;
export const merge = (items: readonly Item[], at: number): Item[] =>
  canMerge(items, at) ? replace(items, at, 2, { front: items[at]!.front, back: items[at + 1]!.front }) : [...items];
/** Keeps the front and leaves the other photo out. */
export const frontOnly = (items: readonly Item[], at: number): Item[] =>
  items[at] ? replace(items, at, 1, { front: items[at].front }) : [...items];
export const remove = (items: readonly Item[], at: number): Item[] => replace(items, at, 1);
