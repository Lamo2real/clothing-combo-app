// Photos that are not in the upload queue yet: a bulk import under review and the items on the camera's tray.
// Kept in the app's own database, so closing the app loses nothing and signing out removes it all.
import type { Db } from "../../data/db";
import type { NewPhotos } from "../../data/store";
import { ulid } from "../../data/util";
import type { Read } from "./files";
import { pair, type Item } from "./pairing";

export type Side = "front" | "back" | "side";
export const KINDS = ["top", "jacket", "trousers", "shoes", "other"] as const;
export type Kind = (typeof KINDS)[number];
export interface Shot { id: string; blob: Blob; thumb: Blob; name: string; time: number }
export type Shots = Partial<Record<Side, Shot>>;
export interface Held extends Shots { id: string; front: Shot }
export interface CameraDraft { kind: Kind; current: Shots; skippedBack: boolean; held: Held[] }
export interface Refused { name: string; problem: string }

export interface DraftState {
  ready: boolean;
  shots: Record<string, Shot>;
  items: Item[];
  single: boolean;
  /** `ids` are the photos read so far. */
  reading: { done: number; total: number; ids: string[] } | null;
  refused: Refused[];
  notice?: string;
  /** Items are moving to the upload queue. */
  adding: boolean;
  camera: CameraDraft;
}

export interface DraftDeps {
  db: Pick<Db, "get" | "put" | "del">;
  read(file: Blob, name: string, modified: number): Promise<Read>;
  /** Puts items in the upload queue. */
  handOver(photos: NewPhotos[]): Promise<unknown>;
  /** How many finished camera items stay back so they can be retaken. */
  keep?: number;
}

/** The camera takes front, back and, for shoes, a side. */
export function nextSide(camera: Pick<CameraDraft, "kind" | "current" | "skippedBack">): Side | null {
  const { current } = camera;
  if (!current.front) return "front";
  if (!current.back && !camera.skippedBack) return "back";
  return camera.kind === "shoes" && !current.side ? "side" : null;
}

const SLICE = 25;
const INDEX = "capture.index";
const CAMERA = "capture.camera";
const shotKey = (id: string) => `capture.shot.${id}`;

interface Index { items: Item[]; loose: string[]; single: boolean; unread: number }

/** How many photos are stored here and not yet in the upload queue: signing out removes them too. */
export async function storedPhotos(db: { get<T>(store: "kv", key: string): Promise<T | undefined> }): Promise<number> {
  const [index, camera] = await Promise.all([db.get<Index>("kv", INDEX), db.get<CameraDraft>("kv", CAMERA)]);
  const paired = (index?.items ?? []).reduce((n, i) => n + (i.back ? 2 : 1), 0);
  const tray = camera ? [camera.current, ...camera.held].flatMap((s) => [s.front, s.back, s.side]).filter(Boolean).length : 0;
  return paired + (index?.loose.length ?? 0) + tray;
}

const photos = (shots: Shots): NewPhotos => ({ front: shots.front!.blob, back: shots.back?.blob, side: shots.side?.blob });

const EMPTY: DraftState = {
  ready: false, shots: {}, items: [], single: false, reading: null, refused: [], adding: false,
  camera: { kind: "top", current: {}, skippedBack: false, held: [] },
};

