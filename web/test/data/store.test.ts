import { afterEach, describe, expect, it, vi } from "vitest";
import { memoryDb } from "../../src/data/db";
import { Failure } from "../../src/data/http";
import { UNDO_MS } from "../../src/data/store";
// Loaded up front: the store imports it on demand, which fake timers cannot wait for.
import "../../src/data/uploads";
import { world } from "./world";

const ID = "demo-01";
type AppStore = ReturnType<ReturnType<typeof world>["open"]>["store"];
const named = (store: ReturnType<ReturnType<typeof world>["open"]>["store"], id = ID) => store.getState().garments.find((g) => g.id === id);

describe("store", () => {
  it("reads the whole wardrobe on first sign-in", async () => {
    const w = world();
    const { store } = await w.ready();
    const state = store.getState();
    expect(state.session).toBe("signedIn");
    expect(state.synced).toBe(true);
    expect(state.garments).toHaveLength(63);
    expect(state.me.userId).toBe("demo");
  });

  it("paints from the local copy before any network or sign-in check", async () => {
    const w = world();
    const { db } = await w.ready();
    const { store } = w.open(db, { backend: () => new Promise(() => {}) });
    await store.load();
    expect(store.getState()).toMatchObject({ ready: true, session: "signedIn", synced: true });
    expect(store.getState().garments).toHaveLength(63);
  });

  it("asks for a sign-in when there is nothing local and nobody is signed in", async () => {
    const w = world();
    w.net.user = null;
    const { store } = w.open();
    await store.load();
    expect(store.getState()).toMatchObject({ ready: true, session: "signedOut", garments: [] });
  });

  it("shows an edit at once and sends it with the version it saw", async () => {
    const w = world();
    const { store } = await w.ready();
    const done = store.updateGarment(ID, { name: "Old tee" });
    expect(named(store)?.name).toBe("Old tee");
    await done;
    await store.flush();
    expect((await w.onServer(ID))?.name).toBe("Old tee");
    expect(named(store)?.version).toBe(2);
    expect(store.getState().pending).toBe(0);
  });

  it("keeps offline changes across a restart and sends them once", async () => {
    const w = world();
    const { store, db } = await w.ready();
    await w.goOffline(store);
    await store.updateGarment(ID, { name: "First" });
    await store.updateGarment(ID, { name: "Second", favourite: true });
    expect(store.getState().pending).toBe(1);

    const again = w.open(db).store;
    await again.load();
    expect(named(again)).toMatchObject({ name: "Second", favourite: true });
    w.net.calls.length = 0;
    await w.goOnline(again);
    expect(w.net.calls.filter((c) => c === "patchGarment")).toHaveLength(1);
    expect(await w.onServer(ID)).toMatchObject({ name: "Second", favourite: true });
    expect(again.getState().pending).toBe(0);
  });

  it("replays wear, marks and settings made offline", async () => {
    const w = world();
    const { store } = await w.ready();
    await w.goOffline(store);
    await store.wearToday(["demo-01", "demo-33"], "2026-12-30");
    await store.wearToday(["demo-02"], "2026-12-30");
    await store.mark("a+b", { opinion: "liked" });
    await store.updateSettings({ sounds: false });
    expect(store.getState().wear).toEqual([{ day: "2026-12-30", pieceIds: ["demo-02"] }]);
    expect(store.getState().marks.liked).toEqual(["a+b"]);
    expect(store.getState().me.settings.sounds).toBe(false);
    // Another device changes a different setting meanwhile.
    const theirs = await w.server.me();
    await w.server.patchMe({ settings: { ...theirs.settings, theme: "linen" } });
    await w.goOnline(store);
    expect((await w.server.wear("2000-01-01")).events).toEqual([{ day: "2026-12-30", pieceIds: ["demo-02"] }]);
    expect((await w.server.marks()).liked).toEqual(["a+b"]);
    expect((await w.server.me()).settings).toMatchObject({ sounds: false, theme: "linen" });
  });

  it("stores a place with one decimal only", async () => {
    const w = world();
    const { store } = await w.ready();
    await store.updateSettings({ place: { lat: 59.32938, lon: 18.06871 } });
    await store.flush();
    expect((await w.server.me()).settings.place).toEqual({ lat: 59.3, lon: 18.1 });
    expect(store.getState().weather).toMatchObject({ source: "met-norway", tempC: 14 });
  });

  it("uses the weather chosen by hand when there is no place", async () => {
    const w = world();
    const { store } = await w.ready();
    await store.setHandWeather({ tempC: 3, rain: true });
    expect(store.getState().weather).toEqual({ tempC: 3, rain: true, source: "hand" });
  });
});

