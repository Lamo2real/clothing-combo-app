// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { localDay } from "../../src/data/util";
import { openToday, type App, type Setup } from "./app";
import { standInScene } from "./stand-in";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
window.scrollTo = () => {};
// jsdom has no live pointers to capture.
Element.prototype.setPointerCapture = () => {};

let app: App;
const open = async (setup?: Setup) => (app = await openToday(setup));
afterEach(() => {
  app.close();
  localStorage.clear();
});

const look = () => app.pieces().join(" | ");
const daysAgo = (n: number) => localDay(new Date(Date.now() - n * 86400_000));

describe("the outfit", () => {
  it("is named, explained and listed, with the three controls", async () => {
    await open();
    expect(app.title()).not.toBe("");
    expect(app.pieces().length).toBeGreaterThanOrEqual(3);
    // A reason shows only when it is a checkable fact, as a fragment (words.test.ts).
    expect(document.querySelector(".today__why")?.textContent ?? "").not.toMatch(/\.$/);
    expect(app.button("Back").disabled).toBe(true);
    expect(app.button("Next").disabled).toBe(false);
    // Without WebGL the outfit is laid flat, from the pieces' own pictures.
    expect(document.querySelectorAll(".flat img").length).toBe(app.pieces().length);
  });

  it("moves at once with Next, Back and the arrow keys, and Back returns the same outfit", async () => {
    await open();
    const first = look();
    // No waiting: the next three are already here.
    app.click("Next");
    const second = look();
    app.click("Next");
    app.click("Next");
    expect(new Set([first, second, look()]).size).toBe(3);
    app.click("Back");
    app.click("Back");
    expect(look()).toBe(second);
    app.key("ArrowLeft");
    expect(look()).toBe(first);
    app.key("ArrowRight");
    expect(look()).toBe(second);
  });

  it("leaves the arrow keys to controls that use them", async () => {
    await open();
    const first = look();
    const field = document.body.appendChild(document.createElement("input"));
    app.key("ArrowRight", field);
    app.click("Set weather·Everyday");
    app.key("ArrowRight");
    expect(look()).toBe(first);
  });

  it("follows a sideways swipe on the sheet, without pressing the button under the finger", async () => {
    await open();
    const first = look();
    const wear = document.querySelector<HTMLElement>(".wear")!;
    const pointer = (type: string, x: number) =>
      app.act(() => void wear.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 10 })));
    pointer("pointerdown", 300);
    pointer("pointermove", 200);
    pointer("pointerup", 200);
    pointer("click", 200);
    expect(look()).not.toBe(first);
    expect(app.store.getState().wear).toEqual([]);
    pointer("pointerdown", 200);
    pointer("pointermove", 300);
    pointer("pointerup", 300);
    expect(look()).toBe(first);
  });

  it("records what is worn without reshuffling the row, and takes it back", async () => {
    await open();
    app.click("Next");
    const worn = look();
    app.click("Wear todayWearing today");
    await app.settle();
    const today = () => app.store.getState().wear.find((e) => e.day === localDay());
    expect(today()?.pieceIds).toHaveLength(app.pieces().length);
    expect(document.querySelector(".wear--on")).not.toBeNull();
    expect(look()).toBe(worn);
    expect(app.button("Back").disabled).toBe(false);
    app.click("Wear todayWearing today");
    await app.settle();
    expect(today()).toBeUndefined();
    expect(app.toasts.get().at(-1)?.action?.label).toBe("Undo");
  });

  it("opens on what is being worn today", async () => {
    const ids = ["demo-02", "demo-34", "demo-47"];
    await open({ server: async (api) => void (await api.putWear(localDay(), ids)) });
    expect(app.pieces()).toEqual(["Navy T-shirt", "Beige chinos", "Brown leather loafers"]);
    // Named by the pieces themselves, so a worn outfit that has no sentence still has its name.
    expect(app.title()).toBe("Navy T-shirt, beige chinos");
    expect(document.querySelector(".wear--on")).not.toBeNull();
    app.click("Next");
    expect(document.querySelector(".wear--on")).toBeNull();
    app.click("Back");
    expect(app.pieces()).toContain("Navy T-shirt");
  });

  it("likes and saves", async () => {
    await open();
    app.click("Like");
    await app.settle();
    expect(app.button("Like").getAttribute("aria-pressed")).toBe("true");
    expect(app.store.getState().marks.liked).toHaveLength(1);
    app.click("Save");
    await app.settle();
    expect(app.button("Save").getAttribute("aria-pressed")).toBe("true");
    expect(app.store.getState().marks.saved[0]?.pieceIds.length).toBeGreaterThan(2);
    // Saving is separate from liking.
    expect(app.button("Like").getAttribute("aria-pressed")).toBe("true");
    app.click("Like");
    await app.settle();
    expect(app.store.getState().marks.liked).toHaveLength(0);
    expect(app.store.getState().marks.saved).toHaveLength(1);
  });

  it("drops an outfit that is not for the user, and brings it back on Undo", async () => {
    await open();
    const first = look();
    app.click("Not for me");
    await app.settle();
    expect(look()).not.toBe(first);
    expect(app.store.getState().marks.disliked).toHaveLength(1);
    app.act(() => app.toasts.get().at(-1)!.action!.run());
    await app.settle();
    expect(look()).toBe(first);
    expect(app.store.getState().marks.disliked).toHaveLength(0);
  });

  it("builds around a piece picked elsewhere, until that is cleared", async () => {
    await open();
    app.act(() => app.nav.navigate("/", { mustInclude: ["demo-30"] }));
    await app.settle();
    expect(app.text()).toContain("Built around Camel overcoat");
    for (let i = 0; i < 3; i++) {
      expect(app.pieces()).toContain("Camel overcoat");
      app.click("Next");
      await app.settle();
    }
    app.click("Show any outfit");
    await app.settle();
    expect(app.text()).not.toContain("Built around");
  });
});

