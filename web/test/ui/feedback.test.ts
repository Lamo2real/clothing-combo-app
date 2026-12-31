// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

describe("tap sounds", () => {
  it("never opens the audio device inside a tap", async () => {
    let made = 0;
    const node = () => ({ type: "", frequency: { setValueAtTime() {} }, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (to: unknown) => to, start: vi.fn(), stop() {} });
    vi.stubGlobal("AudioContext", class {
      state = "suspended";
      currentTime = 0;
      destination = {};
      resume = vi.fn(async () => {});
      createOscillator = node;
      createGain = node;
      constructor() {
        made++;
      }
    });
    vi.stubGlobal("requestIdleCallback", undefined);
    vi.useFakeTimers();
    const { installTapSound, tapSound } = await import("../../src/ui/feedback");
    tapSound();
    expect(made).toBe(0);
    await vi.runAllTimersAsync();
    expect(made).toBe(1);
    // Made ahead of time when the app is idle, so the next start of the app has it before the first tap.
    installTapSound()();
    tapSound();
    expect(made).toBe(1);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});
