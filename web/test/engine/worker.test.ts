import { describe, expect, it } from "vitest";
import { createOutfitSession } from "../../src/engine";
import { createEngineClient, createHandler, type WorkerRequest, type WorkerResponse } from "../../src/engine/worker";
import { context, randomWardrobe } from "./wardrobe";

/** A pretend worker: the client talks to the handler through structured clones. */
function port() {
  const handle = createHandler();
  let listener: (event: { data: WorkerResponse }) => void = () => {};
  return {
    postMessage: (message: WorkerRequest) =>
      queueMicrotask(() => listener({ data: structuredClone(handle(structuredClone(message))) })),
    addEventListener: (_: "message", l: typeof listener) => void (listener = l),
  };
}

describe("worker messages", () => {
  const wardrobe = randomWardrobe(2, 50);
  const ctx = context();

  it("drives a session the same way as a direct call", async () => {
    const engine = createEngineClient(port());
    const direct = createOutfitSession(wardrobe, ctx);
    await engine({ type: "open", wardrobe, ctx });
    expect(await engine({ type: "first" })).toEqual(direct.first());
    expect(await engine({ type: "peek", n: 2 })).toEqual(direct.peek(2));
    expect(await engine({ type: "next" })).toEqual(direct.next());
    expect(await engine({ type: "back" })).toEqual(direct.back());
    expect(await engine({ type: "current" })).toEqual(direct.current());
    expect(await engine({ type: "gap" })).toBeNull();
    expect(await engine({ type: "evaluate", pieces: wardrobe.slice(0, 3), ctx })).toHaveProperty("score");
  });

  it("reports an error instead of staying silent", async () => {
    await expect(createEngineClient(port())({ type: "next" })).rejects.toThrow("No outfit session is open");
  });
});
