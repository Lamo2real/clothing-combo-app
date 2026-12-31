// Driving a screen in jsdom without a testing library.
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export function mount(node: ReactNode): () => void {
  vi.stubGlobal("scrollTo", () => {});
  const host = Object.assign(document.createElement("div"), { id: "root" });
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(node));
  return () => {
    act(() => root.unmount());
    document.body.innerHTML = "";
  };
}

/** Lets promises, the mock server and timers of a few milliseconds finish. */
export const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));

export const all = <T extends Element = HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)];
const spoken = (el: Element) => el.getAttribute("aria-label") ?? el.textContent?.trim();

export function button(name: string | RegExp): HTMLButtonElement {
  const found = all<HTMLButtonElement>("button, a.btn").find((b) => (typeof name === "string" ? spoken(b) === name : name.test(spoken(b) ?? "")));
  if (!found) throw new Error(`No button "${name}"`);
  return found;
}

export function field(label: string): HTMLInputElement & HTMLSelectElement {
  const found = all("label").find((l) => l.textContent?.trim() === label);
  const control = found && (found.querySelector("input") ?? document.getElementById(found.getAttribute("for") ?? ""));
  return (control ?? document.querySelector(`[aria-label="${label}"]`)) as HTMLInputElement & HTMLSelectElement;
}

export async function click(target: Element | string | RegExp): Promise<void> {
  const el = target instanceof Element ? target : button(target);
  act(() => (el as HTMLElement).click());
  await settle();
}

export async function type(label: string, value: string): Promise<void> {
  const el = field(label);
  const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!;
  act(() => {
    set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
  await settle();
}

export const text = () => document.body.textContent ?? "";
