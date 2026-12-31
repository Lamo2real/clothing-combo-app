// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAudio } from "./audio";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let audio: ReturnType<typeof fakeAudio>;
let ui: typeof import("../../src/ui/Button") & typeof import("../../src/ui/press") & typeof import("../../src/ui/WearButton")
  & typeof import("../../src/ui/toast") & typeof import("../../src/ui/Toaster");
let root: Root;
let offSound: () => void;
const vibrate = vi.fn();

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  vi.stubGlobal("requestIdleCallback", undefined);
  Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
  vibrate.mockClear();
  audio = fakeAudio();
  const { installTapSound } = await import("../../src/ui/feedback");
  ui = {
    ...(await import("../../src/ui/Button")), ...(await import("../../src/ui/press")), ...(await import("../../src/ui/WearButton")),
    ...(await import("../../src/ui/toast")), ...(await import("../../src/ui/Toaster")),
  };
  offSound = installTapSound();
  vi.advanceTimersByTime(1000);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  offSound();
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const render = (node: ReactNode) => act(() => root.render(node));
const button = () => document.querySelector("button")!;
const state = () => button().getAttribute("data-press-state");
const click = () => act(async () => button().click());
const later = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const deferred = () => {
  let resolve!: (value?: unknown) => void, reject!: (reason: unknown) => void;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};

describe("Button", () => {
  it("stays as it was for a handler that returns nothing", async () => {
    const onClick = vi.fn();
    render(<ui.Button onClick={onClick}>Next</ui.Button>);
    await click();
    expect(onClick).toHaveBeenCalledOnce();
    expect(state()).toBeNull();
    expect(audio.heard()).toEqual(["tap"]);
  });

  it("is busy, ignores taps, stays focusable, then done only once it resolved", async () => {
    const work = deferred();
    const onClick = vi.fn(() => work.promise);
    render(<ui.Button busyLabel="Saving" doneLabel="Saved" onClick={onClick}>Save</ui.Button>);
    button().focus();
    await click();
    expect(state()).toBe("busy");
    expect(button().textContent).toBe("Saving");
    expect(button().querySelector(".press-spinner")).not.toBeNull();
    expect(button().getAttribute("aria-disabled")).toBe("true");
    expect(button().disabled).toBe(false);
    expect(document.activeElement).toBe(button());
    await later(3000);
    await click();
    expect(onClick).toHaveBeenCalledOnce();
    expect(state()).toBe("busy");
    expect(audio.heard()).toEqual(["tap"]);
    await act(async () => work.resolve());
    expect(state()).toBe("done");
    expect(button().textContent).toBe("Saved");
    expect(button().querySelector(".press-tick")).not.toBeNull();
    // The click was more than 2 s ago, so success is heard.
    expect(audio.heard()).toEqual(["tap", "tap"]);
    expect(vibrate).toHaveBeenCalledExactlyOnceWith(10);
    await later(1600);
    expect(state()).toBeNull();
    expect(button().textContent).toBe("Save");
  });

  it.each([
    ["rejects", () => Promise.reject(new Error("no"))],
    ["answers false", () => Promise.resolve(false)],
  ])("buzzes once and nudges when it %s", async (_name, work) => {
    render(<ui.Button onClick={work}>Save</ui.Button>);
    await click();
    expect(state()).toBe("error");
    expect(audio.heard()).toEqual(["buzz"]);
    await later(900);
    expect(state()).toBeNull();
  });

  it("does not send a busy form again", async () => {
    const submit = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(<form onSubmit={submit}><ui.Button type="submit" busy>Send</ui.Button></form>);
    await click();
    expect(submit).not.toHaveBeenCalled();
    expect(audio.heard()).toEqual([]);
  });

  it("still reports a failure after it has gone, without complaint", async () => {
    const work = deferred();
    const error = vi.spyOn(console, "error");
    render(<ui.Button onClick={() => work.promise}>Delete</ui.Button>);
    await click();
    render(null);
    await later(200);
    await act(async () => work.reject(new Error("no")));
    expect(audio.heard()).toEqual(["tap", "buzz"]);
    expect(error).not.toHaveBeenCalled();
  });

  it("puts the ring and the tick in the icon's place", async () => {
    const work = deferred();
    render(<ui.IconButton icon="close" label="Remove" onClick={() => work.promise} />);
    await click();
    expect(button().querySelector(".press-spinner")).not.toBeNull();
    expect(button().getAttribute("aria-label")).toBe("Remove");
    await act(async () => work.resolve());
    expect(button().querySelector(".press-tick")).not.toBeNull();
  });
});

