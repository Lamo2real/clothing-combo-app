// The resumable upload queue: resize, register, upload. Everything is saved after each step, so closing the app loses
// nothing. Loaded only when there is something to upload.
import type { NewGarment, PhotoSide, PresignedPost } from "../shared/api";
import type { Db } from "./db";
import { Failure, isTransient, type Api } from "./http";
import { backoff, ulid } from "./util";

export interface Resized { blob: Blob; sha256: string }
export interface NewPhotos { front: Blob; back?: Blob; side?: Blob; given?: NewGarment["given"] }
export interface UploadView {
  id: string;
  state: "waiting" | "uploading" | "sent" | "failed" | "duplicate";
  /** 0 to 1. */
  progress: number;
  preview?: Blob;
  problem?: string;
  duplicateOf?: string;
  /** The item whose photos these replace. */
  replaces?: string;
}

interface Side { side: PhotoSide; blob?: Blob; sha256?: string; sent: boolean; post?: PresignedPost }
export interface UploadRecord {
  id: string;
  created: number;
  given?: NewGarment["given"];
  sides: Side[];
  registered: boolean;
  /** The server has been asked to register it, so it may hold the item even if no answer came back. */
  asked?: boolean;
  /** New photos for an item that exists: its id is the garment's id and stays. */
  replace?: boolean;
  state: "open" | "sent" | "failed" | "duplicate";
  attempts: number;
  /** When the first of these attempts failed. */
  since?: number;
  nextAt: number;
  problem?: string;
  duplicateOf?: string;
}

export interface UploadDeps {
  db: Db;
  api(): Promise<Api>;
  resize(file: Blob): Promise<Resized>;
  online(): boolean;
  now(): number;
  changed(uploads: UploadView[]): void;
  /** At least one garment is now fully on the server. */
  sent(): void;
}

const ATTEMPTS = 8;
/** A failing server or connection is also given this long before the queue stops trying by itself. */
const PATIENCE_MS = 10 * 60_000;
const BATCH = 25;
const PARALLEL = 4;

async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>): Promise<void> {
  let at = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (at < items.length) await work(items[at++]!);
  }));
}

