// The only way screens read or change data. It answers from memory, saves to IndexedDB and syncs in the background.
// Read with useStore(selector): select a field of State, never a new object, and derive in the component.
import { useSyncExternalStore } from "react";
import type { ExportJob, Me, OutfitMarks, PeoplePage, Person, PersonAction, Settings, StyleId } from "../shared/api";
import type { Garment, Weather, WearEvent } from "../shared/types";
import { authProblem, CONSENT_VERSION, type Auth, type SignInStep } from "./auth";
import type { Baker, Points } from "./bake";
import type { Db } from "./db";
import { browserEnv } from "./env";
import { Failure, isTransient, type Api, type MarkChange } from "./http";
import * as box from "./outbox";
import type { NewPhotos, Resized, Uploads, UploadView } from "./uploads";
import { backoff, localDay, NO_BAKER, sameValue, STUCK_MS } from "./util";

export type { Change, MeChange } from "./outbox";
export type { MarkChange, Opinion } from "./http";
export type { NewPhotos, UploadView } from "./uploads";
export type { Points } from "./bake";

export interface WeatherChoice extends Weather {
  source: "met-norway" | "hand";
  attribution?: string;
}

export interface State {
  /** The local copy has been read. Until then show nothing that claims to be the wardrobe. */
  ready: boolean;
  session: "signedIn" | "signedOut";
  me: Me;
  /** Newest first. */
  garments: Garment[];
  marks: OutfitMarks;
  wear: WearEvent[];
  weather: WeatherChoice | null;
  uploads: UploadView[];
  online: boolean;
  syncing: boolean;
  /** The server has been read at least once, so an empty wardrobe really is empty. */
  synced: boolean;
  /** Changes not yet sent. */
  pending: number;
  /** Goes up when image cookies are renewed, so a failed image can be tried again. */
  media: number;
}

export interface Backend { api: Api; auth: Auth }

export interface Env {
  db: Db;
  backend(signedOut: () => void): Promise<Backend>;
  /** Removes everything of the user's outside the database: cached images, web storage and, unless kept, tokens. */
  clearDevice(keepTokens?: boolean): Promise<void>;
  online(): boolean;
  visible(): boolean;
  now(): number;
  resize(file: Blob): Promise<Resized>;
  baker?(): Promise<Baker | null>;
  /** Tells other open tabs about a sign-out, and who has signed in. */
  channel?: { send(message: unknown): void; listen(receive: (message: unknown) => void): void };
}

const DEFAULT_ME: Me = {
  userId: "",
  admin: false,
  style: null,
  onboarded: false,
  settings: { theme: "auto", sounds: true, haptics: true, occasion: "everyday", place: null },
  usage: { garments: 0, photosToday: 0 },
  limits: { garments: 1500, photosPerDay: 800 },
};
const NO_MARKS: OutfitMarks = { liked: [], disliked: [], saved: [] };
export const UNDO_MS = 8000;
/** While Undo is on screen the stored delete is kept this far ahead, so another tab does not send it. */
const HOLD_MS = 120_000;
const POLL_MS = 4000;
const MEDIA_MS = 11 * 3600_000;
const WEATHER_MS = 3600_000;
const WEAR_DAYS = 90;
/** Tombstones are kept this long, so an older copy has to be read again in full. */
const FULL_SYNC_MS = 85 * 86400_000;

