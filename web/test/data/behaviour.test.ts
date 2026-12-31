// @vitest-environment jsdom
// Failed uploads, replaced photos, bulk changes, marks, drafts, baking and two tabs.
import { describe, expect, it, vi } from "vitest";
import type { Baker } from "../../src/data/bake";
import { memoryDb } from "../../src/data/db";
import { Failure } from "../../src/data/http";
import type { Store } from "../../src/data/store";
import { world } from "./world";

const photo = (text: string) => new Blob([text], { type: "image/jpeg" });
const named = (store: Store, id: string) => store.getState().garments.find((g) => g.id === id);
const upload = (store: Store, id: string) => store.getState().uploads.find((u) => u.id === id);
const OUTFIT = { key: "demo-01+demo-33", pieceIds: ["demo-01", "demo-33"], score: 100, reason: "" };

/** The mock server answers to any name, so the upload queue gets the plain object it needs. */
function app(extra: Parameters<ReturnType<typeof world>["open"]>[1] = {}) {
  const w = world();
  const real = w.server;
  const net = { refusePosts: false, calls: [] as string[] };
  const api = Object.fromEntries(Object.entries(real).map(([name, call]) => [name, async (...args: unknown[]) => {
    net.calls.push(name);
    if (name === "postFile" && net.refusePosts) throw new Failure(400, "upload", "The photo could not be uploaded.");
    return (call as (...a: unknown[]) => unknown)(...args);
  }])) as unknown as typeof real;
  const { store, db } = w.open(memoryDb(), { backend: async () => ({ api, auth: w.auth }), ...extra });
  const start = async () => {
    await store.load();
    await store.sync();
    await store.flush();
    net.calls.length = 0;
  };
  return { w, store, db, net, api, start };
}

describe("removing a failed upload", () => {
  it("also removes the empty item the server holds, so the photo can be added again", async () => {
    const a = app();
    await a.start();
    a.net.refusePosts = true;
    const [id] = await a.store.addPhotos([{ front: photo("jeans") }]);
    await vi.waitFor(() => expect(upload(a.store, id!)?.state).toBe("failed"));
    // No sync has run, so this phone has never seen the item.
    expect(named(a.store, id!)).toBeUndefined();
    expect(await a.w.onServer(id!)).toMatchObject({ status: "queued" });
    await a.store.removeUpload(id!);
    await a.store.flush();
    expect(await a.w.onServer(id!)).toBeUndefined();
  });

  it("never takes an existing item with it", async () => {
    const a = app();
    await a.start();
    a.net.refusePosts = true;
    await a.store.replacePhotos("demo-01", { front: photo("new tee") });
    await vi.waitFor(() => expect(upload(a.store, "demo-01")?.state).toBe("failed"));
    await a.store.removeUpload("demo-01");
    await a.store.flush();
    expect(await a.w.onServer("demo-01")).toBeTruthy();
    expect(a.net.calls).not.toContain("remove");
    // The server is told, so it stops waiting for the photo.
    expect(a.net.calls).toContain("dropUploads");
  });

  it("tells the server later when the retake is removed offline", async () => {
    const a = app();
    await a.start();
    a.net.refusePosts = true;
    await a.store.replacePhotos("demo-01", { front: photo("new tee") });
    await vi.waitFor(() => expect(upload(a.store, "demo-01")?.state).toBe("failed"));
    await a.w.goOffline(a.store);
    await a.store.removeUpload("demo-01");
    expect(a.net.calls).not.toContain("dropUploads");
    a.net.refusePosts = false;
    await a.w.goOnline(a.store);
    expect(await a.w.onServer("demo-01")).toMatchObject({ status: "ready" });
  });
});