export async function createUploads(deps: UploadDeps) {
  const records = new Map<string, UploadRecord>();
  for (const r of await deps.db.all<UploadRecord>("uploads")) records.set(r.id, r);
  let stopped = false;
  let running: Promise<void> | null = null;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active = new Set<string>();

  const view = (r: UploadRecord): UploadView => ({
    id: r.id,
    state: r.state !== "open" ? r.state : active.has(r.id) ? "uploading" : "waiting",
    progress: r.state === "sent" ? 1 : ((r.registered ? 1 : 0) + r.sides.filter((s) => s.sent).length) / (r.sides.length + 1),
    preview: r.sides[0]?.blob,
    problem: r.problem,
    duplicateOf: r.duplicateOf,
    replaces: r.replace ? r.id : undefined,
  });
  const publish = () => {
    if (!stopped) deps.changed([...records.values()].sort((a, b) => a.created - b.created).map(view));
  };
  async function save(r: UploadRecord): Promise<void> {
    // Removed, or replaced by newer photos: the old work must not write over them.
    if (stopped || records.get(r.id) !== r) return;
    await deps.db.put("uploads", r.id, r);
    publish();
  }
  async function drop(id: string): Promise<UploadRecord | undefined> {
    const record = records.get(id);
    records.delete(id);
    await deps.db.del("uploads", id);
    publish();
    return record;
  }

  function fail(r: UploadRecord, problem: string) {
    r.state = "failed";
    r.problem = problem;
  }

  async function stumble(r: UploadRecord, e: unknown): Promise<void> {
    if (stopped) return;
    if (!isTransient(e) && !(e instanceof Failure && e.code === "expired")) fail(r, e instanceof Failure ? e.message : "The photo could not be uploaded.");
    else if (deps.online()) {
      if (r.attempts++ === 0) r.since = deps.now();
      r.nextAt = deps.now() + backoff(r.attempts);
      if (r.attempts >= ATTEMPTS && deps.now() - (r.since ?? 0) >= PATIENCE_MS) fail(r, "Could not upload. Check your connection and try again.");
    }
    await save(r);
  }

  const unsaved = new Set<UploadRecord>();
  const due = () => [...records.values()].filter((r) => r.state === "open" && r.nextAt <= deps.now() && !unsaved.has(r));

  /** A new record. One the device cannot store is not in the queue at all: it is never sent or shown. */
  async function keep(r: UploadRecord): Promise<void> {
    // A stopped queue writes nothing. Saying otherwise would make the caller delete its only copy of the photo.
    if (stopped) throw new Error("The upload queue has stopped.");
    const old = records.get(r.id);
    records.set(r.id, r);
    unsaved.add(r);
    try {
      await save(r);
    } catch (e) {
      if (old) records.set(r.id, old);
      else records.delete(r.id);
      publish();
      throw e;
    } finally {
      unsaved.delete(r);
    }
  }

  async function resize(batch: UploadRecord[]): Promise<void> {
    await pool(batch.filter((r) => r.sides.some((s) => !s.sha256)), 2, async (r) => {
      try {
        for (const side of r.sides) {
          if (side.sha256 || !side.blob) continue;
          const { blob, sha256 } = await deps.resize(side.blob);
          if (stopped) return;
          side.blob = blob;
          side.sha256 = sha256;
        }
      } catch {
        fail(r, "This photo could not be read. Choose a JPEG or PNG.");
      }
      await save(r);
    });
  }

  const describe = (s: Side) => ({ side: s.side, sha256: s.sha256!, bytes: s.blob!.size, contentType: "image/jpeg" as const });

  async function register(api: Api, batch: UploadRecord[]): Promise<void> {
    const fresh = batch.filter((r) => r.state === "open" && !r.registered && r.sides.every((s) => s.sha256));
    if (!fresh.length || stopped) return;
    for (const r of fresh) {
      r.asked = true;
      await save(r);
    }
    try {
      const { results } = await api.register(fresh.map((r) => ({ id: r.id, sides: r.sides.map(describe), given: r.given })));
      if (stopped) return;
      for (const result of results) {
        const r = records.get(result.id);
        if (!r) continue;
        r.attempts = 0;
        if (result.ok) {
          r.registered = true;
          for (const u of result.uploads) {
            const side = r.sides.find((s) => s.side === u.side);
            if (side) side.post = u.post;
          }
        } else if (result.code === "duplicate" && result.duplicateOf === r.id) {
          // An earlier answer was lost: the garment is ours, only the upload links are missing.
          r.registered = true;
        } else if (result.code === "duplicate") {
          r.state = "duplicate";
          r.problem = result.message;
          r.duplicateOf = result.duplicateOf;
        } else fail(r, result.message);
        await save(r);
      }
    } catch (e) {
      for (const r of fresh) await stumble(r, e);
    }
  }

  async function send(api: Api, batch: UploadRecord[]): Promise<void> {
    await pool(batch.filter((r) => r.state === "open" && r.registered), PARALLEL, async (r) => {
      if (stopped) return;
      active.add(r.id);
      publish();
      try {
        const unsent = r.sides.filter((s) => !s.sent);
        const stale = unsent.filter((s) => !s.post || Date.parse(s.post.expiresAt) - deps.now() < 30_000);
        if (stale.length) {
          const { uploads } = await api.signUploads(r.id, stale.map(describe));
          for (const u of uploads) {
            const side = r.sides.find((s) => s.side === u.side);
            if (side) side.post = u.post;
          }
        }
        for (const side of unsent) {
          if (stopped) return;
          try {
            await api.postFile(side.post!, side.blob!);
          } catch (e) {
            // A refused signature is signed again on the next try.
            if (e instanceof Failure && e.code === "expired") side.post = undefined;
            throw e;
          }
          side.sent = true;
          side.post = undefined;
          // The front stays as the picture on screen until every side is sent.
          if (side !== r.sides[0]) side.blob = undefined;
          await save(r);
        }
        r.state = "sent";
        r.sides.forEach((s) => (s.blob = undefined));
        await save(r);
        if (!stopped) deps.sent();
      } catch (e) {
        await stumble(r, e);
      } finally {
        active.delete(r.id);
        publish();
      }
    });
  }

  async function pass(): Promise<void> {
    let lock: { release(): Promise<void> } | undefined;
    try {
      if (due().length) lock = await navigator.wakeLock?.request("screen").catch(() => undefined);
      do {
        again = false;
        // A batch goes all the way before the next is touched, so the first photos of a big import arrive early.
        const tried = new Set<string>();
        for (;;) {
          const batch = due().filter((r) => !tried.has(r.id)).slice(0, BATCH);
          if (!batch.length || stopped) break;
          batch.forEach((r) => tried.add(r.id));
          await resize(batch);
          if (stopped || !deps.online()) break;
          const api = await deps.api();
          await register(api, batch);
          await send(api, batch);
        }
      } while (again && !stopped);
    } finally {
      await lock?.release().catch(() => undefined);
    }
  }

  function run(): Promise<void> {
    if (stopped) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    clearTimeout(timer);
    let broke = false;
    return (running = pass()
      .catch(() => void (broke = true))
      .then(() => {
        running = null;
        const next = Math.min(...[...records.values()].filter((r) => r.state === "open").map((r) => r.nextAt));
        // While offline the "online" event restarts the queue instead.
        const wait = broke ? 30_000 : Math.max(1000, next - deps.now());
        if (!stopped && deps.online() && Number.isFinite(next)) timer = setTimeout(() => void run(), wait);
      }));
  }

  publish();

  const sidesOf = (p: NewPhotos): Side[] =>
    (["front", "back", "side"] as const).flatMap((side) => (p[side] ? [{ side, blob: p[side], sent: false }] : []));

  return {
    /** New photos for an item that exists: signed by POST /v1/garments/{id}/uploads, never registered again. */
    async replace(id: string, photos: NewPhotos): Promise<void> {
      const record: UploadRecord = { id, created: deps.now(), sides: sidesOf(photos), registered: true, replace: true, state: "open", attempts: 0, nextAt: 0 };
      await keep(record);
      void run();
    },
    /** When the device fills up, the error says how many of them, from the first, are in the queue (`stored`). */
    async add(photos: NewPhotos[]): Promise<string[]> {
      void navigator.storage?.persist?.().catch(() => undefined);
      const ids: string[] = [];
      try {
        for (const p of photos) {
          const id = ulid(deps.now());
          const record: UploadRecord = { id, created: deps.now() + ids.length, given: p.given, sides: sidesOf(p), registered: false, state: "open", attempts: 0, nextAt: 0 };
          await keep(record);
          ids.push(id);
        }
      } catch (e) {
        throw Object.assign(new Error("Not every photo could be stored.", { cause: e }), { stored: ids.length });
      } finally {
        void run();
      }
      return ids;
    },
    run,
    async retry(id: string): Promise<void> {
      const r = records.get(id);
      if (!r || r.state !== "failed") return;
      Object.assign(r, { state: "open", attempts: 0, nextAt: 0, problem: undefined });
      await save(r);
      void run();
    },
    remove: drop,
    /** Garments that sync has delivered: their upload records are no longer needed. */
    async seen(ids: Set<string>): Promise<void> {
      // After a day a sent record is old news, even if the garment was deleted elsewhere before we saw it.
      for (const r of records.values()) if (r.state === "sent" && (ids.has(r.id) || deps.now() - r.created > 86400_000)) await drop(r.id);
    },
    stop(): void {
      stopped = true;
      clearTimeout(timer);
      active = new Set();
    },
  };
}

export type Uploads = Awaited<ReturnType<typeof createUploads>>;