describe("the phone's sheet", () => {
  it("starts closed, and opens and closes by its handle, by a swipe and by Escape", async () => {
    await open();
    const handle = app.button("Details");
    const open_ = () => handle.getAttribute("aria-expanded") === "true";
    expect(open_()).toBe(false);
    app.click("Details");
    expect(open_()).toBe(true);
    app.key("Escape", handle);
    expect(open_()).toBe(false);
    const pointer = (type: string, y: number) =>
      app.act(() => void handle.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: 10, clientY: y })));
    const outfit = look();
    pointer("pointerdown", 300);
    pointer("pointermove", 200);
    pointer("pointerup", 200);
    pointer("click", 200);
    expect(open_()).toBe(true);
    pointer("pointerdown", 200);
    pointer("pointermove", 300);
    pointer("pointerup", 300);
    expect(open_()).toBe(false);
    expect(look()).toBe(outfit);
  });
});

describe("a double tap on the figure", () => {
  const tap = (x: number, target = document.querySelector(".stage")!) =>
    app.act(() => {
      for (const type of ["pointerdown", "pointerup"]) {
        target.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 100 }));
      }
    });

  it("likes the outfit and never takes the like back; one tap or two apart do nothing", async () => {
    await open();
    tap(100);
    tap(300);
    await app.settle();
    expect(app.store.getState().marks.liked).toHaveLength(0);
    tap(300);
    await app.settle();
    expect(app.store.getState().marks.liked).toHaveLength(1);
    expect(document.querySelector(".stage__pop")).not.toBeNull();
    tap(300);
    tap(300);
    await app.settle();
    expect(app.store.getState().marks.liked).toHaveLength(1);
  });
});

describe("the sheet's focus", () => {
  it("moves into the sheet and comes back to Details on Escape and on Close", async () => {
    await open();
    for (const close of [() => app.key("Escape", document.activeElement!), () => app.click("Close")]) {
      app.click("Details");
      expect(document.activeElement?.getAttribute("aria-label")).toBe("Outfit details");
      close();
      expect(document.activeElement).toBe(app.button("Details"));
    }
  });
});

describe("weather and occasion", () => {
  it("is one control, and a choice by hand makes a fresh pick", async () => {
    await open();
    app.click("Set weather·Everyday");
    app.click("Cold 3°");
    await app.settle();
    app.click("Work");
    await app.settle();
    app.click("Done");
    expect(app.store.getState().weather).toMatchObject({ tempC: 3, rain: false, source: "hand" });
    expect(app.store.getState().me.settings.occasion).toBe("work");
    expect(app.find("3°, dry·Work")).toBeDefined();
    expect(app.pieces().length).toBeGreaterThanOrEqual(3);
  });
});

describe("a piece", () => {
  it("opens from its picture: wear with it, or put it in the wash", async () => {
    await open();
    const name = app.pieces()[0]!;
    app.act(() => document.querySelector<HTMLButtonElement>(".pieces__chip")!.click());
    app.click("Put in the wash");
    await app.settle();
    expect(app.store.getState().garments.find((g) => g.name === name)?.unavailable).toBe(true);
    expect(app.pieces()).not.toContain(name);
  });
});

describe("laundry", () => {
  it("asks the day after wearing, once", async () => {
    await open({ server: async (api) => void (await api.putWear(daysAgo(1), ["demo-02", "demo-34", "demo-47"])) });
    expect(app.text()).toContain("Anything from yesterday to wash?");
    app.click("Anything from yesterday to wash?");
    app.click("Put in the wash");
    await app.settle();
    const washing = app.store.getState().garments.filter((g) => g.unavailable).map((g) => g.id);
    // The top, worn next to the skin, is ticked to begin with. Shoes are never offered.
    expect(washing).toEqual(["demo-02"]);
    expect(app.text()).not.toContain("Anything from yesterday");
  });
});

