// Changes waiting to reach the server. What screens see is the server's copy with these applied on top, so dropping
// a change (refused, undone, lost a conflict) reverts it without any rollback code.
import type { GarmentPatch, Me, OutfitMarks, Settings, StyleId } from "../shared/api";
import type { Garment, WearEvent } from "../shared/types";
import type { MarkChange } from "./http";
import { sameValue } from "./util";

export type Change = Omit<GarmentPatch, "version">;
export interface MeChange { style?: StyleId; onboarded?: boolean; settings?: Partial<Settings>; consent?: string }

export type Op =
  /** base: what the user saw before editing, to notice that someone else changed the same field. */
  | { kind: "patch"; target: string; patch: Change; base: Change }
  | { kind: "delete"; target: string; notBefore: number }
  | { kind: "retry"; target: string }
  | { kind: "unupload"; target: string }
  | { kind: "mark"; target: string; change: MarkChange }
  | { kind: "wear"; target: string; pieceIds: string[] | null }
  | { kind: "me"; target: "me"; change: MeChange };
export type Queued = Op & { id: string };

let count = 0;
export const opId = (now: number) => `${String(now).padStart(15, "0")}-${String(count++).padStart(6, "0")}`;

/**
 * Adds a change, folding it into one already waiting for the same thing. `busy` is the change being sent right now:
 * it is left alone, or the new edit would disappear with it when it succeeds.
 */
export function enqueue(ops: Queued[], op: Op, now: number, busy?: string): { ops: Queued[]; put: Queued[]; removed: string[] } {
  const removed: string[] = [];
  let rest = ops;
  if (op.kind === "delete") {
    // Edits to something being deleted are pointless, but must come back if the delete is undone: keep them.
    const earlier = ops.find((o) => o.kind === "delete" && o.target === op.target);
    if (earlier) return { ops, put: [], removed };
  }
  const old = rest.find((o) => o.kind === op.kind && o.target === op.target && o.id !== busy);
  if (!old) {
    const queued = { ...op, id: opId(now) } as Queued;
    return { ops: [...rest, queued], put: [queued], removed };
  }
  let next: Queued;
  if (op.kind === "patch" && old.kind === "patch") {
    next = { ...old, patch: { ...old.patch, ...op.patch }, base: { ...op.base, ...old.base } };
  } else if (op.kind === "me" && old.kind === "me") {
    const settings = { ...old.change.settings, ...op.change.settings };
    next = { ...old, change: { ...old.change, ...op.change, ...(Object.keys(settings).length ? { settings } : {}) } };
  } else if (op.kind === "mark" && old.kind === "mark") {
    next = { ...old, change: { ...old.change, ...op.change } };
  } else {
    next = { ...op, id: old.id } as Queued;
  }
  rest = rest.map((o) => (o.id === old.id ? next : o));
  return { ops: rest, put: [next], removed };
}

/**
 * After a 409: what is still worth sending on top of the newer garment. A field loses only when a person changed it
 * elsewhere (it is listed in `edited`); changes by the tagger never beat the user's own.
 */
export function rebase(op: { patch: Change; base: Change }, current: Garment): { patch: Change; lost: string[] } {
  const patch: Record<string, unknown> = {};
  const lost: string[] = [];
  const now = current as unknown as Record<string, unknown>;
  const before = op.base as Record<string, unknown>;
  for (const [field, value] of Object.entries(op.patch)) {
    if (sameValue(now[field], value)) continue;
    if (current.edited?.includes(field) && !sameValue(now[field], before[field])) lost.push(field);
    else patch[field] = value;
  }
  return { patch: patch as Change, lost };
}

export function viewGarments(server: Map<string, Garment>, ops: Queued[]): Garment[] {
  const out = new Map(server);
  for (const op of ops) {
    const g = out.get(op.target);
    if (!g) continue;
    if (op.kind === "patch") out.set(op.target, { ...g, ...(op.patch as Partial<Garment>) });
    else if (op.kind === "retry") out.set(op.target, { ...g, status: "queued", problem: undefined });
  }
  for (const op of ops) if (op.kind === "delete") out.delete(op.target);
  return [...out.values()].sort((a, b) => (a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1));
}

export function viewMarks(server: OutfitMarks, ops: Queued[]): OutfitMarks {
  return ops.reduce((marks, op) => (op.kind === "mark" ? applyMark(marks, op.target, op.change) : marks), server);
}

export function applyMark(marks: OutfitMarks, key: string, { opinion, saved, outfit }: MarkChange): OutfitMarks {
  let { liked, disliked, saved: kept } = marks;
  if (opinion !== undefined) {
    liked = liked.filter((k) => k !== key);
    disliked = disliked.filter((k) => k !== key);
    if (opinion === "liked") liked.push(key);
    if (opinion === "disliked") disliked.push(key);
  }
  if (saved === false) kept = kept.filter((o) => o.key !== key);
  if (saved && outfit) kept = [outfit, ...kept.filter((o) => o.key !== key)];
  return { liked, disliked, saved: kept };
}

export function applyWear(events: WearEvent[], day: string, pieceIds: string[] | null): WearEvent[] {
  const rest = events.filter((e) => e.day !== day);
  if (pieceIds) rest.push({ day, pieceIds });
  return rest.sort((a, b) => (a.day < b.day ? -1 : 1));
}

export function viewWear(server: WearEvent[], ops: Queued[]): WearEvent[] {
  return ops.reduce((events, op) => (op.kind === "wear" ? applyWear(events, op.target, op.pieceIds) : events), server);
}

export function applyMe(me: Me, change: MeChange): Me {
  return { ...me, ...change, settings: { ...me.settings, ...change.settings } };
}

export function viewMe(server: Me, ops: Queued[]): Me {
  return ops.reduce((me, op) => (op.kind === "me" ? applyMe(me, op.change) : me), server);
}