export function createDrafts(deps: DraftDeps) {
  const { db } = deps;
  const keep = deps.keep ?? 3;
  let state = EMPTY;
  /** Read but not yet paired. */
  let loose: string[] = [];
  let unread = 0;
  /** Goes up when the drafts are let go: nothing started before may write. */
  let epoch = 0;
  let loading: Promise<void> | null = null;
  let writes: Promise<unknown> = Promise.resolve();
  let reading: Promise<void> = Promise.resolve();
  const listeners = new Set<() => void>();

  function set(patch: Partial<DraftState>): void {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  }

  /** Writes happen in order, so the last state is the one that stays. */
  function write(work: () => Promise<void>): Promise<unknown> {
    const at = epoch;
    return (writes = writes.then(async () => {
      if (at !== epoch) return;
      try {
        await work();
      } catch {
        set({ notice: "This device is out of space. Add fewer photos at a time." });
      }
    }));
  }
  const saveIndex = () => {
    const index: Index = { items: state.items, loose: [...loose], single: state.single, unread };
    return write(() => db.put("kv", INDEX, index));
  };
  const saveCamera = () => {
    const camera = state.camera;
    return write(() => db.put("kv", CAMERA, camera));
  };

  const idsIn = (items: readonly Item[]) => new Set(items.flatMap((i) => (i.back ? [i.front, i.back] : [i.front])));

  /** Keeps the stored photos in step with the items: left out ones are deleted, restored ones written again. */
  function setItems(items: Item[]): void {
    const before = idsIn(state.items), after = idsIn(items);
    set({ items });
    for (const id of before) if (!after.has(id)) void write(() => db.del("kv", shotKey(id)));
    for (const id of after) {
      const shot = state.shots[id];
      if (!before.has(id) && shot && !loose.includes(id)) void write(() => db.put("kv", shotKey(id), shot));
    }
    void saveIndex();
  }

  function pairLoose(): void {
    const fresh = loose.flatMap((id) => (state.shots[id] ? [state.shots[id]] : []));
    loose = [];
    set({ items: [...state.items, ...pair(fresh, state.single)] });
    void saveIndex();
  }

  async function restore(at: number): Promise<void> {
    const [index, camera] = await Promise.all([db.get<Index>("kv", INDEX), db.get<CameraDraft>("kv", CAMERA)]);
    const ids = index ? [...idsIn(index.items), ...index.loose] : [];
    const found = await Promise.all(ids.map((id) => db.get<Shot>("kv", shotKey(id))));
    if (at !== epoch) return;
    const shots = Object.fromEntries(found.flatMap((s) => (s ? [[s.id, s]] : [])));
    const items = (index?.items ?? []).flatMap((i) => {
      const [front, back] = [i.front, i.back].filter((id): id is string => !!id && !!shots[id]);
      return front ? [{ front, back }] : [];
    });
    loose = (index?.loose ?? []).filter((id) => shots[id]);
    const lost = index?.unread ?? 0;
    set({
      ready: true, shots, items, single: index?.single ?? false, camera: camera ?? state.camera,
      notice: lost ? `${lost === 1 ? "1 photo was" : `${lost} photos were`} not read before the app closed. Choose ${lost === 1 ? "it" : "them"} again.` : undefined,
    });
    if (loose.length || lost) pairLoose();
  }

  function load(): Promise<void> {
    const at = epoch;
    return (loading ??= restore(at).catch(() => {
      if (at === epoch) set({ ready: true });
    }));
  }

  async function importNow(files: readonly File[], at: number): Promise<void> {
    const seen = new Set(Object.values(state.shots).filter((s) => idsIn(state.items).has(s.id)).map((s) => `${s.name}/${s.blob.size}/${s.time}`));
    const chosen = new Set<string>();
    const fresh = files.filter((f) => {
      const key = `${f.name}/${f.size}/${f.lastModified}`;
      return chosen.has(key) ? false : !!chosen.add(key);
    });
    const repeats = files.length - fresh.length;
    let repeated = repeats;
    const refused: Refused[] = [];
    unread = fresh.length;
    set({ reading: { done: 0, total: fresh.length, ids: [] }, refused: [], notice: undefined });
    void saveIndex();
    let next = 0;
    const worker = async () => {
      while (next < fresh.length && at === epoch) {
        const file = fresh[next++]!;
        const read = await deps.read(file, file.name, file.lastModified);
        if (at !== epoch) return;
        unread--;
        if ("problem" in read) refused.push({ name: file.name, problem: read.problem });
        else if (seen.has(`${file.name}/${file.size}/${read.time}`)) repeated++;
        else {
          const shot: Shot = { id: ulid(), blob: file, thumb: read.thumb, name: file.name, time: read.time };
          set({ shots: { ...state.shots, [shot.id]: shot } });
          await write(() => db.put("kv", shotKey(shot.id), shot));
          loose.push(shot.id);
          void saveIndex();
        }
        set({ reading: { done: fresh.length - unread, total: fresh.length, ids: [...loose] }, refused: [...refused] });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (at !== epoch) return;
    unread = 0;
    set({ reading: null });
    if (repeated) set({ notice: repeated === 1 ? "One repeated photo was left out." : `${repeated} repeated photos were left out.` });
    pairLoose();
  }

  /** Moves items to the upload queue in slices; each leaves the draft only once the queue has it. */
  async function add(count: number): Promise<number> {
    if (state.adding) return 0;
    const at = epoch;
    let added = 0;
    set({ adding: true, notice: undefined });
    let slice: Item[] = [];
    const leave = (taken: readonly Item[]) => {
      const done = new Set(taken);
      setItems(state.items.filter((i) => !done.has(i)));
      added += taken.length;
    };
    try {
      while (added < count && at === epoch) {
        slice = state.items.slice(0, Math.min(SLICE, count - added));
        if (!slice.length) break;
        await deps.handOver(slice.map((i) => ({ front: state.shots[i.front]!.blob, back: i.back ? state.shots[i.back]!.blob : undefined })));
        if (at !== epoch) return added;
        leave(slice);
      }
    } catch (e) {
      // What the queue did take leaves the draft, or adding again would queue it twice.
      const taken = (e as { stored?: number }).stored ?? 0;
      if (at !== epoch) return added;
      if (taken) leave(slice.slice(0, taken));
      set({ notice: added ? "Not all of the photos could be added. The rest are kept here." : "The upload could not start. Your photos are kept here." });
    }
    if (at === epoch) set({ adding: false });
    return added;
  }

  let handing: Promise<void> = Promise.resolve();
  /** Sends held camera items until only `left` stay. */
  function release(left: number): Promise<void> {
    const at = epoch;
    return (handing = handing.then(async () => {
      while (at === epoch && state.camera.held.length > left) {
        const item = state.camera.held[0]!;
        try {
          await deps.handOver([photos(item)]);
        } catch {
          set({ notice: "The upload could not start. Your photos are kept here." });
          return;
        }
        if (at !== epoch) return;
        set({ camera: { ...state.camera, held: state.camera.held.filter((h) => h.id !== item.id) } });
        await saveCamera();
      }
    }));
  }

  function camera(next: CameraDraft): void {
    set({ camera: next });
    void saveCamera();
  }

  /** The current item is complete: it goes to the tray. */
  function finish(draft: CameraDraft): Promise<void> {
    const { front } = draft.current;
    if (!front) return Promise.resolve();
    camera({ ...draft, current: {}, skippedBack: false, held: [...draft.held, { ...draft.current, front, id: ulid() }] });
    return release(keep);
  }
  const advance = (draft: CameraDraft) => (nextSide(draft) ? (camera(draft), Promise.resolve()) : finish(draft));

  return {
    getState: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load,
    /** A second choice made while reading waits its turn. */
    importFiles(files: readonly File[]): Promise<void> {
      const at = epoch;
      return (reading = reading.then(load).then(() => (at === epoch ? importNow(files, at) : undefined)));
    },
    setItems,
    setSingle(single: boolean): void {
      set({ single });
      setItems(pair([...idsIn(state.items)].map((id) => state.shots[id]!), single));
    },
    add,
    discard(): void {
      loose = [];
      setItems([]);
      set({ refused: [], notice: undefined });
    },
    dismissProblems: () => set({ refused: [], notice: undefined }),

    // Camera
    setKind(kind: Kind): Promise<void> {
      return advance({ ...state.camera, kind });
    },
    shoot(shot: Shot): Promise<void> {
      const side = nextSide(state.camera) ?? "front";
      return advance({ ...state.camera, current: { ...state.camera.current, [side]: shot } });
    },
    skip(): Promise<void> {
      const side = nextSide(state.camera);
      if (side === "back") return advance({ ...state.camera, skippedBack: true });
      return side === "side" ? finish(state.camera) : Promise.resolve();
    },
    /** Takes the current item's front again. */
    redoFront: () => camera({ ...state.camera, current: {}, skippedBack: false }),
    retake(id: string, side: Side, shot: Shot): void {
      camera({ ...state.camera, held: state.camera.held.map((h) => (h.id === id ? { ...h, [side]: shot } : h)) });
    },
    removeHeld(id: string): void {
      camera({ ...state.camera, held: state.camera.held.filter((h) => h.id !== id) });
    },
    /** Finished items left on the tray by a closed app. A half-done one stays for the camera. */
    sendHeld: () => release(0),
    /** Leaving the camera keeps everything taken. */
    async done(): Promise<void> {
      await finish(state.camera);
      await release(0);
    },

    /** Forgets what is in memory. What is stored stays until the store wipes it at sign-out. */
    drop(): void {
      epoch++;
      loose = [];
      unread = 0;
      loading = null;
      writes = reading = handing = Promise.resolve();
      set(EMPTY);
    },
    /** For tests: everything written so far has landed. */
    settled: () => Promise.all([writes, handing]).then(() => writes),
  };
}

export type Drafts = ReturnType<typeof createDrafts>;
