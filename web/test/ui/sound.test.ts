// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAudio } from "./audio";

let audio: ReturnType<typeof fakeAudio>;
let feedback: typeof import("../../src/ui/feedback");
let off: () => void;
const vibrate = vi.fn();

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  vi.stubGlobal("requestIdleCallback", undefined);
  Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
  vibrate.mockClear();
  audio = fakeAudio();
  feedback = await import("../../src/ui/feedback");
  off = feedback.installTapSound();
  vi.advanceTimersByTime(1000);
});
afterEach(() => {
  off();
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const add = (html: string) => {
  document.body.innerHTML = html;
  return document.body.firstElementChild as HTMLElement;
};
const pointer = (el: Element, type: string) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0 }));
const tap = (el: HTMLElement) => {
  pointer(el, "pointerdown");
  pointer(el, "pointerup");
  el.click();
};

describe("recipes", () => {
  it("Screen Tap: 1200 Hz sine and band-passed noise, 20 ms after, at 0.49", () => {
    tap(add("<button>Go</button>"));
    expect(audio.sounds).toHaveLength(1);
    expect(audio.sounds[0]!.heard).toEqual([
      { wave: "sine", freq: 1200, q: undefined, at: 0.02, dur: 0.035, gain: 0.5, volume: 0.49, cut: false },
      { wave: "noise", freq: 3000, q: 2, at: 0.02, dur: 0.012, gain: 0.3, volume: 0.49, cut: false },
    ]);
  });

  it("Double Buzz: a 150 Hz square twice", () => {
    feedback.failed();
    expect(audio.sounds[0]!.heard).toEqual([
      { wave: "square", freq: 150, q: undefined, at: 0.02, dur: 0.08, gain: 0.3, volume: 0.49, cut: false },
      { wave: "square", freq: 150, q: undefined, at: 0.13, dur: 0.1, gain: 0.3, volume: 0.49, cut: false },
    ]);
    expect(vibrate).toHaveBeenCalledExactlyOnceWith([14, 50, 14]);
  });
});

describe("one place for every control", () => {
  it.each(["<a href='#x'>x</a>", "<button role='switch'>x</button>", "<div data-press>x</div>", "<input type='checkbox'>", "<label><input type='radio'>x</label>"])(
    "taps once for %s", (html) => {
      tap(add(html));
      expect(audio.heard()).toEqual(["tap"]);
    });

  it.each(["<input type='text'>", "<input type='range'>", "<p>x</p>", "<button data-sound='off'>x</button>", "<button aria-busy='true' aria-disabled='true'>x</button>"])(
    "says nothing for %s", (html) => {
      tap(add(html));
      expect(audio.heard()).toEqual([]);
    });

  it("buzzes a disabled control, heard from the pointer, and an aria-disabled one", () => {
    const disabled = add("<button disabled><span>x</span></button>").firstElementChild!;
    pointer(disabled, "pointerdown");
    pointer(disabled, "pointerup");
    expect(audio.heard()).toEqual(["buzz"]);
    vi.advanceTimersByTime(100);
    tap(add("<button aria-disabled='true'>x</button>"));
    expect(audio.heard()).toEqual(["buzz", "buzz"]);
  });

  it("buzzes a refused form and takes the tap back", () => {
    const form = add("<form><input aria-invalid='true'><button>Send</button></form>") as HTMLFormElement;
    form.addEventListener("submit", (e) => e.preventDefault());
    tap(form.querySelector("button")!);
    vi.advanceTimersByTime(40);
    expect(audio.heard()).toEqual(["buzz"]);
    vi.advanceTimersByTime(600);
    form.querySelector("input")!.dispatchEvent(new Event("invalid"));
    expect(audio.heard()).toEqual(["buzz", "buzz"]);
  });
});

describe("one sound an action", () => {
  const button = () => add("<button>Go</button>");

  it("a failure within 100 ms takes the tap back, a later one does not", () => {
    tap(button());
    vi.advanceTimersByTime(99);
    feedback.failed();
    expect(audio.heard()).toEqual(["buzz"]);
    vi.advanceTimersByTime(600);
    tap(button());
    vi.advanceTimersByTime(100);
    feedback.failed();
    expect(audio.heard()).toEqual(["buzz", "tap", "buzz"]);
  });

  it("one failure reported twice buzzes and vibrates once", () => {
    feedback.failed();
    vi.advanceTimersByTime(300);
    feedback.failed();
    expect(audio.heard()).toEqual(["buzz"]);
    expect(vibrate).toHaveBeenCalledOnce();
  });

  it("success within 2 s of a heard click adds nothing", () => {
    tap(button());
    vi.advanceTimersByTime(1999);
    feedback.successSound();
    expect(audio.heard()).toEqual(["tap"]);
    vi.advanceTimersByTime(1);
    feedback.successSound();
    expect(audio.heard()).toEqual(["tap", "tap"]);
  });

  it("throttles one sound to every 60 ms", () => {
    const el = button();
    tap(el);
    vi.advanceTimersByTime(59);
    tap(el);
    expect(audio.heard()).toEqual(["tap"]);
    vi.advanceTimersByTime(1);
    tap(el);
    expect(audio.heard()).toEqual(["tap", "tap"]);
  });
});

describe("the device and the switches", () => {
  it("resumes a waiting context on the first gesture and mixes with music on iPhone", async () => {
    off();
    vi.resetModules();
    const session = { type: "auto" };
    Object.defineProperty(navigator, "audioSession", { value: session, configurable: true });
    audio = fakeAudio();
    const fresh = await import("../../src/ui/feedback");
    off = fresh.installTapSound();
    vi.advanceTimersByTime(1000);
    expect(session.type).toBe("ambient");
    audio.contexts[0]!.state = "suspended";
    pointer(document.body, "pointerdown");
    expect(audio.contexts[0]!.resume).toHaveBeenCalledOnce();
    delete (navigator as { audioSession?: unknown }).audioSession;
  });

  it("keeps the sounds and haptics switches", () => {
    feedback.setFeedback({ sounds: false, haptics: true });
    feedback.failed();
    expect(audio.heard()).toEqual([]);
    expect(vibrate).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(600);
    feedback.setFeedback({ sounds: true, haptics: false });
    feedback.failed();
    expect(audio.heard()).toEqual(["buzz"]);
    expect(vibrate).toHaveBeenCalledOnce();
  });
});
