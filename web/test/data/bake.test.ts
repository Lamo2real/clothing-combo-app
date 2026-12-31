import { describe, expect, it, vi } from "vitest";
import { bakeGarment, type Baker } from "../../src/data/bake";
import type { Api } from "../../src/data/http";
import { demoWardrobe } from "../../src/data/mock/wardrobe";

function setup(confidence: number) {
  const garment = { ...demoWardrobe(0)[0]!, status: "review" as const };
  const baker: Baker = {
    templateFor: () => "tee",
    image: async () => ({ close: () => {} }) as ImageBitmap,
    colour: async () => "#ffffff",
    guess: vi.fn(async () => ({ confidence, landmarks: { collar: { x: 0.5, y: 0.1 } } })),
    bake: vi.fn(async () => ({ atlas: new Blob(["a"]), thumb: new Blob(["t"]), hex: "#ffffff" })),
  };
  const api = {
    bake: vi.fn(async () => ({ bakeId: "b1", atlas: {}, thumb: {} })),
    postFile: vi.fn(async () => {}),
    baked: vi.fn(async () => ({ ...garment, status: "ready" })),
  };
  return { garment, baker, api, run: (points?: Parameters<typeof bakeGarment>[3]) => bakeGarment(api as unknown as Api, baker, garment, points) };
}

describe("baking", () => {
  it("bakes by itself when the points are certain", async () => {
    const s = setup(0.7);
    expect(await s.run()).toMatchObject({ status: "ready" });
    expect(s.api.postFile).toHaveBeenCalledTimes(2);
    expect(s.api.baked).toHaveBeenCalledWith(s.garment.id, { bakeId: "b1", landmarks: { front: { collar: { x: 0.5, y: 0.1 } } }, hex: "#ffffff" });
  });

  it("leaves an uncertain garment for the user", async () => {
    const s = setup(0.69);
    expect(await s.run()).toBe("check");
    expect(s.baker.bake).not.toHaveBeenCalled();
    expect(s.api.bake).not.toHaveBeenCalled();
  });

  it("leaves an item with a problem for the user, however sure the baker is", async () => {
    const s = setup(1);
    s.garment.problem = "This does not look like clothing.";
    expect(await s.run()).toBe("check");
    expect(s.baker.guess).not.toHaveBeenCalled();
    expect(s.api.baked).not.toHaveBeenCalled();
    // Once the user has seen it and confirmed the points, it is baked.
    expect(await s.run({ front: { collar: { x: 0.4, y: 0.2 } } })).toMatchObject({ status: "ready" });
  });

  it("asks about a colour the palette has nothing close to, once", async () => {
    const s = setup(1);
    s.garment.hex = "#ff00ff";
    expect(await s.run()).toBe("check");
    expect(s.baker.bake).not.toHaveBeenCalled();
    expect(await s.run({ front: { collar: { x: 0.4, y: 0.2 } } })).toMatchObject({ status: "ready" });
    // A colour the user chose is not asked about again.
    s.garment.edited = ["hex"];
    expect(await s.run()).toMatchObject({ status: "ready" });
  });

  it("does not ask about the colour again when a finished item gets a new shape", async () => {
    const s = setup(1);
    // Confirmed "as photographed": finished, and the colour was never typed in.
    Object.assign(s.garment, { status: "ready", hex: "#ff00ff" });
    expect(await s.run()).toMatchObject({ status: "ready" });
  });

  it("does not put an older photo's points on a new one", async () => {
    const s = setup(0.9);
    s.garment.landmarks = { front: { collar: { x: 0.9, y: 0.9 } } };
    await s.run();
    expect(s.api.baked).toHaveBeenCalledWith(s.garment.id, expect.objectContaining({ landmarks: { front: { collar: { x: 0.5, y: 0.1 } } } }));
  });

  it("uses the points the user confirmed", async () => {
    const s = setup(0);
    await s.run({ front: { collar: { x: 0.4, y: 0.2 } } });
    expect(s.baker.guess).not.toHaveBeenCalled();
    expect(s.api.baked).toHaveBeenCalled();
  });
});
