// @vitest-environment jsdom
// The screen against the mock server, with a fake camera and a fake decoder.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dismiss, toasts } from "../../src/ui/toast";
import { plainDb } from "./plain-db";

type World = Awaited<ReturnType<typeof import("./world").world>>;
type Store = World["store"];

const holder = vi.hoisted(() => ({ store: undefined as unknown as object, db: undefined as unknown }));

vi.mock("../../src/data/store", async (original) => {
  const real = await original<typeof import("../../src/data/store")>();
  const { useSyncExternalStore } = await import("react");
  const store = new Proxy({}, { get: (_, key: string) => (holder.store as Record<string, unknown>)[key] });
  return {
    ...real,
    store,
    useStore: <T,>(select: (state: unknown) => T) => {
      const now = holder.store as Store;
      const read = () => select(now.getState());
      return useSyncExternalStore(now.subscribe, read, read);
    },
  };
});
vi.mock("../../src/data/db", async (original) => ({
  ...(await original<typeof import("../../src/data/db")>()),
  idbDb: () => holder.db,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
/** From the same fresh set of modules as the store, or instanceof would not know it. */
let Failure: typeof import("../../src/data/http").Failure;
let w: World;
let store: Store;
const tracks: { stop: ReturnType<typeof vi.fn> }[] = [];
const getUserMedia = vi.fn();
let shots = 0;

beforeEach(async () => {
  vi.resetModules();
  holder.db = plainDb();
  shots = 0;
  tracks.length = 0;
  getUserMedia.mockReset().mockImplementation(async () => {
    const track = { stop: vi.fn(), addEventListener: () => {} };
    tracks.push(track);
    return { getTracks: () => [track] };
  });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
  Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", { configurable: true, get: () => 1200 });
  Object.defineProperty(HTMLVideoElement.prototype, "videoHeight", { configurable: true, get: () => 1600 });
  HTMLMediaElement.prototype.play = async () => {};
  HTMLCanvasElement.prototype.getContext = (() => ({ fillRect: () => {}, drawImage: () => {} })) as never;
  HTMLCanvasElement.prototype.toBlob = function (done) {
    done(new Blob([`frame ${++shots} ${"x".repeat(shots)}`], { type: "image/jpeg" }));
  };
  vi.stubGlobal("createImageBitmap", async (blob: Blob) => {
    if ((blob as File).name?.startsWith("broken")) throw new Error("decode");
    return { width: 1200, height: 1600, close: () => {} };
  });
  URL.createObjectURL = () => "blob:test";
  URL.revokeObjectURL = () => {};
  window.scrollTo = () => {};

  ({ Failure } = await import("../../src/data/http"));
  w = await (await import("./world")).world(holder.db as never);
  ({ store } = w);
  holder.store = store;
});

afterEach(() => {
  act(() => root?.unmount());
  toasts.get().forEach((t) => dismiss(t.id));
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function show() {
  const { default: Capture } = await import("../../src/screens/capture");
  const host = Object.assign(document.createElement("div"), { id: "root" });
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(<Capture />));
}

const text = () => document.body.textContent ?? "";
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>("button")];
const button = (name: string | RegExp) =>
  buttons().find((b) => {
    const label = b.getAttribute("aria-label") ?? b.textContent ?? "";
    return typeof name === "string" ? label === name : name.test(label);
  });
async function until(check: () => unknown) {
  await vi.waitFor(async () => {
    await act(() => new Promise((r) => setTimeout(r, 5)));
    expect(check()).toBeTruthy();
  }, { timeout: 4000 });
}
async function click(name: string | RegExp) {
  await until(() => button(name) && !button(name)!.disabled);
  await act(async () => button(name)!.click());
}
async function choose(label: string, files: File[]) {
  const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  Object.defineProperty(input, "files", { configurable: true, value: files });
  await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
}
/** The row opens the first piece; the one that did not work comes after those to confirm. */
async function openFailed() {
  await click(/^Needs a look/);
  await click("Later");
  await until(() => text().includes("This one did not work"));
}
const photo = (name: string, seconds: number) => new File([name.repeat(3)], name, { type: "image/jpeg", lastModified: seconds * 1000 });
const added = () => store.getState().garments.filter((g) => !g.id.startsWith("demo-"));

describe("camera", () => {
  it("asks only on tap, takes front and back, and queues the item when done", async () => {
    await show();
    expect(getUserMedia).not.toHaveBeenCalled();
    await click("Take photos");
    await click("Take front photo");
    await click("Take back photo");
    await until(() => button("Item 1: retake or remove"));
    await click("Done");
    await until(() => added().length === 1);
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(tracks.every((t) => t.stop.mock.calls.length > 0)).toBe(true);
    await until(() => w.net.calls.filter((c) => c === "postFile").length === 2);
  });

  it("retakes and removes from the tray", async () => {
    await show();
    await click("Take photos");
    await click("Take front photo");
    await click("Skip back");
    await click("Item 1: retake or remove");
    await click("Retake front");
    await click("Take front photo");
    await until(() => text().includes("1 on the tray"));
    await click("Item 1: retake or remove");
    await click("Remove item");
    await click("Done");
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(added()).toEqual([]);
  });

  it("sends what was finished when the app was closed with the camera open", async () => {
    const shot = { id: "s", blob: new File(["front"], "camera.jpg"), thumb: new Blob(["t"]), name: "camera.jpg", time: 0 };
    await (holder.db as ReturnType<typeof plainDb>).put("kv", "capture.camera", {
      kind: "top", current: {}, skippedBack: false, held: [{ id: "h", front: shot }],
    });
    await show();
    await until(() => added().length === 1);
  });

  it.each([
    ["NotAllowedError", "Camera access was refused."],
    ["NotFoundError", "No camera was found."],
    ["NotReadableError", "Another app is using the camera."],
  ])("offers other ways when the camera fails with %s", async (name, message) => {
    getUserMedia.mockRejectedValue(new DOMException("no", name));
    await show();
    await click("Take photos");
    await until(() => text().includes(message));
    expect(text()).toContain("Use the phone camera");
    expect(text()).toContain("Choose from library");
  });

  it("says so where there is no camera access at all", async () => {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
    await show();
    await click("Take photos");
    await until(() => text().includes("not available in this browser"));
  });
});

describe("import", () => {
  it("pairs, lets the pairs be fixed, names broken files and adds the items", async () => {
    await show();
    await choose("Photos from your library", [photo("a.jpg", 0), photo("bb.jpg", 5), photo("ccc.jpg", 60), photo("dddd.jpg", 66), photo("broken.heic", 70)]);
    await until(() => button("Add 2 items"));
    expect(text()).toContain("2 items from 4 photos");
    expect(text()).toContain("broken.heic: This browser cannot open HEIC photos.");
    await click("Item 1: front and back");
    await click("Split into two items");
    await until(() => button("Add 3 items"));
    await click("Item 1: front only");
    await click("Merge with next");
    await click("Add 2 items");
    await until(() => added().length === 2);
    await until(() => !text().includes("Check the pairs"));
  });

  it("says when the wardrobe is full", async () => {
    const me = await w.server.me();
    await w.server.patchMe({ ...me, limits: { garments: me.usage.garments, photosPerDay: 800 } } as never);
    await store.sync();
    await show();
    expect(text()).toContain("Your wardrobe is full");
    expect(button("Take photos")!.disabled).toBe(true);
  });

  it("keeps uploads while offline and shows what was refused", async () => {
    w.goOffline();
    await show();
    expect(text()).toContain("You are offline.");
    await choose("Photos from your library", [photo("a.jpg", 0)]);
    await click("Add 1 item");
    await until(() => text().includes("Waiting for a connection"));
    w.net.broken.set("register", new Failure(409, "limit", "You can add 800 photos a day. Try again tomorrow."));
    await act(() => w.goOnline());
    await until(() => text().includes("You can add 800 photos a day."));
    w.net.broken.clear();
    await click("Try again");
    await until(() => added().length === 1);
  });

  it("shows a photo that was added before", async () => {
    w.net.broken.set("register", new Failure(0, "offline", "No connection."));
    await show();
    await choose("Photos from your library", [photo("a.jpg", 0)]);
    await click("Add 1 item");
    await until(() => store.getState().uploads.length === 1);
    const [upload] = store.getState().uploads;
    w.net.broken.clear();
    w.api.register = async () => ({
      results: [{ id: upload!.id, ok: false, code: "duplicate", duplicateOf: "demo-01", message: "You have already added this photo." }],
    });
    await act(async () => store.setOnline(true));
    await until(() => text().includes("You have already added this photo: White T-shirt."));
  });
});

describe("check these", () => {
  it("shows what was found and confirms it with one tap", async () => {
    await show();
    await click(/^Needs a look/);
    await until(() => button("Looks right"));
    const type = document.querySelector<HTMLSelectElement>("select")!;
    expect(type.value).toBe(store.getState().garments.find((g) => g.status === "review")!.sub);
    await until(() => document.querySelectorAll("[data-point]").length > 3);
    expect(button("Looks right")!.disabled).toBe(false);
  });

  it("does not delete from the server while Undo is still on screen", async () => {
    await show();
    await click(/^Needs a look/);
    await click("Delete");
    // The screen's own copy: the modules are fresh in every test.
    const { dismiss, toasts } = await import("../../src/ui/toast");
    await until(() => toasts.get().some((t) => t.action?.label === "Undo"));
    const gone = (await w.server.garments()).garments.map((g) => g.id).filter((id) => !store.getState().garments.some((g) => g.id === id));
    expect(gone).toHaveLength(1);
    const later = Date.now() + 60_000;
    vi.spyOn(Date, "now").mockReturnValue(later);
    await store.flush();
    expect(await w.onServer(gone[0]!)).toBeDefined();
    await act(async () => toasts.get().forEach((t) => dismiss(t.id)));
    await store.flush();
    expect(await w.onServer(gone[0]!)).toBeUndefined();
  });

  it("bakes with the points as moved, and the item is ready", async () => {
    const bakeWith = vi.fn(async (id: string) => {
      await w.server.baked(id, { bakeId: "b", landmarks: {}, hex: "#27422f" });
      await store.sync();
    });
    holder.store = { ...store, bakeWith, guessPoints: async () => ({ front: { collarCentre: { x: 0.5, y: 0.1 } } }) };
    const id = store.getState().garments.find((g) => g.status === "review")!.id;
    await show();
    await click(/^Needs a look/);
    await until(() => document.querySelector("[data-point]"));
    const point = document.querySelector("[data-point]")!;
    await act(async () => void point.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", shiftKey: true, bubbles: true })));
    await click("Looks right");
    await until(() => bakeWith.mock.calls.length);
    const [, sent] = bakeWith.mock.calls[0] as unknown as [string, { front: { collarCentre: { y: number } } }];
    expect(sent.front.collarCentre.y).toBeCloseTo(0.12);
    await until(() => store.getState().garments.find((g) => g.id === id)!.status === "ready");
  });

  it("retakes a failed item on the same item, keeping its favourite", async () => {
    const failed = store.getState().garments.find((g) => g.status === "failed")!;
    await act(() => store.updateGarment(failed.id, { favourite: true }));
    const before = store.getState().garments.length;
    await show();
    await openFailed();
    w.goOffline();
    await click("Retake photos");
    await click("Take front photo");
    await click("Skip back");
    await until(() => !document.querySelector(".cam"));
    await until(() => store.getState().uploads.length === 1);
    expect(store.getState().uploads[0]).toMatchObject({ id: failed.id, replaces: failed.id });
    expect(text()).toContain(`New photos for ${failed.name}`);
    await act(() => w.goOnline());
    await until(() => w.net.calls.includes("signUploads") && w.net.calls.includes("postFile"));
    await act(() => store.sync());
    expect(w.net.calls).not.toContain("register");
    expect(w.net.calls).not.toContain("remove");
    expect(store.getState().garments).toHaveLength(before);
    expect(await w.onServer(failed.id)).toMatchObject({ favourite: true, status: expect.not.stringMatching("failed") });
  });

  it("changes nothing when a retake is closed half way", async () => {
    const before = store.getState().garments.length;
    await show();
    await openFailed();
    await click("Retake photos");
    await click("Take front photo");
    await until(() => button("Take back photo"));
    await click("Close camera");
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(store.getState().uploads).toEqual([]);
    expect(store.getState().garments).toHaveLength(before);
  });

  it("saves a corrected type and says when this build cannot finish the item", async () => {
    await show();
    const garment = store.getState().garments.find((g) => g.status === "review")!;
    await click(/^Needs a look/);
    await until(() => button("Looks right"));
    const type = document.querySelector<HTMLSelectElement>("select")!;
    await act(async () => {
      type.value = "chinos";
      type.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click("Looks right");
    await until(() => text().includes("cannot be done on this device yet"));
    expect(text()).toContain("Your changes are saved.");
    expect(text()).toContain("This piece waits under Needs a look until it can.");
    expect((await w.onServer(garment.id))).toMatchObject({ sub: "chinos", slot: "bottom" });
  });
});

describe("point editor", () => {
  it("names points in plain words", async () => {
    const { pointLabel } = await import("../../src/screens/capture/shapes");
    expect(["shoulderLeft", "cuffRightOuter", "collarCentre", "waistLeft", "crotch", "dialTop"].map(pointLabel)).toEqual([
      "Left shoulder", "Right cuff, outer edge", "Collar, centre", "Left waist", "Crotch", "Dial, top",
    ]);
  });

  it("follows a drag and shows the loupe while held", async () => {
    const { PointEditor } = await import("../../src/screens/capture/Points");
    const host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    const onChange = vi.fn();
    act(() => root.render(<PointEditor src="x" points={{ heel: { x: 0.2, y: 0.5 }, toe: { x: 0.8, y: 0.5 } }} outline={["heel", "toe"]} onChange={onChange} onError={() => {}} />));
    const box = host.querySelector<HTMLElement>(".points")!;
    box.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200 }) as DOMRect;
    box.setPointerCapture = () => {};
    const pointer = (type: string, x: number, y: number) =>
      act(() => void box.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true })));
    pointer("pointerdown", 50, 110);
    expect(host.querySelector(".points__loupe")!.textContent).toBe("Heel");
    pointer("pointermove", 90, 130);
    // The point stays the same distance from the finger.
    expect(onChange.mock.lastCall![0].heel).toEqual({ x: expect.closeTo(0.4), y: expect.closeTo(0.6) });
    pointer("pointerup", 90, 130);
    expect(host.querySelector(".points__loupe")).toBeNull();
    onChange.mockClear();
    pointer("pointerdown", 100, 10);
    expect(onChange).not.toHaveBeenCalled();
  });
});
