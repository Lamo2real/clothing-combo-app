import { afterEach, describe, expect, it, vi } from "vitest";
import { memoryDb, type Db } from "../../src/data/db";
import { Failure, type Api } from "../../src/data/http";
import { createUploads, type UploadRecord, type UploadView, type Uploads } from "../../src/data/uploads";
import { backoff, ulid } from "../../src/data/util";

const photo = (text = "photo") => new Blob([text], { type: "image/jpeg" });

function fakeServer() {
  const server = {
    online: true,
    now: 1_000_000,
    registered: [] as string[][],
    posted: [] as string[],
    signed: 0,
    refuse: null as Failure | null,
    lifetime: 600_000,
  };
  const post = (id: string, side: string) => ({ url: `${id}/${side}`, fields: {}, expiresAt: new Date(server.now + server.lifetime).toISOString() });
  const api = {
    async register(garments: { id: string; sides: { side: "front" }[] }[]) {
      if (!server.online) throw new Failure(0, "offline", "No connection.");
      server.registered.push(garments.map((g) => g.id));
      return { results: garments.map((g) => ({ id: g.id, ok: true as const, uploads: g.sides.map((s) => ({ side: s.side, post: post(g.id, s.side) })) })) };
    },
    async signUploads(id: string, sides: { side: "front" }[]) {
      server.signed++;
      return { uploads: sides.map((s) => ({ side: s.side, post: post(id, s.side) })) };
    },
    async postFile(target: { url: string }) {
      if (!server.online) throw new Failure(0, "offline", "No connection.");
      if (server.refuse) throw server.refuse;
      server.posted.push(target.url);
    },
  };
  return { server, api: api as unknown as Api };
}

const running: Uploads[] = [];
async function queue(db: Db, fake: ReturnType<typeof fakeServer>) {
  let list: UploadView[] = [];
  const sent = vi.fn();
  const uploads = await createUploads({
    db,
    api: async () => fake.api,
    resize: async (blob) => ({ blob, sha256: `hash-${await blob.text()}` }),
    online: () => fake.server.online,
    now: () => fake.server.now,
    changed: (next) => (list = next),
    sent,
  });
  running.push(uploads);
  return { uploads, sent, list: () => list };
}
afterEach(() => running.splice(0).forEach((u) => u.stop()));

