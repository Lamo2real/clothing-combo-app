// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/app/App";
import { navigate, type Path } from "../../src/app/nav";
import type { Store } from "../../src/data/store";
import { world } from "../data/world";
import { click, mount, settle, text } from "../wardrobe/screen";

const current = vi.hoisted(() => ({ store: null as unknown }));
vi.mock("../../src/data/store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/data/store")>();
  const { useSyncExternalStore } = await import("react");
  const store = () => current.store as Store;
  return {
    ...actual,
    store: new Proxy({}, { get: (_, key) => store()[key as keyof Store] }),
    useStore: <T,>(select: (s: ReturnType<Store["getState"]>) => T) => useSyncExternalStore(store().subscribe, () => select(store().getState())),
  };
});

let unmount = () => {};
afterEach(() => unmount());

/** Waits for a lazily loaded screen. */
const shows = (words: string) => vi.waitFor(async () => {
  await act(() => new Promise((r) => setTimeout(r, 20)));
  expect(text()).toContain(words);
}, { timeout: 4000 });

async function open(path: string, onboarded: boolean) {
  vi.stubGlobal("scrollTo", () => {});
  navigate(path as Path, {}, true);
  const w = world();
  await w.server.patchMe({ onboarded });
  const { store } = await w.ready();
  current.store = store;
  unmount = mount(<App />);
  await settle();
  return store;
}

describe("onboarding", () => {
  it.each(["/", "/wardrobe", "/add"])("opens for someone new who lands on %s", async (path) => {
    await open(path, false);
    expect(location.pathname).toBe("/account");
    await shows("Pick your style");
    expect(document.querySelector("nav")).toBeNull();
  });

  it("leaves everyone else where they are", async () => {
    await open("/wardrobe", true);
    expect(location.pathname).toBe("/wardrobe");
  });

  it("lets go once it is finished", async () => {
    const store = await open("/", false);
    await shows("Pick your style");
    await click("Skip for now");
    await click("Not now");
    expect(location.pathname).toBe("/");
    expect(store.getState().me.onboarded).toBe(true);
    expect(document.querySelector("nav")).not.toBeNull();
  });
});