describe("usePressState", () => {
  const sync: [string, () => number | boolean, string][] = [
    ["a value", () => 1, "done"],
    ["false", () => false, "error"],
    ["a throw", () => { throw new Error("no"); }, "error"],
  ];
  it.each(sync)(
    "handles sync work: %s", async (_name, work, end) => {
      function Probe() {
        const { state: now, run } = ui.usePressState();
        return <button onClick={() => void run<unknown>(work)}>{now}</button>;
      }
      render(<Probe />);
      await click();
      expect(button().textContent).toBe(end);
    });
});

describe("error toast", () => {
  it("together with the button's own failure buzzes once", async () => {
    render(<><ui.Toaster /><ui.Button onClick={async () => { ui.toastError("Not saved."); return false; }}>Save</ui.Button></>);
    await click();
    expect(audio.heard()).toEqual(["buzz"]);
    expect(vibrate).toHaveBeenCalledOnce();
    expect(document.querySelector(".toast")!.getAttribute("data-error")).toBe("true");
  });
});

describe("WearButton", () => {
  it("has no band of light, taps once and draws its tick only after a real tap", async () => {
    const wear = vi.fn();
    render(<ui.WearButton wearing={false} onClick={wear} />);
    await click();
    render(<ui.WearButton wearing onClick={wear} />);
    expect(document.querySelector(".wear__light")).toBeNull();
    expect(button().querySelector(".press-tick--draw")).not.toBeNull();
    expect(audio.heard()).toEqual(["tap"]);
    expect(vibrate).toHaveBeenCalledExactlyOnceWith(10);
    await click();
    expect(wear).toHaveBeenCalledTimes(2);
  });

  it("does not say it is worn until the save succeeded, and nudges when refused", async () => {
    const work = deferred();
    render(<ui.WearButton wearing={false} onClick={() => work.promise} />);
    await click();
    render(<ui.WearButton wearing onClick={() => work.promise} />);
    expect(button().classList.contains("wear--on")).toBe(false);
    await act(async () => work.reject(new Error("no")));
    expect(state()).toBe("error");
    render(<ui.WearButton wearing={false} failed onClick={() => work.promise} />);
    expect(audio.heard()).toEqual(["buzz"]);
  });
});

describe("the press", () => {
  const press = async (calm: boolean) => {
    vi.stubGlobal("matchMedia", () => ({ matches: calm }));
    const animate = vi.fn(() => ({ cancel() {} }));
    const el = document.body.appendChild(Object.assign(document.createElement("button"), { animate }));
    el.style.position = "relative";
    const off = ui.installPress();
    el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    off();
    return { el, animate };
  };

  it("dips to 0.97 in 90 ms with a light", async () => {
    const { el, animate } = await press(false);
    expect(animate).toHaveBeenCalledWith([{ scale: "1" }, { scale: "0.97" }], expect.objectContaining({ duration: 90 }));
    expect(el.querySelector(".press-light")).not.toBeNull();
  });

  it("is still under reduced motion", async () => {
    const { el, animate } = await press(true);
    expect(animate).not.toHaveBeenCalled();
    expect(el.querySelector(".press-light")).toBeNull();
  });
});