export function createStore(env: Env) {
  const { db } = env;
  let state: State = {
    ready: false, session: "signedOut", me: DEFAULT_ME, garments: [], marks: NO_MARKS, wear: [], weather: null,
    uploads: [], online: env.online(), syncing: false, synced: false, pending: 0, media: 0,
  };
  const listeners = new Set<() => void>();
  const noticeListeners = new Set<(message: string) => void>();

  // The server's copy, kept apart from the changes still waiting to be sent.
  const server = { garments: new Map<string, Garment>(), me: null as Me | null, marks: NO_MARKS, wear: [] as WearEvent[] };
  let ops: box.Queued[] = [];
  let owner: string | null = null;
  let cursor: string | undefined;
  let syncedAt = 0;
  let hand: Weather | null = null;
  let forecast: (WeatherChoice & { at: number; place: string }) | null = null;

  /** Goes up at sign-out. Anything started before must not write afterwards. */
  let epoch = 0;
  let backendPromise: Promise<Backend> | null = null;
  let uploadsPromise: Promise<Uploads> | null = null;
  let flushing: Promise<void> | null = null;
  let flushAgain = false;
  let leaving: Promise<void> | null = null;
  let busy: string | undefined;
  let syncingNow: Promise<void> | null = null;
  let syncAgain = false;
  let failures = 0;
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let mediaAt = 0;
  let baking = false;
  let bakeReported = false;
  const checked = new Set<string>();
  /** Deleted from here: a page read before the delete must not bring one back. */
  const deleted = new Set<string>();
  /** Pieces whose Undo is still on screen: their delete is not sent. */
  const offered = new Set<string>();
  /** Changes not written down (yet, or at all if storage is full): the stored copy says nothing about them. */
  const unsaved = new Set<string>();

  function set(patch: Partial<State>): void {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  }
  const garmentsChanged = () => set({ garments: box.viewGarments(server.garments, ops), pending: ops.length });
  /** One notification for everything, so a change to hundreds of items draws once. */
  const allChanged = () =>
    set({
      garments: box.viewGarments(server.garments, ops),
      me: box.viewMe(server.me ?? DEFAULT_ME, ops),
      marks: box.viewMarks(server.marks, ops),
      wear: box.viewWear(server.wear, ops),
      pending: ops.length,
    });
  const notice = (message: string) => noticeListeners.forEach((l) => l(message));
  const weatherNow = (): WeatherChoice | null => {
    const place = box.viewMe(server.me ?? DEFAULT_ME, ops).settings.place;
    if (place && forecast && forecast.place === `${place.lat},${place.lon}`) {
      const { tempC, rain, source, attribution } = forecast;
      return { tempC, rain, source, attribution };
    }
    return hand ? { ...hand, source: "hand" } : null;
  };

  /**
   * Tabs share one sign-in. No request is made with another person's token, even if the message from the tab that
   * signed them in has not arrived. Uploads to storage carry their own signature and need no check.
   */
  const guarded = ({ api, auth }: Backend): Backend => ({
    auth,
    api: new Proxy(api, {
      get(target, name) {
        const call: unknown = Reflect.get(target, name);
        // A Proxy that answers to "then" would look like a promise.
        if (name === "then") return undefined;
        if (typeof call !== "function" || name === "postFile") return call;
        return async (...args: unknown[]) => {
          const mine = owner;
          if (mine) {
            const who = await auth.userId().catch(() => null);
            if (who && who !== mine) {
              void otherUser(who);
              throw new Failure(0, "other_user", "Someone else signed in on this device.");
            }
          }
          return Reflect.apply(call, target, args) as unknown;
        };
      },
    }),
  });

  const backend = () =>
    (backendPromise ??= env.backend(() => signedOutByServer()).then(guarded).catch((e: unknown) => {
      backendPromise = null;
      throw e;
    }));

  function signedOutByServer(): void {
    if (state.session === "signedOut") return;
    clearTimeout(pollTimer);
    // Uploads would only be refused, and end up marked as failed. They carry on after the next sign-in.
    void uploadsPromise?.then((u) => u.stop(), () => undefined);
    uploadsPromise = null;
    set({ session: "signedOut", syncing: false });
  }

  // ---------- Saving ----------

  const saveKv = (key: string, value: unknown) => db.put("kv", key, value);
  async function putServer(g: Garment): Promise<void> {
    const old = server.garments.get(g.id);
    if (deleted.has(g.id) || (old && old.version > g.version)) return;
    server.garments.set(g.id, g);
    await db.put("garments", g.id, g);
  }
  async function dropServer(id: string): Promise<void> {
    server.garments.delete(id);
    await db.del("garments", id);
  }
  /** The memory copy changes before this returns. */
  async function dropOps(ids: string[]): Promise<void> {
    const gone = new Set(ids);
    ops = ops.filter((o) => !gone.has(o.id));
    await Promise.all(ids.map((id) => db.del("ops", id)));
  }

  /** False when this device could not write the change down; the notice has then said so. */
  async function push(...changes: box.Op[]): Promise<boolean> {
    const put = new Map<string, box.Queued>();
    for (const op of changes) {
      const next = box.enqueue(ops, op, env.now(), busy);
      ops = next.ops;
      for (const queued of next.put) put.set(queued.id, queued);
    }
    allChanged();
    let stored = true;
    try {
      // Issued together, so a sign-out cannot slip in between.
      await Promise.all([...put.values()].map((queued) => (unsaved.add(queued.id), saveOp(queued))));
    } catch (e) {
      // The change stays in memory and is still sent.
      console.error("A change could not be stored.", e);
      notice("This device could not store that change. Keep the app open until it has been sent.");
      stored = false;
    }
    void flush();
    return stored;
  }
  async function saveOp(op: box.Queued): Promise<void> {
    await db.put("ops", op.id, op);
    unsaved.delete(op.id);
  }

  // ---------- Sending changes ----------

  /**
   * Saves the server's answer to a change. The server has the change by now, so a full device must not send it again:
   * memory holds the answer, and a later sync reads it once more.
   */
  const keep = (saving: Promise<void>) =>
    saving.catch((e: unknown) => console.error("The server's copy could not be stored.", e));

  async function send(api: Api, op: box.Queued, at: number): Promise<void> {
    const alive = () => at === epoch;
    if (op.kind === "patch") {
      let { patch } = op;
      for (let attempt = 0; attempt < 3; attempt++) {
        const current = server.garments.get(op.target);
        if (!current) return;
        try {
          const saved = await api.patchGarment(op.target, { ...patch, version: current.version });
          if (alive()) await keep(putServer(saved));
          return;
        } catch (e) {
          // A 409 can also be a daily limit or a paused switch: those are refusals, not an old version.
          if (!(e instanceof Failure) || e.status !== 409 || ["limit", "paused", "duplicate"].includes(e.code)) throw e;
          // Someone else changed it first. Take their copy, then decide what of ours still applies.
          if (!alive()) return;
          if (e.garment) await keep(putServer(e.garment));
          else await pull(api, at);
          const newer = server.garments.get(op.target);
          if (!alive() || !newer) return;
          const result = box.rebase({ patch, base: op.base }, newer);
          patch = result.patch;
          if (result.lost.length) notice(`${newer.name} was changed on another device. The newer version was kept.`);
          if (!Object.keys(patch).length) return;
        }
      }
      // The newer copy has not reached us yet: try again later.
      throw new Failure(0, "conflict", "Still out of date.");
    }
    if (op.kind === "delete") {
      try {
        await api.remove(op.target);
      } catch (e) {
        if (!(e instanceof Failure) || e.status !== 404) throw e;
      }
      if (!alive()) return;
      deleted.add(op.target);
      await dropOps(ops.filter((o) => o.target === op.target && o.id !== op.id).map((o) => o.id));
      await dropServer(op.target);
      if (uploadsPromise) await (await uploadsPromise).remove(op.target);
    } else if (op.kind === "retry") {
      const saved = await api.retry(op.target);
      if (!alive()) return;
      await keep(putServer(saved));
      // It is being processed again: a sync watches for the result.
      void sync();
    } else if (op.kind === "unupload") {
      // Newer photos picked since then must not be cancelled with the old ones.
      if (state.uploads.some((u) => u.id === op.target && (u.state === "waiting" || u.state === "uploading"))) return;
      const saved = await api.dropUploads(op.target);
      if (alive()) await keep(putServer(saved));
    } else if (op.kind === "mark") {
      await api.putMark(op.target, op.change);
      if (!alive()) return;
      server.marks = box.applyMark(server.marks, op.target, op.change);
      await keep(saveKv("marks", server.marks));
    } else if (op.kind === "wear") {
      if (op.pieceIds) await api.putWear(op.target, op.pieceIds);
      else await api.deleteWear(op.target);
      if (!alive()) return;
      server.wear = box.applyWear(server.wear, op.target, op.pieceIds);
      await keep(saveKv("wear", server.wear));
    } else {
      // Settings are sent whole, so lay the change over the server's newest copy: another device may have changed one.
      const { settings, ...rest } = op.change;
      const saved = await api.patchMe({ ...rest, ...(settings ? { settings: { ...(await api.me()).settings, ...settings } } : {}) });
      if (!alive()) return;
      server.me = saved;
      await keep(saveKv("me", saved));
    }
  }

  /** Sends the waiting changes in order. Stops at the first one that has to be tried again later. */
  function flush(): Promise<void> {
    if (flushing) {
      flushAgain = true;
      return flushing;
    }
    const at = epoch;
    const run = async () => {
      clearTimeout(flushTimer);
      while (at === epoch && state.session === "signedIn" && env.online()) {
        const op = ops.find((o) => o.kind !== "delete" || (o.notBefore <= env.now() && !offered.has(o.target)));
        if (!op) break;
        if (op.kind === "delete" && !unsaved.has(op.id)) {
          // Another tab may have taken it back, sent it, or still be offering Undo: the stored change says which.
          const stored = await db.get<box.Queued>("ops", op.id);
          if (at !== epoch) return;
          // Undone or held while it was being read.
          if (!ops.includes(op)) continue;
          if (stored?.kind !== "delete" || stored.notBefore > env.now()) {
            if (!stored && !(await db.get("garments", op.target))) server.garments.delete(op.target);
            ops = ops.flatMap((o) => (o.id !== op.id ? [o] : stored ? [stored] : []));
            allChanged();
            continue;
          }
        }
        busy = op.id;
        try {
          const { api } = await backend();
          await send(api, op, at);
          if (at !== epoch) return;
          failures = 0;
          await dropOps([op.id]);
        } catch (e) {
          if (at !== epoch) return;
          if (isTransient(e)) {
            flushTimer = setTimeout(() => void flush(), backoff(++failures));
            break;
          }
          // Refused for good. Dropping the change shows the server's version again.
          await dropOps([op.id]);
          if (e instanceof Failure && e.status === 404) await dropServer(op.target);
          else notice(e instanceof Failure ? e.message : "A change could not be saved.");
        } finally {
          busy = undefined;
        }
        allChanged();
      }
      if (at !== epoch) return;
      const held = Math.min(...ops.map((o) => (o.kind === "delete" && o.notBefore > env.now() ? o.notBefore : Infinity)));
      if (Number.isFinite(held)) {
        clearTimeout(flushTimer);
        flushTimer = setTimeout(() => void flush(), held - env.now());
      }
    };
    const done: Promise<void> = run().then(() => {
      if (flushing !== done) return;
      flushing = null;
      // Something was added just as the last round ended.
      if (!flushAgain) return;
      flushAgain = false;
      return flush();
    }, (e: unknown) => {
      // Storage failed under us. This round is forgotten, or every later flush would answer with its failure.
      if (flushing !== done) return;
      flushing = null;
      console.error("Changes could not be sent yet.", e);
      clearTimeout(flushTimer);
      flushTimer = setTimeout(() => void flush(), backoff(++failures));
    });
    flushAgain = false;
    return (flushing = done);
  }

  // ---------- Reading the server ----------

  async function pull(api: Api, at: number): Promise<void> {
    const full = !cursor || env.now() - syncedAt > FULL_SYNC_MS;
    let from = full ? undefined : cursor;
    const seen = new Set<string>();
    for (;;) {
      const page = await api.garments(from);
      if (at !== epoch) return;
      for (const g of page.garments) {
        if (at !== epoch) return;
        seen.add(g.id);
        await putServer(g);
      }
      for (const id of page.deleted) {
        if (at !== epoch) return;
        await dropServer(id);
        await dropOps(ops.filter((o) => o.target === id).map((o) => o.id));
      }
      from = page.cursor;
      if (!page.more) break;
    }
    if (at !== epoch) return;
    if (full) for (const id of [...server.garments.keys()]) if (!seen.has(id)) await dropServer(id);
    cursor = from;
    syncedAt = env.now();
    if (at !== epoch) return;
    // Issued together, so a sign-out cannot slip in between.
    await Promise.all([saveKv("cursor", cursor ?? ""), saveKv("syncedAt", syncedAt)]);
    garmentsChanged();
  }

  async function pullRest(api: Api, at: number): Promise<void> {
    const from = localDay(new Date(env.now() - WEAR_DAYS * 86400_000));
    let me: Me, marks: OutfitMarks, wear: { events: WearEvent[] };
    for (;;) {
      const before = [server.me, server.marks, server.wear];
      [me, marks, wear] = await Promise.all([api.me(), api.marks(), api.wear(from)]);
      if (at !== epoch) return;
      // A change sent while we were reading is newer than these answers: read again.
      if (before[0] === server.me && before[1] === server.marks && before[2] === server.wear) break;
    }
    server.me = me;
    server.marks = marks;
    server.wear = wear.events;
    await Promise.all([saveKv("me", me), saveKv("marks", marks), saveKv("wear", wear.events)]);
    allChanged();
  }

  async function renewMedia(api: Api, force = false): Promise<void> {
    if (!force && env.now() - mediaAt < MEDIA_MS) return;
    await api.startMedia();
    mediaAt = env.now();
    set({ media: state.media + 1 });
  }

  /** Full round: send what is waiting, then read what changed. */
  function sync(): Promise<void> {
    if (syncingNow) {
      syncAgain = true;
      return syncingNow;
    }
    const at = epoch;
    const run = async () => {
      clearTimeout(pollTimer);
      if (state.session !== "signedIn" || !env.online()) return;
      set({ syncing: true });
      try {
        do {
          syncAgain = false;
          const { api } = await backend();
          await renewMedia(api);
          await flush();
          await pull(api, at);
          await pullRest(api, at);
          if (at !== epoch) return;
          if (!state.synced) set({ synced: true });
          await refreshWeather();
        } while (syncAgain && at === epoch);
      } catch {
        // Offline or a busy server: the local copy stays on screen and the next trigger tries again.
      }
      if (at !== epoch) return;
      set({ syncing: false });
      if (uploadsPromise) await (await uploadsPromise).seen(new Set(server.garments.keys()));
      void bakeWaiting();
      // Ask again soon only for what can still move by itself: not a photo that failed to upload, nor one that has
      // outlasted the server's own wait. Coming back to the app reads again either way.
      const failed = new Set(state.uploads.filter((u) => u.state === "failed").map((u) => u.id));
      const working = [...server.garments.values()].some((g) => (g.status === "queued" || g.status === "processing")
        && !failed.has(g.id) && env.now() - Date.parse(g.updatedAt) < STUCK_MS)
        || state.uploads.some((u) => u.state === "sent");
      if (working && env.visible()) pollTimer = setTimeout(() => void sync(), POLL_MS);
    };
    const done: Promise<void> = run().finally(() => {
      if (syncingNow === done) syncingNow = null;
    });
    return (syncingNow = done);
  }

  // ---------- Uploads and baking ----------

  const uploads = () =>
    (uploadsPromise ??= (async () => {
      const at = epoch;
      const { createUploads } = await import("./uploads");
      return createUploads({
        db,
        api: async () => (await backend()).api,
        resize: env.resize,
        online: env.online,
        now: env.now,
        changed: (list) => at === epoch && set({ uploads: list }),
        sent: () => at === epoch && void sync(),
      });
    })());

  /** A baker that does not work is said once, not swallowed. */
  function bakeProblem(e: unknown): void {
    console.error("A 3D picture could not be made.", e);
    if (!bakeReported) notice("A 3D picture could not be made. The piece waits under Check these.");
    bakeReported = true;
  }

  /**
   * Bakes what the tagger has finished, one at a time, while the app is open. An item with a problem is left for the
   * user to see and decide.
   */
  async function bakeWaiting(): Promise<void> {
    if (baking || !env.baker) return;
    const next = () =>
      state.garments.find((g) => g.status === "review" && !g.problem && g.images?.front && !checked.has(`${g.id}@${g.version}`));
    if (!next()) return;
    baking = true;
    const at = epoch;
    try {
      const [baker, { bakeGarment }, { api }] = await Promise.all([env.baker(), import("./bake"), backend()]);
      for (let g = next(); baker && g && at === epoch && env.online(); g = next()) {
        checked.add(`${g.id}@${g.version}`);
        try {
          const result = await bakeGarment(api, baker, g);
          if (result !== "check" && at === epoch) {
            await putServer(result);
            garmentsChanged();
          }
        } catch (e) {
          // It stays under "Check these"; a later session tries again.
          if (!(e instanceof Failure)) bakeProblem(e);
          else if (isTransient(e)) break;
          else if (e.code === "limit" || e.code === "paused") notice(e.message);
        }
      }
    } catch (e) {
      // Offline, nothing is lost and nothing is wrong.
      if (at === epoch && env.online()) bakeProblem(e);
    } finally {
      baking = false;
    }
  }

  // ---------- Session ----------

  function reset(): void {
    server.garments.clear();
    Object.assign(server, { me: null, marks: NO_MARKS, wear: [] });
    ops = [];
    owner = null;
    cursor = undefined;
    syncedAt = 0;
    mediaAt = 0;
    hand = null;
    forecast = null;
    failures = 0;
    bakeReported = false;
    checked.clear();
    deleted.clear();
    offered.clear();
    unsaved.clear();
    set({
      session: "signedOut", me: DEFAULT_ME, garments: [], marks: NO_MARKS, wear: [], weather: null, uploads: [],
      syncing: false, synced: false, pending: 0, media: 0,
    });
  }

  /** Stops everything in flight, so nothing can write after the data is gone. */
  async function halt(): Promise<void> {
    epoch++;
    clearTimeout(flushTimer);
    clearTimeout(pollTimer);
    const old = uploadsPromise;
    uploadsPromise = flushing = syncingNow = null;
    busy = undefined;
    (await old?.catch(() => null))?.stop();
  }

  async function wipeDevice(keepTokens = false): Promise<void> {
    await halt();
    reset();
    await db.wipe();
    await env.clearDevice(keepTokens);
    // Anything that was mid-write when we started.
    await db.wipe();
  }

  const within = (ms: number, work: Promise<unknown>) =>
    Promise.race([work.catch(() => undefined), new Promise((resolve) => setTimeout(resolve, ms))]);

  function signOut(): Promise<void> {
    const run = async () => {
      await halt();
      set({ session: "signedOut" });
      // Told first, so other tabs stop writing before the data is removed.
      env.channel?.send("signedOut");
      try {
        const { api, auth } = await backend();
        // The image cookies go while the token still works.
        await within(4000, api.stopMedia());
        await within(4000, auth.signOut());
      } catch {
        // Offline: the local data is still removed below.
      }
      await wipeDevice();
    };
    return (leaving ??= run().finally(() => (leaving = null)));
  }

  /** After a successful sign-in. A different user never sees, or sends, what the last one left. */
  async function adopt(userId: string): Promise<void> {
    // The new sign-in's tokens are already stored, so those stay.
    if (owner && owner !== userId) await wipeDevice(true);
    owner = userId;
    await saveKv("owner", userId);
    set({ session: "signedIn" });
    // After the owner is stored: another tab reads it when it hears this.
    env.channel?.send({ user: userId });
    void resume();
  }

  /** Someone else is signed in now: stop, forget what is in memory, and show their copy. */
  async function otherUser(userId: string): Promise<void> {
    // Stops sync and uploads before anything is awaited.
    await halt();
    // The tab that signed them in has normally moved the stored copy over already.
    if ((await db.get<string>("kv", "owner")) === userId) {
      reset();
      await load();
    } else await adopt(userId);
  }

  async function resume(): Promise<void> {
    if ((await db.all("uploads")).length) void (await uploads()).run();
    await sync();
  }

  /** Reads the local copy. Screens can paint from it before any network or sign-in check. */
  async function load(): Promise<void> {
    const get = <T>(key: string) => db.get<T>("kv", key);
    const [garments, queued, me, marks, wear, savedOwner, savedCursor, savedAt, savedHand, savedForecast] = await Promise.all([
      db.all<Garment>("garments"), db.all<box.Queued>("ops"), get<Me>("me"), get<OutfitMarks>("marks"),
      get<WearEvent[]>("wear"), get<string>("owner"), get<string>("cursor"), get<number>("syncedAt"),
      get<Weather>("hand"), get<typeof forecast>("forecast"),
    ]);
    for (const g of garments) server.garments.set(g.id, g);
    ops = queued;
    server.me = me ?? null;
    server.marks = marks ?? NO_MARKS;
    server.wear = wear ?? [];
    owner = savedOwner ?? null;
    cursor = savedCursor || undefined;
    syncedAt = savedAt ?? 0;
    hand = savedHand ?? null;
    forecast = savedForecast ?? null;
    allChanged();
    set({ weather: weatherNow(), synced: syncedAt > 0 && !!me });
    if (owner) {
      set({ ready: true, session: "signedIn" });
      void resume().catch(() => undefined);
      return;
    }
    // Nothing local. The tokens may still be there (storage was cleared by the browser).
    try {
      const { auth } = await backend();
      const userId = await auth.userId();
      if (userId) await adopt(userId);
    } catch {
      // Offline and signed out: the sign-in screen says so.
    }
    set({ ready: true });
  }

  async function refreshWeather(): Promise<void> {
    const at = epoch;
    const place = state.me.settings.place;
    if (place) {
      const key = `${place.lat},${place.lon}`;
      if (!forecast || forecast.place !== key || env.now() - forecast.at > WEATHER_MS) {
        try {
          const now = await (await backend()).api.weather(place.lat, place.lon);
          if (at !== epoch) return;
          forecast = { tempC: now.tempC, rain: now.rain, source: now.source, attribution: now.attribution, at: env.now(), place: key };
          await saveKv("forecast", forecast);
        } catch {
          // Keep the last one.
        }
      }
    }
    if (at !== epoch) return;
    const next = weatherNow();
    if (!sameValue(next, state.weather)) set({ weather: next });
  }

  /** Auth actions fail with plain words. */
  async function auth<T>(work: (a: Auth) => Promise<T>): Promise<T> {
    try {
      return await work((await backend()).auth);
    } catch (e) {
      throw new Error(authProblem(e), { cause: e });
    }
  }
  async function signedIn(step: SignInStep): Promise<SignInStep> {
    if (step !== "done") return step;
    const userId = await auth((a) => a.userId());
    if (userId) await adopt(userId);
    return step;
  }

  env.channel?.listen((message) => {
    // The tab that signed out has removed the stored data; this one forgets what it holds in memory.
    if (message === "signedOut") return void halt().then(reset);
    const user = (message as { user?: unknown } | null)?.user;
    if (typeof user !== "string") return;
    if (user !== owner) void otherUser(user);
    else if (state.session === "signedOut") {
      set({ session: "signedIn" });
      void resume().catch(() => undefined);
    }
  });

  async function bakeWith(id: string, points?: Points): Promise<boolean> {
    const at = epoch;
    const garment = state.garments.find((g) => g.id === id);
    if (!garment) return false;
    const baker = await env.baker?.();
    if (!baker) throw new Error(NO_BAKER);
    const [{ bakeGarment }, { api }] = await Promise.all([import("./bake"), backend()]);
    const result = await bakeGarment(api, baker, garment, points);
    if (result === "check" || at !== epoch) return false;
    await putServer(result);
    garmentsChanged();
    return true;
  }

  function deleteGarments(ids: string[]) {
    const notBefore = env.now() + UNDO_MS;
    void push(...ids.map((target): box.Op => ({ kind: "delete", target, notBefore })));
    const undo = async (): Promise<boolean> => {
      const wanted = new Set(ids);
      const waiting = ops.filter((o) => o.kind === "delete" && wanted.has(o.target) && o.id !== busy);
      if (!waiting.length) return false;
      const dropped = dropOps(waiting.map((o) => o.id));
      allChanged();
      await dropped;
      return waiting.length === ids.length;
    };
    const until = (time: number) => {
      const mine = new Set(ids);
      ops = ops.map((o) => {
        if (o.kind !== "delete" || !mine.has(o.target)) return o;
        const next = { ...o, notBefore: time };
        // With storage full the copy in memory still counts, and push has already said so.
        saveOp(next).catch(() => undefined);
        return next;
      });
    };
    /** Nothing is sent while Undo is offered, by any tab. Call what this returns when it no longer is. */
    const hold = () => {
      ids.forEach((id) => offered.add(id));
      const lease = () => until(env.now() + HOLD_MS);
      lease();
      const renew = setInterval(lease, HOLD_MS / 4);
      return () => {
        clearInterval(renew);
        ids.forEach((id) => offered.delete(id));
        until(notBefore);
        void flush();
      };
    };
    return Object.assign(undo, { hold });
  }

  function updateGarments(ids: string[], patch: box.Change): Promise<boolean> {
    const byId = new Map(state.garments.map((g) => [g.id, g]));
    const changes = ids.flatMap((id): box.Op[] => {
      const current = byId.get(id);
      if (!current) return [];
      const base = Object.fromEntries(Object.keys(patch).map((k) => [k, current[k as keyof Garment]])) as box.Change;
      return [{ kind: "patch", target: id, patch, base }];
    });
    return changes.length ? push(...changes) : Promise.resolve(true);
  }

  /** For what the server allows only just after a password was typed. */
  async function withPassword(password: string): Promise<Api> {
    const { api, auth } = await backend();
    try {
      await auth.confirmPassword(password);
    } catch (e) {
      const wrong = (e as { name?: string }).name === "NotAuthorizedException";
      throw new Error(wrong ? "That password is not right." : authProblem(e), { cause: e });
    }
    return api;
  }

  const patchSettings = (change: box.MeChange) => push({ kind: "me", target: "me", change });

  return {
    getState: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Short messages about things that happened in the background. */
    onNotice(listener: (message: string) => void): () => void {
      noticeListeners.add(listener);
      return () => noticeListeners.delete(listener);
    },
    load,
    sync,
    /** For tests: waits until waiting changes have had their chance. */
    flush,
    setOnline(online: boolean): void {
      set({ online });
      if (online && state.session === "signedIn") void resume();
    },
    /** An image failed to load: the cookies may have expired. */
    async renewImages(): Promise<void> {
      if (env.now() - mediaAt < 60_000) return;
      await renewMedia((await backend()).api, true).catch(() => undefined);
    },

    // Garments
    updateGarment: (id: string, patch: box.Change) => updateGarments([id], patch),
    /** The same change to many items, drawn once. */
    updateGarments,
    /**
     * Gone from the screen at once, from the server after a few seconds, or later while the returned function's
     * hold() is in force. Calling the function brings it back.
     */
    deleteGarment: (id: string) => deleteGarments([id]),
    deleteGarments,
    retryGarment: (id: string) => push({ kind: "retry", target: id }),
    /** Where the baker would put the points, to start "Check these" from. */
    async guessPoints(id: string): Promise<Points> {
      const garment = state.garments.find((g) => g.id === id);
      const baker = await env.baker?.();
      const points: Points = {};
      const template = garment && baker?.templateFor(garment);
      if (!garment || !baker || !template) return points;
      for (const side of ["front", "back"] as const) {
        const url = garment.images?.[side];
        if (!url) continue;
        const image = await baker.image(url);
        points[side] = (await baker.guess(image, template, side)).landmarks;
        image.close?.();
      }
      return points;
    },
    /**
     * Bakes with the points the user confirmed, or with a fresh guess. False: the item still needs its points checked.
     * Throws, in plain words, when there is no baker or the server refuses.
     */
    bakeWith,

    // Outfits and wear
    /** A like or a dislike replaces the other; saving is separate and needs the outfit. */
    mark: (key: string, change: MarkChange) => push({ kind: "mark", target: key, change }),
    wearToday: (pieceIds: string[], day = localDay(new Date(env.now()))) => push({ kind: "wear", target: day, pieceIds }),
    unwear: (day = localDay(new Date(env.now()))) => push({ kind: "wear", target: day, pieceIds: null }),

    // Settings and weather
    async updateSettings(settings: Partial<Settings>): Promise<void> {
      // Only one decimal (about 11 km) is ever stored or sent.
      const round = (n: number) => Math.round(n * 10) / 10;
      const place = settings.place && { lat: round(settings.place.lat), lon: round(settings.place.lon) };
      await patchSettings({ settings: place ? { ...settings, place } : settings });
      if ("place" in settings) await refreshWeather();
    },
    setStyle: (style: StyleId) => patchSettings({ style }),
    finishOnboarding: () => patchSettings({ onboarded: true }),
    async setHandWeather(weather: Weather | null): Promise<void> {
      hand = weather;
      await saveKv("hand", weather);
      await refreshWeather();
    },
    refreshWeather,

    // Photos
    async addPhotos(photos: NewPhotos[]): Promise<string[]> {
      return (await uploads()).add(photos);
    },
    async retryUpload(id: string): Promise<void> {
      await (await uploads()).retry(id);
    },
    async removeUpload(id: string): Promise<void> {
      const record = await (await uploads()).remove(id);
      if (!record || record.state === "sent" || record.state === "duplicate") return;
      // New photos for an existing item never take the item with them: the server goes back to the old ones.
      if (record.replace) return void (await push({ kind: "unupload", target: id }));
      // The server may hold an empty item even if this phone has not seen it yet; left there, the same photo could
      // never be added again. A delete of something it never got is answered 404 and ignored.
      if (record.asked || server.garments.get(id)?.status === "queued") {
        await push({ kind: "delete", target: id, notBefore: env.now() });
      }
    },
    /** New photos for an item. Its id, favourite and history stay. */
    async replacePhotos(id: string, photos: NewPhotos): Promise<void> {
      if (!state.garments.some((g) => g.id === id)) throw new Error("That item is gone.");
      await (await uploads()).replace(id, photos);
    },

    /** Where the camera and a bulk import keep photos that are not in the upload queue yet. Sign-out removes them. */
    drafts: {
      get: <T>(_store: "kv", key: string) => db.get<T>("kv", key),
      async put(_store: "kv", key: string, value: unknown): Promise<void> {
        // Nothing is written for nobody, after a sign-out.
        if (owner) await db.put("kv", key, value);
      },
      del: (_store: "kv", key: string) => db.del("kv", key),
    },

    // Account
    async signIn(email: string, password: string): Promise<SignInStep> {
      // A sign-out still cleaning up would remove the new tokens.
      await leaving;
      return signedIn(await auth((a) => a.signIn(email, password)));
    },
    async setNewPassword(password: string): Promise<SignInStep> {
      const step = await signedIn(await auth((a) => a.setNewPassword(password)));
      // Only someone invited gets here. The screen had them agree, and nothing else has recorded it.
      if (step === "done") await patchSettings({ consent: CONSENT_VERSION });
      return step;
    },
    signUp: (email: string, password: string) => auth((a) => a.signUp(email, password)),
    confirmSignUp: (email: string, code: string) => auth((a) => a.confirmSignUp(email, code)),
    resendCode: (email: string) => auth((a) => a.resendCode(email)),
    forgotPassword: (email: string) => auth((a) => a.forgotPassword(email)),
    resetPassword: (email: string, code: string, password: string) => auth((a) => a.resetPassword(email, code, password)),
    signOut,
    async exportData(): Promise<ExportJob> {
      return (await backend()).api.startExport();
    },
    async exportStatus(id: string): Promise<ExportJob> {
      return (await backend()).api.exportJob(id);
    },
    /** The server asks for a real sign-in from the last 5 minutes, so the password is asked for again. */
    async deleteAccount(password: string): Promise<void> {
      await (await withPassword(password)).deleteAccount();
      await signOut();
    },

    // People, for an admin. Nothing of it is kept on this device.
    people: async (email: string, cursor?: string): Promise<PeoplePage> => (await backend()).api.people(email, cursor),
    invite: async (email: string): Promise<Person> => (await backend()).api.invite(email),
    actOn: async (id: string, action: PersonAction): Promise<Person> => (await backend()).api.actOn(id, action),
    async deletePerson(id: string, password: string): Promise<void> {
      await (await withPassword(password)).deletePerson(id);
    },
  };
}

export type Store = ReturnType<typeof createStore>;

export const store = createStore(browserEnv());

export function useStore<T>(select: (state: State) => T): T {
  const read = () => select(store.getState());
  return useSyncExternalStore(store.subscribe, read, read);
}
