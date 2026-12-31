import { describe, expect, it, vi } from "vitest";
import type { NewPhotos } from "../../src/data/store";
import { createDrafts, nextSide, type DraftDeps, type Shot } from "../../src/screens/capture/drafts";
import { plainDb } from "./plain-db";

const file = (name: string, seconds: number, body = name) => new File([body], name, { lastModified: seconds * 1000 });
const read: DraftDeps["read"] = async (_blob, name, modified) =>
  name.startsWith("bad") ? { problem: "This file could not be read." } : { thumb: new Blob(["t"]), time: modified };

function setup(extra: Partial<DraftDeps> = {}) {
  const db = plainDb();
  const sent: NewPhotos[] = [];
  const handOver = vi.fn(async (photos: NewPhotos[]) => void sent.push(...photos));
  /** A new one on the same database is the app opened again. */
  const open = async () => {
    const drafts = createDrafts({ db, read, handOver, ...extra });
    await drafts.load();
    return drafts;
  };
  return { db, sent, handOver, open };
}

const shot = (id: string): Shot => ({ id, blob: new Blob([id]), thumb: new Blob(["t"]), name: `${id}.jpg`, time: 0 });

describe("import under review", () => {
  it("pairs, reports what could not be used, leaves repeats out and survives a restart", async () => {
    const w = setup();
    const drafts = await w.open();
    const a = file("a.jpg", 0);
    await drafts.importFiles([file("c.jpg", 60), a, a, file("bad.jpg", 1), file("b.jpg", 5), file("d.jpg", 65)]);
    expect(drafts.getState().items).toHaveLength(2);
    expect(drafts.getState().refused).toEqual([{ name: "bad.jpg", problem: "This file could not be read." }]);
    expect(drafts.getState().notice).toBe("One repeated photo was left out.");
    await drafts.settled();

    const again = await w.open();
    const names = again.getState().items.map((i) => [i.front, i.back].map((id) => again.getState().shots[id!]?.name).join("+"));
    expect(names).toEqual(["a.jpg+b.jpg", "c.jpg+d.jpg"]);
    expect(w.handOver).not.toHaveBeenCalled();
  });

  it("says how many photos were not read when the app closed half way", async () => {
    let release = () => {};
    const slow: DraftDeps["read"] = (blob, name, modified) =>
      name === "a.jpg" ? read(blob, name, modified) : new Promise((resolve) => (release = () => resolve({ problem: "late" })));
    const w = setup({ read: slow });
    const drafts = await w.open();
    void drafts.importFiles([file("a.jpg", 0), file("b.jpg", 1)]);
    await vi.waitFor(() => expect(drafts.getState().reading?.done).toBe(1));
    await drafts.settled();
    const again = await w.open();
    expect(again.getState().notice).toBe("1 photo was not read before the app closed. Choose it again.");
    expect(again.getState().items).toHaveLength(1);
    release();
  });

  it("hands items to the queue in slices and drops their stored copies", async () => {
    const w = setup();
    const drafts = await w.open();
    await drafts.importFiles(Array.from({ length: 60 }, (_, i) => file(`${i}.jpg`, i * 100)));
    drafts.setSingle(true);
    expect(await drafts.add(55)).toBe(55);
    expect(w.handOver.mock.calls.map((c) => c[0].length)).toEqual([25, 25, 5]);
    await drafts.settled();
    expect(drafts.getState().items).toHaveLength(5);
    expect(w.db.keys("kv").filter((k) => k.startsWith("capture.shot."))).toHaveLength(5);
  });

  it("keeps the photos when the queue cannot take them", async () => {
    const w = setup({ handOver: () => Promise.reject(new Error("chunk")) });
    const drafts = await w.open();
    await drafts.importFiles([file("a.jpg", 0)]);
    expect(await drafts.add(1)).toBe(0);
    expect(drafts.getState()).toMatchObject({ adding: false, notice: "The upload could not start. Your photos are kept here." });
    expect(drafts.getState().items).toHaveLength(1);
  });

  it("keeps only what the queue did not take, so adding again repeats nothing", async () => {
    const taken: NewPhotos[] = [];
    let room = 2;
    const w = setup({
      handOver: async (photos) => {
        const fit = photos.slice(0, room);
        taken.push(...fit);
        room -= fit.length;
        if (fit.length < photos.length) throw Object.assign(new Error("full"), { stored: fit.length });
      },
    });
    const drafts = await w.open();
    await drafts.importFiles([0, 1, 2, 3, 4].map((i) => file(`${i}.jpg`, i * 100)));
    drafts.setSingle(true);
    expect(await drafts.add(5)).toBe(2);
    expect(drafts.getState()).toMatchObject({ adding: false, notice: "Not all of the photos could be added. The rest are kept here." });
    expect(drafts.getState().items).toHaveLength(3);
    room = 10;
    expect(await drafts.add(3)).toBe(3);
    expect(await Promise.all(taken.map((p) => p.front.text()))).toEqual(["0.jpg", "1.jpg", "2.jpg", "3.jpg", "4.jpg"]);
    await drafts.settled();
    expect((await w.open()).getState().items).toEqual([]);
  });

  it("brings back a removed item with its photo", async () => {
    const w = setup();
    const drafts = await w.open();
    await drafts.importFiles([file("a.jpg", 0)]);
    const items = drafts.getState().items;
    drafts.setItems([]);
    drafts.setItems(items);
    await drafts.settled();
    expect((await w.open()).getState().items).toEqual(items);
  });

  it("writes nothing after it is let go", async () => {
    const w = setup();
    const drafts = await w.open();
    const done = drafts.importFiles([file("a.jpg", 0), file("b.jpg", 1)]);
    drafts.drop();
    await w.db.wipe();
    await done;
    await drafts.settled();
    expect(w.db.keys("kv")).toEqual([]);
    expect(drafts.getState().items).toEqual([]);
  });
});

