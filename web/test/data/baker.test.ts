// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { loadBaker, type BakeModule } from "../../src/data/baker";

const module = () => ({
  guessLandmarks: vi.fn(async () => ({ confidence: 1, landmarks: {} })),
  bakeGarment: vi.fn(async () => ({ atlas: new Blob(), thumb: new Blob(), hex: "#000000" })),
  dominantColour: vi.fn(async () => "#123456"),
}) satisfies BakeModule;

describe("the baker", () => {
  it("is called by the contract's names and argument order", async () => {
    const bake = module();
    const baker = await loadBaker(async () => bake);
    const image = {} as ImageBitmap;
    await baker.guess(image, "tee", "back");
    expect(bake.guessLandmarks).toHaveBeenCalledWith("tee", "back", image);
    expect(await baker.colour(image)).toBe("#123456");
    await baker.bake({} as never);
    expect(bake.bakeGarment).toHaveBeenCalled();
  });

  it("is reported when it is missing or incomplete", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(loadBaker(async () => ({ guessLandmarks: module().guessLandmarks }))).rejects.toThrow("cannot be done on this device yet");
    await expect(loadBaker(async () => Promise.reject(new Error("chunk")))).rejects.toThrow("cannot be done");
    expect(said).toHaveBeenCalledTimes(2);
    said.mockRestore();
  });
});