describe("conflicts", () => {
  async function conflict(theirs: Record<string, unknown>, ours: Record<string, unknown>) {
    const w = world();
    const app = await w.ready();
    const notices: string[] = [];
    app.store.onNotice((m) => notices.push(m));
    await w.goOffline(app.store);
    await app.store.updateGarment(ID, ours);
    await w.server.patchGarment(ID, { version: 1, ...theirs });
    await w.goOnline(app.store);
    return { w, store: app.store, notices, server: await w.onServer(ID) };
  }

  it("keeps both changes when they touch different fields", async () => {
    const { server, store, notices } = await conflict({ name: "Theirs" }, { favourite: true });
    expect(server).toMatchObject({ name: "Theirs", favourite: true });
    expect(named(store)).toMatchObject({ name: "Theirs", favourite: true });
    expect(notices).toEqual([]);
  });

  it("keeps the other device's value when both changed the same field, and says so", async () => {
    const { server, store, notices } = await conflict({ name: "Theirs" }, { name: "Ours", favourite: true });
    expect(server).toMatchObject({ name: "Theirs", favourite: true });
    expect(named(store)?.name).toBe("Theirs");
    expect(notices).toHaveLength(1);
    expect(store.getState().pending).toBe(0);
  });

  it("lets the user's edit win over a change nobody typed, such as the tagger's", async () => {
    const w = world();
    const { store } = await w.ready();
    await w.goOffline(store);
    await store.updateGarment(ID, { name: "Mine" });
    // The version moves without the field being listed as edited by a person.
    await w.server.retry(ID);
    await w.goOnline(store);
    expect((await w.onServer(ID))?.name).toBe("Mine");
  });

  it("drops a refused change and shows the server's value again", async () => {
    const w = world();
    const { store } = await w.ready();
    const notices: string[] = [];
    store.onNotice((m) => notices.push(m));
    w.net.broken.set("patchGarment", new Failure(400, "invalid", "That name is too long."));
    await store.updateGarment(ID, { name: "x".repeat(500) });
    await store.flush();
    expect(named(store)?.name).toBe("White T-shirt");
    expect(store.getState().pending).toBe(0);
    expect(notices).toEqual(["That name is too long."]);
  });

  it("treats a paused or limit 409 as a refusal, not as an old version", async () => {
    const w = world();
    const { store } = await w.ready();
    w.net.broken.set("patchGarment", new Failure(409, "paused", "Changes are paused."));
    await store.updateGarment(ID, { name: "No" });
    await store.flush();
    expect(named(store)?.name).toBe("White T-shirt");
    expect(store.getState().pending).toBe(0);
  });

  it("keeps a change while the server is failing and sends it later", async () => {
    const w = world();
    const { store } = await w.ready();
    w.net.broken.set("patchGarment", new Failure(503, "busy", "Busy."));
    await store.updateGarment(ID, { name: "Later" });
    await store.flush();
    expect(store.getState().pending).toBe(1);
    expect(named(store)?.name).toBe("Later");
    w.net.broken.clear();
    await store.flush();
    expect((await w.onServer(ID))?.name).toBe("Later");
  });

  it("forgets changes to a garment deleted elsewhere", async () => {
    const w = world();
    const { store } = await w.ready();
    await w.goOffline(store);
    await store.updateGarment(ID, { name: "Gone" });
    await w.server.remove(ID);
    await w.goOnline(store);
    expect(named(store)).toBeUndefined();
    expect(store.getState().pending).toBe(0);
  });
});

