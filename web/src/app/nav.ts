// Navigation without a router: four places, People for admins, and the browser's history.
import { useSyncExternalStore } from "react";

export type Path = "/" | "/wardrobe" | "/add" | "/account" | "/people" | "/kit";
export interface NavState {
  /** Today: the outfit must contain these pieces ("Wear with this"). */
  mustInclude?: string[];
  /** Wardrobe: open this item. */
  garment?: string;
}
export interface Route { path: Path; state: NavState }

const PATHS: Path[] = ["/", "/wardrobe", "/add", "/account", "/people", "/kit"];
const listeners = new Set<() => void>();

/** The place the address names. */
export function currentPath(): Path {
  const at = location.pathname.replace(/(.)\/+$/, "$1") as Path;
  return PATHS.includes(at) ? at : "/";
}

function read(): Route {
  return { path: currentPath(), state: (history.state as NavState | null) ?? {} };
}

let route: Route | null = null;
const changed = () => {
  route = read();
  listeners.forEach((l) => l());
};

export function navigate(path: Path, state: NavState = {}, replace = false): void {
  history[replace ? "replaceState" : "pushState"](state, "", path);
  scrollTo(0, 0);
  changed();
}

function subscribe(listener: () => void) {
  if (!listeners.size) addEventListener("popstate", changed);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) removeEventListener("popstate", changed);
  };
}

export const useRoute = (): Route => useSyncExternalStore(subscribe, () => (route ??= read()));