describe("replacing photos", () => {
  it("keeps the item, its favourite and its history", async () => {
    const a = app();
    await a.start();
    await a.store.updateGarment("demo-01", { favourite: true });
    await a.store.wearToday(["demo-01"], "2026-12-30");
    await a.store.flush();
    const before = a.store.getState().garments.length;
    await a.store.replacePhotos("demo-01", { front: photo("new tee") });
    await vi.waitFor(() => expect(a.net.calls).toContain("postFile"));
    await a.store.sync();
    expect(a.net.calls).toContain("signUploads");
    expect(a.net.calls).not.toContain("register");
    expect(a.store.getState().garments).toHaveLength(before);
    expect(named(a.store, "demo-01")).toMatchObject({ favourite: true, status: expect.stringMatching(/processing|review/) });
    expect(a.store.getState().wear).toContainEqual({ day: "2026-12-30", pieceIds: ["demo-01"] });
  });

  it("says so for an item that is gone", async () => {
    const a = app();
    await a.start();
    await expect(a.store.replacePhotos("nothing", { front: photo("x") })).rejects.toThrow("gone");
  });
});

describe("many items at once", () => {
  const ids = (store: Store) => store.getState().garments.map((g) => g.id);

  it("changes and deletes hundreds with one redraw each, and Undo brings them back", async () => {
    const a = app();
    for (let i = 0; i < 500; i++) {
      const id = `many-${i}`;
      await a.w.server.register([{ id, sides: [{ side: "front", sha256: id, bytes: 1, contentType: "image/jpeg" }] }]);
    }
    await a.start();
    await a.w.goOffline(a.store);
    const all = ids(a.store).filter((id) => id.startsWith("many-"));
    expect(all).toHaveLength(500);
    let drawn = 0;
    a.store.subscribe(() => drawn++);

    await a.store.updateGarments(all, { unavailable: true });
    expect(drawn).toBe(1);
    expect(a.store.getState().garments.filter((g) => g.unavailable)).toHaveLength(500);
    expect(a.store.getState().pending).toBe(500);

    drawn = 0;
    const undo = a.store.deleteGarments(all);
    expect(drawn).toBe(1);
    expect(ids(a.store).filter((id) => id.startsWith("many-"))).toHaveLength(0);
    drawn = 0;
    expect(await undo()).toBe(true);
    expect(drawn).toBe(1);
    expect(ids(a.store).filter((id) => id.startsWith("many-"))).toHaveLength(500);
  });
});

describe("marks", () => {
  it("keeps a save through a like, a dislike and clearing them", async () => {
    const a = app();
    await a.start();
    await a.w.goOffline(a.store);
    const marks = () => a.store.getState().marks;
    await a.store.mark(OUTFIT.key, { opinion: "liked" });
    await a.store.mark(OUTFIT.key, { saved: true, outfit: OUTFIT });
    expect(marks()).toMatchObject({ liked: [OUTFIT.key], disliked: [], saved: [OUTFIT] });
    await a.store.mark(OUTFIT.key, { opinion: "disliked" });
    expect(marks()).toMatchObject({ liked: [], disliked: [OUTFIT.key], saved: [OUTFIT] });
    // Both changes made offline reach the server, folded into one.
    await a.w.goOnline(a.store);
    expect(await a.w.server.marks()).toMatchObject({ liked: [], disliked: [OUTFIT.key], saved: [OUTFIT] });
    await a.store.mark(OUTFIT.key, { opinion: null });
    await a.store.mark(OUTFIT.key, { saved: false });
    await a.store.flush();
    expect(await a.w.server.marks()).toEqual({ liked: [], disliked: [], saved: [] });
  });
});

describe("drafts", () => {
  it("are kept on the device and removed by signing out", async () => {
    const a = app();
    await a.start();
    await a.store.drafts.put("kv", "capture.shot.1", { name: "a.jpg" });
    expect(await a.store.drafts.get("kv", "capture.shot.1")).toEqual({ name: "a.jpg" });
    await a.store.signOut();
    expect(await a.db.all("kv")).toEqual([]);
    await a.store.drafts.put("kv", "capture.shot.2", { name: "late.jpg" });
    expect(await a.db.all("kv")).toEqual([]);
  });
});