describe("gaps", () => {
  it("says an empty wardrobe is empty and offers to add clothes", async () => {
    await open({
      server: (api) => {
        api.garments = async () => ({ garments: [], deleted: [], cursor: "1", more: false });
      },
    });
    expect(app.title()).toBe("Your wardrobe is empty");
    expect(app.button("Add photos")).toBeDefined();
    expect(app.find("Next")).toBeUndefined();
  });

  it("says so with the sheet closed when the last outfit of the day is up", async () => {
    await open();
    // Only what is on screen stays, with a second pair of shoes: the day's outfits are soon used up.
    const names = app.pieces();
    app.act(() => {
      const all = app.store.getState().garments;
      const kept = all.filter((g) => names.includes(g.name));
      const spare = all.find((g) => g.slot === "shoes" && !names.includes(g.name) && g.status === "ready")!;
      void app.store.updateGarments(all.filter((g) => !kept.includes(g) && g !== spare).map((g) => g.id), { unavailable: true });
    });
    await app.settle();
    for (let i = 0; i < 40 && !app.button("Next").disabled; i++) {
      app.click("Next");
      await app.settle();
    }
    expect(app.button("Next").disabled).toBe(true);
    expect(app.button("Back").disabled).toBe(false);
    expect(document.querySelector("p.today__notice")?.textContent).toBe("Last outfit for today");
    expect(app.button("Details").getAttribute("aria-expanded")).toBe("false");
  });

  it("names what is missing and can bring it back from the wash", async () => {
    await open();
    app.act(() => {
      for (const g of app.store.getState().garments) {
        if (g.slot === "shoes") void app.store.updateGarment(g.id, { unavailable: true });
      }
    });
    await app.settle();
    expect(app.title()).toBe("No outfit yet");
    expect(app.text()).toContain("Your shoes are in the wash or not ready yet.");
    app.click("Bring back from the wash");
    await app.settle();
    expect(app.pieces().length).toBeGreaterThanOrEqual(3);
  });
});

describe("the 3D scene (stand-in)", () => {
  it("is dressed, told the direction, given what comes next, and never holds up a button", async () => {
    const scene = standInScene();
    await open({ scene: scene.create });
    expect(document.querySelector(".stage--live")).not.toBeNull();
    expect(scene.calls.outfits.at(-1)?.direction).toBe(0);
    expect(scene.calls.outfits.at(-1)?.garments.every((g) => g.template && g.hex)).toBe(true);
    expect(scene.calls.prefetched.at(-1)!.length).toBeGreaterThanOrEqual(3);
    app.click("Next");
    await app.settle();
    expect(scene.calls.outfits.at(-1)?.direction).toBe(1);
    app.click("Back");
    await app.settle();
    expect(scene.calls.outfits.at(-1)?.direction).toBe(-1);
    app.click("Rotate left");
    app.click("Back");
    expect(scene.calls.turned).toEqual([-45]);
  });

  it("turns the mannequin round and back again", async () => {
    const scene = standInScene();
    await open({ scene: scene.create });
    app.click("Turn around");
    app.click("Turn around");
    expect(scene.calls.faced).toEqual(["back", "front"]);
  });

  it("falls back to the flat view when WebGL is lost", async () => {
    const scene = standInScene();
    await open({ scene: scene.create });
    app.act(() => scene.lose());
    expect(document.querySelector(".stage--live")).toBeNull();
    expect(scene.calls.disposed).toBe(1);
    expect(app.find("Rotate left")).toBeUndefined();
    expect(app.button("Next").disabled).toBe(false);
  });

  it("works while the scene is still loading", async () => {
    await open({ scene: () => new Promise(() => {}) });
    const first = look();
    app.click("Next");
    expect(look()).not.toBe(first);
  });
});

describe("style", () => {
  it("reaches the engine, and a new one asks for a fresh pick", async () => {
    vi.resetModules();
    const contexts: unknown[] = [];
    vi.doMock("../../src/engine", async (original) => {
      const real = await original<typeof import("../../src/engine")>();
      return { ...real, createOutfitSession: (...args: Parameters<typeof real.createOutfitSession>) => {
        contexts.push(args[1].style);
        return real.createOutfitSession(...args);
      } };
    });
    await open();
    expect(contexts.at(-1)).toBe("old-money");
    await app.act(() => app.store.setStyle("smart-casual"));
    await app.settle();
    expect(contexts.at(-1)).toBe("smart-casual");
    vi.doUnmock("../../src/engine");
  });
});

describe("leaving and coming back", () => {
  it("keeps the name of what is being worn", async () => {
    await open();
    app.click("Next");
    const name = app.title();
    app.click("Wear todayWearing today");
    await app.settle();
    const worn = app.store.getState().wear.at(-1)!.pieceIds;
    app.close();
    await open({ server: async (api) => void (await api.putWear(localDay(), worn)) });
    expect(app.title()).toBe(name);
  });
});