describe("delete with undo", () => {
  it("hides at once and undo brings it back without telling the server", async () => {
    const w = world();
    const { store } = await w.ready();
    const undo = store.deleteGarment(ID);
    expect(named(store)).toBeUndefined();
    expect(await undo()).toBe(true);
    expect(named(store)).toBeDefined();
    await store.flush();
    expect(w.net.calls).not.toContain("remove");
  });

  it("is not sent while Undo is still offered, however long that lasts", async () => {
    const w = world();
    const { store } = await w.ready();
    const undo = store.deleteGarment(ID);
    const close = undo.hold();
    w.net.clock += UNDO_MS * 10;
    await store.flush();
    expect(await w.onServer(ID)).toBeDefined();
    expect(await undo()).toBe(true);
    close();
    await store.flush();
    expect(named(store)).toBeDefined();
    expect(w.net.calls).not.toContain("remove");
  });

  it("is sent once Undo has gone", async () => {
    const w = world();
    const { store } = await w.ready();
    const close = store.deleteGarment(ID).hold();
    w.net.clock += UNDO_MS + 1;
    await store.flush();
    close();
    await vi.waitFor(async () => expect(await w.onServer(ID)).toBeUndefined());
  });

  it("is not sent when Undo lands just as it is about to go", async () => {
    const w = world();
    const db = memoryDb();
    let reading = () => {};
    const get: typeof db.get = async <T,>(store: Parameters<typeof db.get>[0], key: string) => {
      const value = await db.get<T>(store, key);
      if (store === "ops") reading();
      return value;
    };
    const { store } = await w.ready({ ...db, get });
    const undo = store.deleteGarment(ID);
    await store.flush();
    w.net.clock += UNDO_MS + 1;
    let taken: Promise<boolean> | undefined;
    reading = () => void (taken ??= undo());
    await store.flush();
    expect(await taken).toBe(true);
    expect(await w.onServer(ID)).toBeDefined();
  });

  it("is not sent by a tab opened while Undo is offered, nor after it was taken", async () => {
    const w = world();
    const { store, db } = await w.ready();
    const undo = store.deleteGarment(ID);
    const close = undo.hold();
    await store.flush();
    w.net.clock += UNDO_MS + 1;
    const other = w.open(db).store;
    await other.load();
    await other.sync();
    await other.flush();
    expect(await w.onServer(ID)).toBeDefined();
    expect(await undo()).toBe(true);
    close();
    w.net.clock += UNDO_MS * 100;
    await other.flush();
    expect(await w.onServer(ID)).toBeDefined();
    expect(named(other)).toBeDefined();
  });

  it("keeps other tabs waiting for as long as Undo stays on screen", async () => {
    const w = world();
    const { store, db } = await w.ready();
    vi.useFakeTimers();
    const close = store.deleteGarment(ID).hold();
    for (let i = 0; i < 20; i++) {
      w.net.clock += 30_000;
      await vi.advanceTimersByTimeAsync(30_000);
    }
    vi.useRealTimers();
    const other = w.open(db).store;
    await other.load();
    await other.sync();
    await other.flush();
    expect(await w.onServer(ID)).toBeDefined();
    // Once it has gone, nothing is left waiting.
    close();
    await vi.waitFor(async () => expect(await w.onServer(ID)).toBeUndefined());
    await other.flush();
    expect(named(other)).toBeUndefined();
  });

  it("still deletes when this device has no room to store the change", async () => {
    const w = world();
    const db = memoryDb();
    const put: typeof db.put = async (store, key, value) => {
      if (store === "ops") throw new DOMException("Full.", "QuotaExceededError");
      return db.put(store, key, value);
    };
    const { store } = await w.ready({ ...db, put });
    const notices: string[] = [];
    store.onNotice((message) => notices.push(message));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const close = store.deleteGarment(ID).hold();
    await store.flush();
    close();
    w.net.clock += UNDO_MS + 1;
    await store.flush();
    log.mockRestore();
    expect(await w.onServer(ID)).toBeUndefined();
    expect(named(store)).toBeUndefined();
    expect(notices).toEqual([expect.stringContaining("could not store")]);
  });

  it.each([
    ["a like", "putMark", (s: AppStore) => s.mark("a+b", { opinion: "liked" })],
    ["a wear", "putWear", (s: AppStore) => s.wearToday([ID], "2026-12-30")],
    ["a rename", "patchGarment", (s: AppStore) => s.updateGarment(ID, { name: "New name" })],
    ["a setting", "patchMe", (s: AppStore) => s.updateSettings({ sounds: false })],
  ])("sends %s once when nothing can be stored, and what comes after it", async (_what, call, change) => {
    const w = world();
    const db = memoryDb();
    let full = false;
    const put: typeof db.put = async (store, key, value) => {
      if (full) throw new DOMException("Full.", "QuotaExceededError");
      return db.put(store, key, value);
    };
    const { store } = await w.ready({ ...db, put });
    full = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await change(store);
    await store.flush();
    store.deleteGarment("demo-02");
    for (let i = 0; i < 5; i++) {
      w.net.clock += 10 * 60_000;
      await store.flush();
    }
    log.mockRestore();
    expect(w.net.calls.filter((c) => c === call)).toHaveLength(1);
    expect(await w.onServer("demo-02")).toBeUndefined();
    expect(store.getState().pending).toBe(0);
  });

  it("takes the newer copy after a conflict even when it cannot be stored", async () => {
    const w = world();
    const db = memoryDb();
    let full = false;
    const put: typeof db.put = async (store, key, value) => {
      if (full) throw new DOMException("Full.", "QuotaExceededError");
      return db.put(store, key, value);
    };
    const { store } = await w.ready({ ...db, put });
    // Another device got there first.
    await w.server.patchGarment(ID, { favourite: true, version: 1 });
    full = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await store.updateGarment(ID, { name: "New name" });
    await store.flush();
    log.mockRestore();
    expect(await w.onServer(ID)).toMatchObject({ name: "New name", favourite: true, version: 3 });
    expect(store.getState().pending).toBe(0);
  });

  it("sends and syncs again after one failed read of a stored delete", async () => {
    const w = world();
    const db = memoryDb();
    let broken = false;
    const get: typeof db.get = async <T,>(store: Parameters<typeof db.get>[0], key: string) => {
      if (broken && store === "ops") {
        broken = false;
        throw new Error("IDB lost");
      }
      return db.get<T>(store, key);
    };
    const { store } = await w.ready({ ...db, get });
    store.deleteGarment(ID);
    await store.flush();
    w.net.clock += UNDO_MS + 1;
    broken = true;
    await store.flush();
    expect(await w.onServer(ID)).toBeDefined();
    w.net.calls.length = 0;
    await store.sync();
    expect(await w.onServer(ID)).toBeUndefined();
    expect(w.net.calls).toContain("garments");
  });

  it("deletes on the server once the time to undo has passed, even after a restart", async () => {
    const w = world();
    const { store, db } = await w.ready();
    store.deleteGarment(ID);
    await store.flush();
    expect(await w.onServer(ID)).toBeDefined();
    w.net.clock += UNDO_MS + 1;
    const again = w.open(db).store;
    await again.load();
    await again.sync();
    await again.flush();
    expect(await w.onServer(ID)).toBeUndefined();
    expect(await db.get("garments", ID)).toBeUndefined();
    expect(named(again)).toBeUndefined();
  });
});

