// The screens' code, and which one to show. Not React.lazy with Suspense: once a fallback has been shown, React holds
// the finished screen back for 300 ms, on every opening and on the first change to each tab.
import { useEffect, useState, type ComponentType } from "react";
import type { Path } from "./nav";

const LOADERS: Record<Path, () => Promise<{ default: ComponentType }>> = {
  "/": () => import("../screens/today"),
  "/wardrobe": () => import("../screens/wardrobe"),
  "/add": () => import("../screens/capture"),
  "/account": () => import("../screens/account"),
  "/people": () => import("../screens/people"),
  // The kit page exists only while developing and in the demo.
  "/kit": import.meta.env.DEV || import.meta.env.MODE === "mock" ? () => import("../ui/Kit") : () => import("../screens/today"),
};
/** Under this nothing says "loading". */
export const SLOW_MS = 1000;

const loaded = new Map<Path, ComponentType>();
const loading = new Map<Path, Promise<void>>();

export function loadScreen(path: Path): Promise<void> {
  let wanted = loading.get(path);
  if (!wanted) {
    wanted = LOADERS[path]().then(
      (module) => void loaded.set(path, module.default),
      (error: unknown) => {
        // Asked again the next time.
        loading.delete(path);
        throw error;
      },
    );
    loading.set(path, wanted);
  }
  return wanted;
}

export interface Shown {
  path: Path;
  /** Missing while it is on its way: then `slow` says whether to draw placeholders. */
  Screen?: ComponentType;
  slow?: boolean;
  error?: unknown;
}

/**
 * The screen to draw for `want`. One that is here is drawn at once. Otherwise the one on show stays (unless `keep` is
 * false) until the new one has arrived, or has taken so long that placeholders are due.
 */
export function useScreen(want: Path, keep: boolean): Shown {
  const [, arrived] = useState(0);
  const [slow, setSlow] = useState<Path>();
  const [failed, setFailed] = useState<{ path: Path; error: unknown }>();
  const [last, setLast] = useState<Path>();
  const Screen = loaded.get(want);
  if (Screen && last !== want) setLast(want);

  useEffect(() => {
    if (loaded.has(want)) return;
    let still = true;
    const timer = setTimeout(() => setSlow(want), SLOW_MS);
    loadScreen(want).then(
      () => still && arrived((n) => n + 1),
      (error: unknown) => still && setFailed({ path: want, error }),
    );
    return () => {
      still = false;
      clearTimeout(timer);
      setSlow(undefined);
      setFailed(undefined);
    };
  }, [want]);

  if (Screen) return { path: want, Screen };
  if (failed?.path === want) return { path: want, error: failed.error };
  if (slow !== want && keep && last) return { path: last, Screen: loaded.get(last) };
  return { path: want, slow: slow === want };
}
