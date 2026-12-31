// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Wardrobe from "../../src/screens/wardrobe";
import { UNDO_MS, type Store } from "../../src/data/store";
import { dismiss, toasts } from "../../src/ui/toast";
import { world } from "../data/world";
import { all, button, click, mount, settle, text, type } from "./screen";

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

let w: ReturnType<typeof world>;
let store: Store;
let unmount = () => {};

beforeEach(async () => {
  history.replaceState(null, "", "/wardrobe");
  w = world();
  store = (await w.ready()).store;
  current.store = store;
});
afterEach(() => unmount());

const open = async () => {
  unmount = mount(<Wardrobe />);
  await settle();
};
const tiles = () => all<HTMLButtonElement>(".wd-tile");
const tile = (name: string) => tiles().find((t) => t.textContent?.startsWith(name) || t.textContent?.includes(name))!;
const garment = (name: string) => store.getState().garments.find((g) => g.name === name)!;

describe("the grid", () => {
  it("draws a few of many, and the arrow keys reach the rest", async () => {
    const many = Array.from({ length: 1500 }, (_, i) => ({ ...store.getState().garments[i % 60]!, id: `many-${i}`, name: `Piece ${i}` }));
    const state = { ...store.getState(), garments: many };
    current.store = { ...store, getState: () => state };
    await open();
    expect(text()).toContain("1,500 pieces");
    expect(tiles().length).toBeLessThan(40);
    expect(tiles().filter((t) => t.tabIndex === 0)).toHaveLength(1);

    act(() => tiles()[0]!.focus());
    const press = async (key: string) => {
      act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
      await settle();
      return document.activeElement!.getAttribute("data-index");
    };
    expect(await press("ArrowRight")).toBe("1");
    expect(await press("ArrowDown")).toBe("4");
    expect(await press("End")).toBe("1499");
    expect(await press("Home")).toBe("0");
  });

  it("narrows by search and says when nothing matches", async () => {
    await open();
    await click("Search");
    await type("Search your clothes", "navy suit");
    expect(tiles().map((t) => t.textContent)).toEqual(["Navy suit jacket", "Navy suit trousers"]);
    await type("Search your clothes", "zzz");
    expect(text()).toContain("No matches");
    await click("Clear filters");
    expect(tiles().length).toBeGreaterThan(2);
  });

  it("puts several pieces in the wash at once, and brings them all back", async () => {
    await open();
    await click("Select");
    await click(tile("White T-shirt"));
    await click(tile("Navy T-shirt"));
    expect(text()).toContain("2 selected");
    await click("To wash");
    await store.flush();
    expect((await w.onServer(garment("White T-shirt").id))?.unavailable).toBe(true);
    expect((await w.onServer(garment("Navy T-shirt").id))?.unavailable).toBe(true);

    await click("Filter and sort");
    await click("In the wash");
    await click("Close");
    expect(tiles()).toHaveLength(2);
    await click("All of these are clean");
    await store.flush();
    expect(store.getState().garments.some((g) => g.unavailable)).toBe(false);
  });

  it("deletes a selection, and Undo brings it back", async () => {
    await open();
    const before = store.getState().garments.length;
    await click("Select");
    await click(tile("White T-shirt"));
    await click("Delete");
    expect(store.getState().garments).toHaveLength(before - 1);
    act(() => toasts.get().at(-1)!.action!.run());
    await settle();
    expect(store.getState().garments).toHaveLength(before);
  });
});

describe("any size of wardrobe", () => {
  it.each([1, 30, 1500])("shows %i", async (n) => {
    const garments = Array.from({ length: n }, (_, i) => ({ ...store.getState().garments[i % 60]!, id: `n-${i}` }));
    const state = { ...store.getState(), garments };
    current.store = { ...store, getState: () => state };
    await open();
    expect(text()).toContain(`${n.toLocaleString("en-GB")} ${n === 1 ? "piece" : "pieces"}`);
    expect(tiles().length).toBeGreaterThan(0);
    expect(tiles().length).toBeLessThanOrEqual(Math.min(n, 40));
  });
});

describe("front and back", () => {
  it("switches between the two photos by their tabs", async () => {
    const first = store.getState().garments[0]!;
    const both = { ...first, images: { ...first.images!, back: first.images!.front } };
    const state = { ...store.getState(), garments: [both] };
    current.store = { ...store, getState: () => state };
    await open();
    await click(tiles()[0]!);
    expect(all(".wd-photos__page")).toHaveLength(2);
    const back = all("[role=tab]").find((t) => t.textContent === "Back")!;
    await click(back);
    expect(back.getAttribute("aria-selected")).toBe("true");
  });
});

describe("marks", () => {
  it("shows a favourite and a wash mark at once, and Undo takes them back", async () => {
    await open();
    await click(tile("Navy knit polo"));
    for (const [name, key] of [["Favourite", "favourite"], ["In the wash", "unavailable"]] as const) {
      const before = garment("Navy knit polo")[key];
      await click(name);
      expect(garment("Navy knit polo")[key]).toBe(!before);
      act(() => toasts.get().at(-1)!.action!.run());
      await settle();
      expect(garment("Navy knit polo")[key]).toBe(before);
    }
  });
});

describe("a delete that can still be undone", () => {
  it("waits for as long as Undo is on screen, and is sent when it goes", async () => {
    await open();
    const id = garment("White T-shirt").id;
    await click("Select");
    await click(tile("White T-shirt"));
    await click("Delete");
    // The message stays while it is hovered or focused, well past the time the delete was held for.
    w.net.clock += UNDO_MS * 10;
    await store.flush();
    expect(await w.onServer(id)).toBeDefined();
    act(() => dismiss(toasts.get().at(-1)!.id));
    await settle();
    await store.flush();
    expect(await w.onServer(id)).toBeUndefined();
  });
});