describe("sign-out and sign-in", () => {
  const stored = async (db: ReturnType<typeof memoryDb>) =>
    (await Promise.all((["garments", "kv", "ops", "uploads"] as const).map((s) => db.all(s)))).flat();

  it("removes all local data, image cookies and tokens", async () => {
    const w = world();
    const { store, db } = await w.ready();
    await w.goOffline(store);
    await store.updateGarment(ID, { name: "Unsent" });
    w.net.online = true;
    await store.signOut();
    expect(w.net.calls).toContain("stopMedia");
    expect(w.auth.signOut).toHaveBeenCalled();
    expect(w.clearDevice).toHaveBeenCalledWith(false);
    expect(await stored(db)).toEqual([]);
    expect(store.getState()).toMatchObject({ session: "signedOut", garments: [], wear: [], pending: 0, synced: false });
    expect(store.getState().me.userId).toBe("");
  });

  it("works without a connection", async () => {
    const w = world();
    const { store, db } = await w.ready();
    await w.goOffline(store);
    await store.signOut();
    expect(await stored(db)).toEqual([]);
    expect(store.getState().session).toBe("signedOut");
  });

  it("lets nothing that was still on its way write afterwards", async () => {
    const w = world();
    const { store, db } = await w.ready();
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    const read = w.server.garments;
    const spy = vi.spyOn(w.server, "garments").mockImplementation(async () => {
      const page = await read();
      await held;
      return page;
    });
    const syncing = store.sync();
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    await store.signOut();
    release();
    await syncing;
    expect(await stored(db)).toEqual([]);
    expect(store.getState().garments).toEqual([]);
  });

  it("never gives a second user what the first one left, nor sends their changes", async () => {
    const w = world();
    const { store, db } = await w.ready();
    await w.goOffline(store);
    await store.updateGarment(ID, { name: "First user's edit" });
    // The first sign-in expires, then someone else signs in.
    w.net.user = null;
    w.net.online = true;
    store.setOnline(true);
    await store.sync();
    expect(store.getState().session).toBe("signedOut");
    w.net.calls.length = 0;
    await store.signIn("other", "password");
    await store.sync();
    expect(w.clearDevice).toHaveBeenCalledWith(true);
    expect(w.net.calls).not.toContain("patchGarment");
    expect(await db.get("kv", "owner")).toBe("other");
    expect(await db.all("ops")).toEqual([]);
  });

  it("keeps changes when the same user signs in again after the sign-in ended", async () => {
    const w = world();
    const { store } = await w.ready();
    w.net.user = null;
    await store.updateGarment(ID, { name: "Kept" });
    await store.flush();
    expect(store.getState().session).toBe("signedOut");
    expect(store.getState().pending).toBe(1);
    await store.signIn("demo", "password");
    await store.sync();
    await store.flush();
    expect((await w.onServer(ID))?.name).toBe("Kept");
    expect(w.clearDevice).not.toHaveBeenCalled();
  });

  it("forgets what another tab signed out of", async () => {
    const w = world();
    let heard: (message: unknown) => void = () => {};
    const { store } = w.open(memoryDb(), { channel: { send: () => {}, listen: (receive) => (heard = receive) } });
    await store.load();
    await store.sync();
    heard("signedOut");
    await vi.waitFor(() => expect(store.getState()).toMatchObject({ session: "signedOut", garments: [] }));
  });
});

