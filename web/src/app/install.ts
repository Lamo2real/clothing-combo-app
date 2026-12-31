// The browser side of getting the app: its install question, what was remembered, and which downloads exist.
// Listens as soon as it is loaded, because the browser asks early.
import { useSyncExternalStore } from "react";
import { isInstalled, parseManifest, type DownloadManifest } from "./device";

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// Not "wardrobe." names: signing out clears those, and the app stays installed.
export const INSTALLED_KEY = "wardrobe-installed";
export const LATER_KEY = "wardrobe-getapp-later";
const LATER_MS = 30 * 24 * 60 * 60 * 1000;

export interface InstallState {
  /** Running as the app, or installed here before: the front page never offers it. */
  installed: boolean;
  /** Running as the app right now. */
  inApp: boolean;
  /** The browser can ask to install right now. */
  canPrompt: boolean;
  /** "Not now", for 30 days. */
  later: boolean;
  /** undefined while it is being fetched, null when there is none. */
  manifest: DownloadManifest | null | undefined;
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage is blocked: the choice lasts for this visit only.
  }
}

let deferred: InstallPromptEvent | null = null;
let manifest: DownloadManifest | null | undefined;
let fetching = false;
/** For this visit, when storage is blocked. */
let saidInstalled = false;
let saidLater = false;
const listeners = new Set<() => void>();
let snapshot: InstallState | null = null;

/** Some test doubles of navigator throw on its getters; nothing is offered to a browser that will not say. */
export function userAgent(): string {
  try {
    return navigator.userAgent;
  } catch {
    return "";
  }
}

function compute(): InstallState {
  const running = {
    matches: (q: string) => typeof matchMedia === "function" && matchMedia(q).matches,
    iosStandalone: (navigator as Navigator & { standalone?: boolean }).standalone,
    desktopFlag: (window as Window & { __WARDROBE_DESKTOP__?: unknown }).__WARDROBE_DESKTOP__,
    userAgent: userAgent(),
  };
  const inApp = isInstalled(running);
  const at = Number(read(LATER_KEY) ?? 0);
  return {
    inApp,
    installed: inApp || saidInstalled || isInstalled({ ...running, installedFlag: read(INSTALLED_KEY) }),
    canPrompt: !!deferred,
    later: saidLater || (at > 0 && Date.now() - at < LATER_MS),
    manifest,
  };
}

function changed(): void {
  snapshot = compute();
  listeners.forEach((l) => l());
}

export function setInstalled(on: boolean): void {
  saidInstalled = on;
  write(INSTALLED_KEY, on ? "1" : null);
  changed();
}

export function notNow(): void {
  saidLater = true;
  write(LATER_KEY, String(Date.now()));
  changed();
}

/** The browser's own install question. */
export async function promptInstall(): Promise<void> {
  const event = deferred;
  if (!event) return;
  deferred = null;
  await event.prompt();
  if ((await event.userChoice).outcome === "accepted") setInstalled(true);
  else changed();
}

function offline(): boolean {
  try {
    return navigator.onLine === false;
  } catch {
    return false;
  }
}

async function loadManifest(): Promise<void> {
  if (fetching) return;
  // Offline there is nothing to download: no request, and it is asked again the next time.
  if (offline()) {
    if (manifest === undefined) {
      manifest = null;
      changed();
    }
    return;
  }
  fetching = true;
  try {
    const response = await fetch("/downloads/manifest.json", { cache: "no-store" });
    manifest = response.ok ? parseManifest(await response.json()) : null;
  } catch {
    manifest = null;
  }
  changed();
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    changed();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    setInstalled(true);
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  void loadManifest();
  return () => void listeners.delete(listener);
}

export const useInstall = (): InstallState => useSyncExternalStore(subscribe, () => (snapshot ??= compute()));