describe("camera tray", () => {
  it("goes front, back, next item, with a side only for shoes", async () => {
    const drafts = await setup().open();
    const step = () => nextSide(drafts.getState().camera);
    expect(step()).toBe("front");
    await drafts.shoot(shot("1"));
    expect(step()).toBe("back");
    await drafts.shoot(shot("2"));
    expect(step()).toBe("front");
    await drafts.setKind("shoes");
    await drafts.shoot(shot("3"));
    await drafts.skip();
    expect(step()).toBe("side");
    await drafts.shoot(shot("4"));
    expect(drafts.getState().camera.held.map((h) => [h.front.id, h.back?.id, h.side?.id])).toEqual([["1", "2", undefined], ["3", undefined, "4"]]);
  });

  it("keeps the last three back for retakes and sends older ones", async () => {
    const w = setup();
    const drafts = await w.open();
    for (const id of ["a", "b", "c", "d"]) {
      await drafts.shoot(shot(id));
      await drafts.skip();
    }
    await drafts.settled();
    expect(w.sent).toHaveLength(1);
    const { held } = drafts.getState().camera;
    drafts.retake(held[0]!.id, "front", shot("b2"));
    drafts.removeHeld(held[1]!.id);
    await drafts.done();
    expect(await Promise.all(w.sent.map((p) => p.front.text()))).toEqual(["a", "b2", "d"]);
    expect(drafts.getState().camera.held).toEqual([]);
  });

  it("remembers a half-done item and the tray across a restart", async () => {
    const w = setup();
    const drafts = await w.open();
    await drafts.shoot(shot("a"));
    await drafts.skip();
    await drafts.shoot(shot("b"));
    await drafts.settled();
    const again = await w.open();
    expect(again.getState().camera.held).toHaveLength(1);
    expect(nextSide(again.getState().camera)).toBe("back");
    await again.sendHeld();
    expect(w.sent).toHaveLength(1);
    expect(nextSide(again.getState().camera)).toBe("back");
    await again.done();
    expect(w.sent).toHaveLength(2);
  });
});
