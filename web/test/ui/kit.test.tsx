// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button } from "../../src/ui/Button";
import { jump, spring } from "../../src/ui/motion";
import { Row } from "../../src/ui/Row";
import { Segmented, Tabs } from "../../src/ui/Segmented";
import { Sheet } from "../../src/ui/Sheet";
import { Toaster } from "../../src/ui/Toaster";
import { dismiss, toast, toasts } from "../../src/ui/toast";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  host = Object.assign(document.createElement("div"), { id: "root" });
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  toasts.get().forEach((t) => dismiss(t.id));
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const button = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === text || b.getAttribute("aria-label") === text)!;
const press = (el: Element, key: string, shiftKey = false) =>
  act(() => void el.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true })));

function WithSheet() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Item">
        <Button>Wear with this</Button>
      </Sheet>
    </>
  );
}

describe("sheet", () => {
  it("takes focus, keeps it inside, closes on Escape and gives it back", async () => {
    act(() => root.render(<WithSheet />));
    const opener = button("Open");
    opener.focus();
    act(() => opener.click());
    const dialog = document.querySelector<HTMLElement>("[role=dialog]")!;
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.getElementById(dialog.getAttribute("aria-labelledby")!)?.textContent).toBe("Item");
    expect(document.activeElement).toBe(dialog);
    expect(host.inert).toBe(true);
    button("Wear with this").focus();
    press(button("Wear with this"), "Tab");
    expect(document.activeElement).toBe(button("Close"));
    press(button("Close"), "Tab", true);
    expect(document.activeElement).toBe(button("Wear with this"));
    press(dialog, "Escape");
    // Time for the closing spring; React applies the unmount when act ends.
    await act(() => new Promise((r) => setTimeout(r, 900)));
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(host.inert).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it("still closes on Escape when what had focus has gone", async () => {
    act(() => root.render(<WithSheet />));
    act(() => button("Open").click());
    (document.activeElement as HTMLElement).blur();
    press(document.body, "Escape");
    await act(() => new Promise((r) => setTimeout(r, 900)));
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });
});

// Before the toast tests: their fake clock would hold back the shared animation frame.
describe("spring", () => {
  it("can be interrupted and only writes transform and opacity", async () => {
    const el = document.createElement("div");
    const first = spring(el, { x: 100, opacity: 0.5 });
    const second = spring(el, { x: 0, opacity: 1 });
    expect(await first).toBe(false);
    expect(await second).toBe(true);
    expect(el.getAttribute("style") ?? "").toBe("");
    jump(el, { y: 8 });
    expect(el.style.transform).toContain("8px");
    expect([...el.style]).toEqual(["transform"]);
  });
});

describe("toast", () => {
  it("offers undo once, then leaves", () => {
    vi.useFakeTimers();
    const undo = vi.fn();
    act(() => root.render(<Toaster />));
    act(() => void toast("Removed", { action: { label: "Undo", run: undo } }));
    expect(document.body.textContent).toContain("Removed");
    // Not inside the app root, which goes inert under a sheet.
    expect(host.textContent).not.toContain("Removed");
    act(() => button("Undo").click());
    expect(undo).toHaveBeenCalledOnce();
    expect(document.body.textContent).not.toContain("Removed");
  });

  it("goes by itself", () => {
    vi.useFakeTimers();
    act(() => root.render(<Toaster />));
    act(() => void toast("Saved"));
    act(() => void vi.advanceTimersByTime(4100));
    expect(toasts.get()).toEqual([]);
  });
});

describe("segmented control", () => {
  it("is one tab stop that arrow keys move through", () => {
    const change = vi.fn();
    const options = [{ value: "a", label: "A" }, { value: "b", label: "B" }] as const;
    act(() => root.render(<Segmented label="Theme" options={options} value="a" onChange={change} />));
    expect([button("A").tabIndex, button("B").tabIndex]).toEqual([0, -1]);
    press(button("A"), "ArrowLeft");
    expect(change).toHaveBeenCalledWith("b");
    expect(document.activeElement).toBe(button("B"));
  });
});

describe("underline tabs", () => {
  it("are one tab stop that arrow keys move through", () => {
    const change = vi.fn();
    const options = [{ value: "a", label: "A" }, { value: "b", label: "B" }] as const;
    act(() => root.render(<Tabs label="Show" options={options} value="b" onChange={change} />));
    expect(button("B").getAttribute("aria-selected")).toBe("true");
    expect([button("A").tabIndex, button("B").tabIndex]).toEqual([-1, 0]);
    press(button("B"), "ArrowRight");
    expect(change).toHaveBeenCalledWith("a");
    expect(document.activeElement).toBe(button("A"));
  });
});

describe("row", () => {
  it("is a switch, a button with the shared feedback, or plain words", async () => {
    const change = vi.fn();
    act(() => root.render(
      <>
        <Row label="Sounds" checked={false} onChange={change} />
        <Row label="Export" onClick={() => Promise.resolve(false)} />
        <Row label="Version" value="1" />
      </>,
    ));
    const [toggle, action] = [...host.querySelectorAll("button")];
    expect([toggle!.getAttribute("role"), toggle!.getAttribute("aria-checked")]).toEqual(["switch", "false"]);
    act(() => toggle!.click());
    expect(change).toHaveBeenCalledWith(true);
    await act(async () => action!.click());
    expect(action!.getAttribute("data-press-state")).toBe("error");
    expect(host.querySelectorAll("button")).toHaveLength(2);
  });
});
