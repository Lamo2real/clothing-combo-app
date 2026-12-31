// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { all, click, mount, text } from "../wardrobe/screen";

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1";
const FILES = { files: { mac: { path: "/downloads/Wardrobe.dmg" }, windows: { path: "/downloads/Wardrobe-Setup.exe" } } };

let unmount = () => {};
let agent = MAC;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  agent = MAC;
  vi.spyOn(navigator, "userAgent", "get").mockImplementation(() => agent);
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => FILES })));
});
afterEach(() => {
  unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (window as { __WARDROBE_DESKTOP__?: boolean }).__WARDROBE_DESKTOP__;
});

async function show(which: "GetAppOffer" | "GetAppSection") {
  const Component = (await import("../../src/ui/GetApp"))[which];
  unmount = mount(<Component />);
  await act(async () => void (await vi.advanceTimersByTimeAsync(2000)));
}
const links = () => all("a").map((a) => a.getAttribute("href"));

describe("the front page", () => {
  it("offers a Mac the Mac app, and stops once it is installed", async () => {
    await show("GetAppOffer");
    expect(links()).toEqual(["/downloads/Wardrobe.dmg"]);
    const link = document.querySelector("a")!;
    link.addEventListener("click", (e) => e.preventDefault());
    act(() => link.click());
    // A download alone is not an install.
    expect(links()).toHaveLength(1);
    await click("I installed it");
    expect(links()).toEqual([]);
    expect(localStorage.getItem("wardrobe-installed")).toBe("1");
  });
  it("can be put off", async () => {
    await show("GetAppOffer");
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="Not now"]')!.click());
    expect(links()).toEqual([]);
  });
  it("leaves a phone's first view to the outfit", async () => {
    agent = IPHONE;
    await show("GetAppOffer");
    expect(document.body.textContent).toBe("");
  });
  it("is silent in the desktop app", async () => {
    (window as { __WARDROBE_DESKTOP__?: boolean }).__WARDROBE_DESKTOP__ = true;
    await show("GetAppOffer");
    expect(document.body.textContent).toBe("");
  });
  it("shows no dead link when nothing is published", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => JSON.parse("<!doctype html>") })));
    await show("GetAppOffer");
    expect(document.body.textContent).toBe("");
  });
});

describe("Account", () => {
  it("keeps the downloads after installing", async () => {
    localStorage.setItem("wardrobe-installed", "1");
    await show("GetAppSection");
    expect(text()).toContain("You have the app");
    expect(links()).toEqual(["/downloads/Wardrobe.dmg", "/downloads/Wardrobe-Setup.exe"]);
  });
  it("shows an iPhone the steps", async () => {
    agent = IPHONE;
    await show("GetAppSection");
    expect(links()).toEqual([]);
    await click("Add to Home Screen");
    expect(text()).toContain("Tap Add to Home Screen.");
    await click("It's on my phone");
    expect(text()).toContain("You have the app");
  });
});
