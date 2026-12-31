import { useSyncExternalStore } from "react";
import { prefs } from "../data/util";

export type Theme = "dusk" | "linen";
export type ThemeChoice = Theme | "auto";

let choice: ThemeChoice = "auto";
let theme: Theme = "dusk";
const listeners = new Set<() => void>();
let system: MediaQueryList | null = null;

function update(): void {
  theme = choice !== "auto" ? choice : system?.matches ? "linen" : "dusk";
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute("content", theme === "linen" ? "#ffffff" : "#0e0e0f");
  listeners.forEach((l) => l());
}

export function applyTheme(next: ThemeChoice): void {
  if (!system && typeof matchMedia === "function") {
    system = matchMedia("(prefers-color-scheme: light)");
    system.addEventListener?.("change", update);
  }
  choice = next;
  // Read again before the first paint of the next visit.
  prefs.set("theme", next);
  update();
}

export const storedTheme = (): ThemeChoice => (prefs.get("theme") as ThemeChoice | null) ?? "auto";

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
/** The theme on screen, for the 3D scene. */
export const useTheme = (): Theme => useSyncExternalStore(subscribe, () => theme, () => theme);