describe("upload queue", () => {
  it("registers, uploads every side and forgets the photo once it is on the server", async () => {
    const db = memoryDb(), fake = fakeServer();
    const q = await queue(db, fake);
    const [id] = await q.uploads.add([{ front: photo("a"), back: photo("b") }]);
    await q.uploads.run();
    expect(fake.server.posted).toEqual([`${id}/front`, `${id}/back`]);
    expect(q.sent).toHaveBeenCalled();
    expect(q.list()[0]).toMatchObject({ state: "sent", progress: 1, preview: undefined });
    await q.uploads.seen(new Set([id!]));
    expect(q.list()).toEqual([]);
    expect(await db.all("uploads")).toEqual([]);
  });

  it("registers many photos 25 at a time", async () => {
    const fake = fakeServer();
    const q = await queue(memoryDb(), fake);
    await q.uploads.add(Array.from({ length: 60 }, (_, i) => ({ front: photo(String(i)) })));
    await q.uploads.run();
    await q.uploads.run();
    expect(fake.server.registered.flat()).toHaveLength(60);
    expect(Math.max(...fake.server.registered.map((b) => b.length))).toBeLessThanOrEqual(25);
    expect(fake.server.posted).toHaveLength(60);
  });

  it("carries on after the app is closed, without registering twice", async () => {
    const db = memoryDb(), fake = fakeServer();
    const first = await queue(db, fake);
    fake.server.refuse = new Failure(500, "upload", "Busy.");
    await first.uploads.add([{ front: photo() }]);
    await first.uploads.run();
    first.uploads.stop();
    expect((await db.all<UploadRecord>("uploads"))[0]).toMatchObject({ registered: true, state: "open", attempts: 1 });

    fake.server.refuse = null;
    fake.server.now += 120_000;
    const second = await queue(db, fake);
    await second.uploads.run();
    expect(fake.server.registered).toHaveLength(1);
    expect(fake.server.posted).toHaveLength(1);
    expect(second.list()[0]?.state).toBe("sent");
  });

  it("asks for a new link when the old one has expired", async () => {
    const db = memoryDb(), fake = fakeServer();
    fake.server.lifetime = 1000;
    const q = await queue(db, fake);
    await q.uploads.add([{ front: photo() }]);
    await q.uploads.run();
    expect(fake.server.signed).toBe(1);
    expect(fake.server.posted).toHaveLength(1);
  });

  it("waits without counting tries while offline", async () => {
    const db = memoryDb(), fake = fakeServer();
    fake.server.online = false;
    const q = await queue(db, fake);
    await q.uploads.add([{ front: photo() }]);
    await q.uploads.run();
    expect((await db.all<UploadRecord>("uploads"))[0]).toMatchObject({ attempts: 0, registered: false });
    fake.server.online = true;
    await q.uploads.run();
    expect(fake.server.posted).toHaveLength(1);
  });

  it("gives up after several tries and can be retried", async () => {
    const db = memoryDb(), fake = fakeServer();
    fake.server.refuse = new Failure(500, "upload", "Busy.");
    const q = await queue(db, fake);
    const [id] = await q.uploads.add([{ front: photo() }]);
    for (let i = 0; i < 8; i++) {
      await q.uploads.run();
      fake.server.now += 120_000;
    }
    expect(q.list()[0]).toMatchObject({ state: "failed", problem: expect.stringContaining("Could not upload") });
    fake.server.refuse = null;
    await q.uploads.retry(id!);
    await q.uploads.run();
    expect(q.list()[0]?.state).toBe("sent");
  });

  it("does not give up on a whole queue after two minutes of a failing server", async () => {
    const fake = fakeServer();
    fake.api.register = async () => {
      throw new Failure(503, "busy", "Busy.");
    };
    const q = await queue(memoryDb(), fake);
    await q.uploads.add(Array.from({ length: 30 }, (_, i) => ({ front: photo(String(i)) })));
    for (let second = 0; second < 180; second++) {
      await q.uploads.run();
      fake.server.now += 1000;
    }
    expect(q.list().filter((u) => u.state === "failed")).toEqual([]);
  });

  it("does not report a photo as stored once it has been stopped", async () => {
    const db = memoryDb();
    let stop = () => {};
    // The sign-in ends just as the first photo is written.
    const q = await queue({ ...db, put: async (store, key, value) => (await db.put(store, key, value), stop()) }, fakeServer());
    stop = () => q.uploads.stop();
    await expect(q.uploads.add(["a", "b", "c"].map((t) => ({ front: photo(t) })))).rejects.toMatchObject({ stored: 1 });
    await expect(q.uploads.replace("item", { front: photo("d") })).rejects.toThrow();
    expect(await db.all("uploads")).toHaveLength(1);
  });

  it("sends what was stored when the device fills up, and nothing else", async () => {
    const real = memoryDb(), fake = fakeServer();
    let room = 3;
    const db: Db = {
      ...real,
      async put(store, key, value) {
        const known = await real.get(store, key);
        if (!known && room-- <= 0) throw new DOMException("Full.", "QuotaExceededError");
        await real.put(store, key, value);
      },
    };
    const q = await queue(db, fake);
    await expect(q.uploads.add(Array.from({ length: 10 }, (_, i) => ({ front: photo(String(i)) })))).rejects.toMatchObject({ stored: 3 });
    await vi.waitFor(() => expect(q.sent).toHaveBeenCalledTimes(3));
    await q.uploads.run();
    expect(fake.server.posted).toHaveLength(3);
    expect(q.list()).toHaveLength(3);
  });

  it("does not send new photos it has said it could not save", async () => {
    const real = memoryDb(), fake = fakeServer();
    let full = true;
    const db: Db = {
      ...real,
      async put(store, key, value) {
        if (full) throw new DOMException("Full.", "QuotaExceededError");
        await real.put(store, key, value);
      },
    };
    const q = await queue(db, fake);
    await expect(q.uploads.replace("demo-01", { front: photo() })).rejects.toThrow("Full.");
    // Space has been freed since.
    full = false;
    await q.uploads.run();
    expect(fake.server.posted).toEqual([]);
    expect(q.list()).toEqual([]);
  });

  it("reports a duplicate and does not upload it", async () => {
    const fake = fakeServer();
    fake.api.register = async (garments) => ({
      results: garments.map((g) => ({ id: g.id, ok: false as const, code: "duplicate" as const, duplicateOf: "other", message: "Already in your wardrobe." })),
    });
    const q = await queue(memoryDb(), fake);
    await q.uploads.add([{ front: photo() }]);
    await q.uploads.run();
    expect(q.list()[0]).toMatchObject({ state: "duplicate", duplicateOf: "other" });
    expect(fake.server.posted).toEqual([]);
  });
});

describe("ids and backoff", () => {
  it("makes sortable 26-character ids", () => {
    expect(ulid()).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(ulid(1) < ulid(2)).toBe(true);
  });
  it("waits longer each time, at most a minute", () => {
    expect(backoff(1, 1)).toBe(1000);
    expect(backoff(4, 0)).toBe(4000);
    expect(backoff(30, 1)).toBe(60_000);
  });
});