describe("baking by itself", () => {
  const sure = () => ({
    templateFor: () => "tee", image: async () => ({ close: () => {} }), colour: async () => "#ffffff",
    guess: vi.fn(async () => ({ confidence: 0.9, landmarks: {} })),
    bake: vi.fn(async () => ({ atlas: photo("a"), thumb: photo("t"), hex: "#ffffff" })),
  }) as unknown as Baker;

  it("finishes an item without a problem and leaves one with a problem", async () => {
    const baker = sure();
    const a = app({ baker: async () => baker });
    await a.w.server.patchGarment("demo-01", { version: 1, name: "Plain one" });
    const s = await a.w.server.garments();
    expect(s.garments.find((g) => g.id === "demo-15")).toMatchObject({ status: "review", problem: expect.any(String) });
    await a.start();
    // demo-01 goes through a new photo, which the tagger finishes without a problem.
    await a.store.replacePhotos("demo-01", { front: photo("plain") });
    await vi.waitFor(() => expect(a.net.calls).toContain("postFile"));
    await new Promise((r) => setTimeout(r, 2600));
    await a.store.sync();
    await vi.waitFor(() => expect(named(a.store, "demo-01")?.status).toBe("ready"));
    expect(named(a.store, "demo-15")?.status).toBe("review");
    expect(baker.bake).toHaveBeenCalledTimes(1);
  }, 10_000);

  it("says once when the baker cannot be loaded", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const a = app({ baker: async () => Promise.reject(new Error("no module")) });
    const [first] = (await a.w.server.garments()).garments;
    await a.w.server.signUploads(first!.id, []);
    const notices: string[] = [];
    a.store.onNotice((m) => notices.push(m));
    await a.w.server.register([{ id: "waiting", sides: [{ side: "front", sha256: "w", bytes: 1, contentType: "image/jpeg" }] }]);
    await a.w.server.postFile({ url: "mock:waiting/front", fields: {}, expiresAt: "" }, photo("w"));
    await new Promise((r) => setTimeout(r, 2600));
    await a.start();
    await a.store.sync();
    await vi.waitFor(() => expect(notices).toHaveLength(1));
    expect(notices[0]).toContain("Check these");
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
  }, 10_000);
});

describe("two tabs", () => {
  /** A channel as BroadcastChannel behaves: everyone but the sender hears. */
  function channel() {
    const tabs: ((m: unknown) => void)[] = [];
    return () => {
      let mine: (m: unknown) => void = () => {};
      return {
        send: (m: unknown) => tabs.filter((t) => t !== mine).forEach((t) => t(m)),
        listen: (receive: (m: unknown) => void) => void tabs.push((mine = receive)),
      };
    };
  }

  async function pair(connected: boolean) {
    const w = world();
    const join = channel();
    const db = memoryDb();
    const tab = () => w.open(db, connected ? { channel: join() } : {}).store;
    const one = tab();
    await one.load();
    await one.sync();
    const two = tab();
    await two.load();
    await two.sync();
    await w.goOffline(one);
    two.setOnline(false);
    await two.updateGarment("demo-01", { name: "First user's edit" });
    w.net.online = true;
    // The first sign-in ends, and someone else signs in on the first tab.
    w.net.user = null;
    one.setOnline(true);
    await one.sync();
    w.net.calls.length = 0;
    return { w, db, one, two };
  }

  it("clears the other tab and stops its changes when someone else signs in", async () => {
    const t = await pair(true);
    await t.one.signIn("other", "password");
    await vi.waitFor(() => expect(t.two.getState()).toMatchObject({ pending: 0, session: "signedIn", synced: true }));
    t.two.setOnline(true);
    await t.two.sync();
    await t.two.flush();
    expect(t.w.net.calls).not.toContain("patchGarment");
    expect(await t.db.all("ops")).toEqual([]);
    expect(await t.db.get("kv", "owner")).toBe("other");
  });

  it("sends nothing with another person's sign-in even if no message arrives", async () => {
    const w = world();
    const { store, db } = await w.ready();
    await w.goOffline(store);
    await store.updateGarment("demo-01", { name: "First user's edit" });
    w.net.calls.length = 0;
    // Another tab has put someone else's tokens in the shared storage.
    w.net.user = "other";
    await w.goOnline(store);
    await vi.waitFor(() => expect(store.getState()).toMatchObject({ pending: 0, synced: true }));
    expect(w.net.calls).not.toContain("patchGarment");
    expect(w.clearDevice).toHaveBeenCalledWith(true);
    expect(await db.all("ops")).toEqual([]);
    expect(await db.get("kv", "owner")).toBe("other");
  });
});
