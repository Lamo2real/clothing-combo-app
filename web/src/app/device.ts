// Which device this is, whether Wardrobe is already installed on it, and what to offer (docs/CONTRACTS.md section 8).
// Pure functions: everything they look at is passed in.

export type DeviceOs = "mac" | "windows" | "ios" | "android" | "other";

export interface DeviceInput {
  userAgent: string;
  /** navigator.userAgentData?.platform (Chromium only). */
  platform?: string | undefined;
  /** navigator.maxTouchPoints: an iPad says it is a Mac, and only touch gives it away. */
  maxTouchPoints?: number | undefined;
}

export function detectOs({ userAgent, platform, maxTouchPoints = 0 }: DeviceInput): DeviceOs {
  const p = (platform ?? "").toLowerCase();
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "ios";
  if (/Macintosh/i.test(userAgent) && maxTouchPoints > 1) return "ios";
  if (/Android/i.test(userAgent) || p === "android") return "android";
  if (/CrOS/i.test(userAgent)) return "other";
  if (p === "macos" || /Mac OS X|Macintosh/i.test(userAgent)) return "mac";
  if (p === "windows" || /Windows/i.test(userAgent)) return "windows";
  return "other";
}

export interface InstalledInput {
  /** Answers a media query, like window.matchMedia(q).matches. */
  matches(query: string): boolean;
  /** navigator.standalone (iOS only). */
  iosStandalone?: boolean | undefined;
  /** window.__WARDROBE_DESKTOP__, set by the desktop app. */
  desktopFlag?: unknown;
  userAgent: string;
  /** Remembered after the browser installed it, or after the person said they have it. */
  installedFlag?: string | null | undefined;
}

/** True when the page runs inside an installed copy, or the app was already installed here. */
export function isInstalled(i: InstalledInput): boolean {
  return (
    i.matches("(display-mode: standalone)") ||
    i.matches("(display-mode: window-controls-overlay)") ||
    i.iosStandalone === true ||
    i.desktopFlag === true ||
    /WardrobeDesktop/.test(i.userAgent) ||
    i.installedFlag === "1"
  );
}

export interface DownloadFile {
  path: string;
  size?: number;
}
export interface DownloadManifest {
  files: { mac?: DownloadFile; windows?: DownloadFile };
}

/** Only paths under this site's own /downloads/, so a bad manifest can never send anyone elsewhere. */
export function parseManifest(body: unknown): DownloadManifest {
  const files: DownloadManifest["files"] = {};
  const raw = (body as { files?: Record<string, unknown> } | null)?.files;
  for (const os of ["mac", "windows"] as const) {
    const f = raw?.[os] as { path?: unknown; size?: unknown } | undefined;
    if (f && typeof f.path === "string" && /^\/downloads\/\w[\w.-]*$/.test(f.path)) {
      files[os] = { path: f.path, ...(typeof f.size === "number" && f.size > 0 ? { size: f.size } : {}) };
    }
  }
  return { files };
}

/** Where on this iPhone or iPad the steps start: only Safari and Chrome can add to the Home Screen reliably. */
export type IosWay = "safari" | "chrome" | "elsewhere";
export function iosWay(userAgent: string): IosWay {
  if (/CriOS/i.test(userAgent)) return "chrome";
  const other = /FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|GSA\/|FBAN|FBAV|Instagram|Line\/|Snapchat|TikTok|musical_ly/i;
  return !other.test(userAgent) && /Safari/i.test(userAgent) && /Version\//i.test(userAgent) ? "safari" : "elsewhere";
}

export type Plan =
  | { kind: "download"; os: "mac" | "windows"; file: DownloadFile }
  | { kind: "prompt" }
  | { kind: "ios-steps"; way: IosWay }
  | { kind: "android-steps"; samsung: boolean };

/**
 * What to offer on this device, or nothing. A computer app is offered only when the manifest lists its file, so there
 * is never a dead link; otherwise the browser's own install is used.
 */
export function planFor(os: DeviceOs, manifest: DownloadManifest | null, canPrompt: boolean, userAgent: string): Plan | null {
  if (os === "ios") return { kind: "ios-steps", way: iosWay(userAgent) };
  if (os === "mac" || os === "windows") {
    const file = manifest?.files[os];
    if (file) return { kind: "download", os, file };
  }
  if (canPrompt) return { kind: "prompt" };
  if (os === "android") return { kind: "android-steps", samsung: /SamsungBrowser/i.test(userAgent) };
  return null;
}