describe("a sync that is still reading", () => {
  /** The next call to this read answers with what the server had when it was asked, and only when released. */
  function late<N extends "wear" | "garments">(w: ReturnType<typeof world>, name: N) {
    const read = w.server[name] as (arg?: string) => Promise<unknown>;
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    const spy = vi.spyOn(w.server, name).mockImplementationOnce((async (arg?: string) => {
      const old = await read(arg);
      await held;
      return old;
    }) as never);
    return { spy, release: () => release() };
  }

  it("does not take back what was changed and sent meanwhile", async () => {
    const w = world();
    await w.server.patchMe({ onboarded: false });
    const { store, db } = await w.ready();
    const slow = late(w, "wear");
    const syncing = store.sync();
    await vi.waitFor(() => expect(slow.spy).toHaveBeenCalled());
    await store.wearToday(["demo-01"], "2026-12-30");
    await store.mark("demo-01+demo-33", { opinion: "liked" });
    await store.setStyle("smart-casual");
    await store.finishOnboarding();
    await store.flush();
    expect(store.getState().pending).toBe(0);
    slow.release();
    await syncing;
    expect(store.getState().wear).toEqual([{ day: "2026-12-30", pieceIds: ["demo-01"] }]);
    expect(store.getState().marks.liked).toEqual(["demo-01+demo-33"]);
    expect(store.getState().me).toMatchObject({ style: "smart-casual", onboarded: true });
    expect(await db.get("kv", "wear")).toEqual([{ day: "2026-12-30", pieceIds: ["demo-01"] }]);
    expect(await db.get("kv", "marks")).toMatchObject({ liked: ["demo-01+demo-33"] });
    expect(await db.get("kv", "me")).toMatchObject({ style: "smart-casual", onboarded: true });
  });

  it("does not bring back a piece deleted meanwhile", async () => {
    const w = world();
    const { store, db } = await w.ready();
    await w.server.patchGarment(ID, { version: 1, favourite: true });
    const slow = late(w, "garments");
    const syncing = store.sync();
    await vi.waitFor(() => expect(slow.spy).toHaveBeenCalled());
    store.deleteGarment(ID);
    w.net.clock += UNDO_MS + 1;
    await store.flush();
    expect(await w.onServer(ID)).toBeUndefined();
    slow.release();
    await syncing;
    expect(named(store)).toBeUndefined();
    expect(await db.get("garments", ID)).toBeUndefined();
  });
});

