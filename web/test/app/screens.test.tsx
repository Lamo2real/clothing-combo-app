// @vitest-environment jsdom
// Screens must not wait 300 ms. React.lazy with Suspense did: React holds back what replaces a fallback that long. So
// this runs React outside act(), with its real timing.
import { createRoot, type Root } from "react-dom/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

const me = { onboarded: true, settings: { theme: "auto", sounds: true, haptics: true } };
const state = { ready: true, session: "signedIn", synced: true, me };

vi.mock("../../src/data/store", () => ({
  useStore: <T,>(select: (s: typeof state) => T) => select(state),
  store: { onNotice: () => () => {} },
}));
// Stand-ins: what is measured is the shell, not how long vitest takes to load a screen.
vi.mock("../../src/screens/today", () => ({ default: () => <h1>Today screen</h1> }));
vi.mock("../../src/screens/wardrobe", () => ({ default: () => <h1>Wardrobe screen</h1> }));
vi.mock("../../src/screens/capture", () => ({ default: () => <h1>Add screen</h1> }));
vi.mock("../../src/screens/account", () => ({ default: () => <h1>Account screen</h1> }));

let root: Root;
beforeAll(() => {
  window.scrollTo = () => {};
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterAll(() => root.unmount());

/** Milliseconds until the words are on the page. */
async function until(words: string): Promise<number> {
  const from = performance.now();
  while (!document.querySelector("main")?.textContent?.includes(words)) {
    if (performance.now() - from > 2000) throw new Error(`"${words}" never showed`);
    await new Promise((r) => setTimeout(r, 5));
  }
  return performance.now() - from;
}

describe("changing screens", () => {
  it("draws the first screen and each first visit to a tab at once, with no loading state", async () => {
    const { App } = await import("../../src/app/App");
    const { navigate } = await import("../../src/app/nav");
    const seen: string[] = [];
    const watch = new MutationObserver(() => {
      if (document.querySelector("[aria-busy=true]")) seen.push("busy");
    });
    watch.observe(document.body, { subtree: true, childList: true, attributes: true });
    root.render(<App />);
    expect(await until("Today screen")).toBeLessThan(150);
    for (const [path, words] of [["/wardrobe", "Wardrobe screen"], ["/add", "Add screen"], ["/", "Today screen"]] as const) {
      navigate(path);
      expect(await until(words)).toBeLessThan(150);
    }
    watch.disconnect();
    expect(seen).toEqual([]);
  });
});
