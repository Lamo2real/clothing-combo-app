// @vitest-environment jsdom
// A screen still on its way: the old one stays, then placeholders, never an empty page in between.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { SLOW_MS, useScreen } from "../../src/app/screens";
import type { Path } from "../../src/app/nav";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let release = () => {};
const held = new Promise<void>((done) => (release = done));
vi.mock("../../src/screens/today", () => ({ default: () => <p>Today screen</p> }));
vi.mock("../../src/screens/wardrobe", async () => {
  await held;
  return { default: () => <p>Wardrobe screen</p> };
});

function Probe({ path, keep = true }: { path: Path; keep?: boolean }) {
  const { Screen, slow } = useScreen(path, keep);
  return Screen ? <Screen /> : <p>{slow ? "placeholders" : "nothing"}</p>;
}

describe("a slow screen", () => {
  it("leaves the old one up for a second, then shows placeholders, then the screen", async () => {
    vi.useFakeTimers();
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    await act(async () => root.render(<Probe path="/" />));
    await act(() => vi.dynamicImportSettled());
    expect(host.textContent).toBe("Today screen");
    await act(async () => root.render(<Probe path="/wardrobe" />));
    await act(async () => void vi.advanceTimersByTime(SLOW_MS - 1));
    expect(host.textContent).toBe("Today screen");
    await act(async () => void vi.advanceTimersByTime(1));
    expect(host.textContent).toBe("placeholders");
    // Signed out: the old screen may not stay.
    await act(async () => root.render(<Probe path="/wardrobe" keep={false} />));
    await act(async () => {
      release();
      await vi.dynamicImportSettled();
    });
    expect(host.textContent).toBe("Wardrobe screen");
    act(() => root.unmount());
    vi.useRealTimers();
  });
});