describe("polling", () => {
  afterEach(() => void vi.useRealTimers());

  /** The app on screen with one photo that did not upload, left alone for 20 seconds. */
  async function idle(prepare: (w: ReturnType<typeof world>, db: ReturnType<typeof memoryDb>) => Promise<void>) {
    const w = world();
    const { db } = await w.ready();
    await prepare(w, db);
    const { store } = w.open(db, { visible: () => true });
    vi.useFakeTimers();
    await store.load();
    await vi.advanceTimersByTimeAsync(10_000);
    // It has opened and read the server, so silence afterwards means it has stopped asking.
    expect(w.net.calls).toContain("garments");
    w.net.calls.length = 0;
    await vi.advanceTimersByTimeAsync(20_000);
    return w.net.calls;
  }
  const waitingFor = (w: ReturnType<typeof world>, id: string) =>
    w.server.register([{ id, sides: [{ side: "front", sha256: id, bytes: 1, contentType: "image/jpeg" }] }]);

  it("starts again after Try again, so the result is seen", async () => {
    const w = world();
    const { db } = await w.ready();
    const { store } = w.open(db, { visible: () => true });
    vi.useFakeTimers();
    await store.load();
    await vi.advanceTimersByTimeAsync(10_000);
    const failed = store.getState().garments.find((g) => g.status === "failed")!;
    await store.retryGarment(failed.id);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(named(store, failed.id)!.status).toBe("review");
  });

  it("goes on while something is being processed", async () => {
    expect((await idle(async (w) => void (await waitingFor(w, "new")))).length).toBeGreaterThan(8);
  });

  it("stops when the only unfinished piece is one whose upload failed", async () => {
    const calls = await idle(async (w, db) => {
      await waitingFor(w, "stuck");
      await db.put("uploads", "stuck", {
        id: "stuck", created: 1, registered: true, asked: true, state: "failed", attempts: 8, nextAt: 0, sides: [{ side: "front", sent: false }],
      });
    });
    expect(calls).toEqual([]);
  });

  it("stops for a piece whose photo has not arrived for longer than the server waits", async () => {
    const calls = await idle(async (w) => {
      await waitingFor(w, "elsewhere");
      w.net.clock += 16 * 60_000;
    });
    expect(calls).toEqual([]);
  });
});