describe("one garment", () => {
  it("opens, saves only the edited field and closes with the back button", async () => {
    await open();
    await click(tile("Cream knit polo"));
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("Knit polo, cream, straight");
    await click("Edit");
    await type("Name", "Sunday polo");
    await click("Save");
    await store.flush();
    const saved = store.getState().garments.find((g) => g.name === "Sunday polo")!;
    expect(saved.edited).toEqual(["name"]);

    act(() => history.back());
    await settle();
    await settle();
    expect(history.state?.garment).toBeUndefined();
  });

  it("says how often it was worn and asks Today to build around it", async () => {
    const polo = garment("Navy knit polo");
    await store.wearToday([polo.id]);
    await open();
    await click(tile("Navy knit polo"));
    expect(text()).toContain("WornOnce, last today");
    await click("Wear with this");
    expect(location.pathname).toBe("/");
    expect(history.state).toEqual({ mustInclude: [polo.id] });
  });

  it("cannot be worn while it is in the wash", async () => {
    await open();
    await click(tile("Navy knit polo"));
    await click("In the wash");
    expect(button("Wear with this").disabled).toBe(true);
  });

  it("unlinks a suit and links it again", async () => {
    await open();
    await click("Search");
    await type("Search your clothes", "navy suit jacket");
    await click(tile("Navy suit jacket"));
    await click("Unlink suit");
    await store.flush();
    expect((await w.onServer(garment("Navy suit jacket").id))?.setId ?? null).toBeNull();
    expect((await w.onServer(garment("Navy suit trousers").id))?.setId ?? null).toBeNull();

    await click("Link trousers");
    await store.flush();
    const jacket = await w.onServer(garment("Navy suit jacket").id);
    expect(jacket?.setId).toBeTruthy();
    expect((await w.onServer(garment("Navy suit trousers").id))?.setId).toBe(jacket?.setId);
  });
});

describe("worth knowing", () => {
  it("does not call everything unworn before anything has been logged", async () => {
    await open();
    await click("Filter and sort");
    await click(button(/^Worth knowing/));
    expect(text()).toContain("Tap Wear today to see what stays unworn");
  });
});

describe("saved outfits", () => {
  const outfit = { key: "demo-01+demo-33", pieceIds: ["demo-01", "demo-33"], score: 90, reason: "White and indigo, plain and easy." };

  it("are listed, can be worn and can be removed with Undo", async () => {
    await act(() => store.mark(outfit.key, { saved: true, outfit }));
    await open();
    await click("Saved");
    expect(text()).toContain("White T-shirt, blue jeans");
    await click("White T-shirt, blue jeans");
    expect(all(".wd-saved__pieces li")).toHaveLength(2);
    await click("Wear today: White T-shirt, blue jeans");
    expect(store.getState().wear.at(-1)!.pieceIds).toEqual(outfit.pieceIds);
    expect(location.pathname).toBe("/");
    await click("White T-shirt, blue jeans");
    await click("Remove White T-shirt, blue jeans from saved outfits");
    expect(store.getState().marks.saved).toEqual([]);
    expect(text()).toContain("No saved outfits");
  });

  it("works without a sentence, and says when a piece is gone", async () => {
    await act(() => store.mark("demo-01+gone", { saved: true, outfit: { key: "demo-01+gone", pieceIds: ["demo-01", "gone"], score: 100, reason: "" } }));
    await open();
    await click("Saved");
    expect(text()).toContain("White T-shirt");
    expect(text()).toContain("A piece was deleted");
    await click("White T-shirt");
    expect(button("Wear today: White T-shirt").disabled).toBe(true);
    await click("Close");
    await click("Clothes");
    expect(tiles().length).toBeGreaterThan(0);
  });
});

describe("changing the type of a finished item", () => {
  it("says when the 3D picture cannot be made again", async () => {
    await open();
    // The filters are remembered from the test before.
    await click("Cancel");
    await click(tile("White T-shirt"));
    await click("Edit");
    await type("Type", "chinos");
    await click("Save");
    await vi.waitFor(() => expect(toasts.get().some((t) => t.message.includes("3D picture still has the old shape"))).toBe(true));
    expect(store.getState().garments.find((g) => g.id === "demo-01")!.sub).toBe("chinos");
  });

  it("makes the picture again for another type drawn on the same shape", async () => {
    // The sleeves and hem differ, so the old picture no longer lies right on them.
    const bakeWith = vi.fn(async () => true);
    current.store = { ...store, bakeWith };
    const polo = garment("Navy knit polo");
    await open();
    await click(tile("Navy knit polo"));
    await click("Edit");
    await type("Type", "long-sleeve knit polo");
    await click("Save");
    await vi.waitFor(() => expect(bakeWith).toHaveBeenCalledWith(polo.id, polo.landmarks));
  });
});

describe("an item waiting too long for a photo", () => {
  const show = async (age: number) => {
    const waiting = { ...store.getState().garments[0]!, status: "processing" as const, updatedAt: new Date(Date.now() - age).toISOString() };
    const state = { ...store.getState(), garments: [waiting] };
    const retryGarment = vi.fn(async () => {});
    current.store = { ...store, getState: () => state, retryGarment };
    await open();
    await click(tiles()[0]!);
    return { id: waiting.id, retryGarment };
  };

  it("offers another try and a new photo", async () => {
    const { id, retryGarment } = await show(16 * 60_000);
    expect(button("Add the photo again")).toBeTruthy();
    await click("Try again");
    expect(retryGarment).toHaveBeenCalledWith(id);
  });

  it("only says to wait before that", async () => {
    await show(60_000);
    expect(text()).toContain("Still processing");
    expect(() => button("Try again")).toThrow();
  });
});
